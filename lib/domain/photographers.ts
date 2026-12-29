import "server-only";
import { and, asc, count, desc, eq, ilike, isNotNull, isNull, not, or, sql, type SQL, notInArray } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import { photographerProfiles, professionalRelationships, userRoles, users } from "@/lib/db/schema";
import { authorize, type Actor } from "@/lib/permissions/check";
import { hiddenFrom } from "./blocks";
import { adminPhotographerOperations } from "./admin-profiles";
import { knownMinor } from "./age";
import { audit } from "./audit";
import { DomainError } from "./errors";
import { ownFiles } from "./files";
import { isUnclaimedEmail } from "./people";
import type { Settings } from "./settings";

export const PHOTOGRAPHER_SORTS = ["name", "newest"] as const;
export const PHOTOGRAPHERS_PER_PAGE = 24;

export const photographerFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  country: z.string().length(2).optional(),
  city: z.string().trim().max(80).optional(),
  relationship: z.enum(["verified", "none"]).optional(),
  visibility: z.enum(["private", "members"]).optional(),
  sort: z.enum(PHOTOGRAPHER_SORTS).default("name"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type PhotographerFilter = z.input<typeof photographerFilterSchema>;
export const staffPhotographerFilterSchema = photographerFilterSchema.extend({
  archived: z.enum(["all", "active", "archived"]).default("all"),
  claimable: z.enum(["true", "false"]).optional(),
});

export interface PublicPhotographer {
  userId: string; professionalName: string; country: string; city: string | null; portfolioUrl: string;
  profileImageFileId: string | null; visibility: "private" | "members"; archived: boolean; createdAt: Date; hasVerifiedRelationship: boolean;
}

export interface StaffPhotographer extends PublicPhotographer {
  ownerName: string; ownerEmail: string; suspended: boolean; claimable: boolean; placeholder: boolean;
}

const like = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

const verifiedRelationship = sql`exists (select 1 from ${professionalRelationships} r where r.user_id = ${photographerProfiles.userId} and r.role = 'photographer' and r.status = 'verified' and r.archived_at is null and r.target_model_id is not null)`;

const visibleProfile = and(
  eq(photographerProfiles.visibility, "members"),
  sql`exists (select 1 from ${users} u where u.id = ${photographerProfiles.userId} and u.suspended_at is null)`,
  sql`exists (select 1 from ${userRoles} ur where ur.user_id = ${photographerProfiles.userId} and ur.role = 'photographer' and ur.revoked_at is null)`,
  // A young member's profiles stay hidden whichever role they belong to; only the model profile has a guardian switch.
  not(knownMinor(photographerProfiles.userId)),
);
export const listedPhotographer = and(visibleProfile, isNull(photographerProfiles.archivedAt));

const columns = {
  userId: photographerProfiles.userId,
  professionalName: photographerProfiles.professionalName,
  country: photographerProfiles.country,
  city: photographerProfiles.city,
  portfolioUrl: photographerProfiles.portfolioUrl,
  profileImageFileId: photographerProfiles.profileImageFileId,
  visibility: photographerProfiles.visibility,
  archived: sql<boolean>`${photographerProfiles.archivedAt} is not null`,
  createdAt: photographerProfiles.createdAt,
  hasVerifiedRelationship: sql<boolean>`${verifiedRelationship}`,
};

function filterConditions(filter: PhotographerFilter, matchOwner = false): Array<SQL | undefined> {
  const byName = filter.q ? ilike(photographerProfiles.professionalName, like(filter.q)) : undefined;
  return [
    filter.q && matchOwner ? or(byName, ilike(users.name, like(filter.q)), ilike(users.email, like(filter.q))) : byName,
    filter.country ? eq(photographerProfiles.country, filter.country) : undefined,
    filter.city ? ilike(photographerProfiles.city, like(filter.city)) : undefined,
    filter.relationship ? (filter.relationship === "verified" ? verifiedRelationship : not(verifiedRelationship)) : undefined,
  ];
}

function orderBy(filter: PhotographerFilter): SQL[] {
  const sort = filter.sort ?? "name";
  return sort === "newest" ? [desc(photographerProfiles.createdAt), asc(photographerProfiles.professionalName)] : [asc(photographerProfiles.professionalName), asc(photographerProfiles.userId)];
}

async function page(db: Db, where: SQL | undefined, filter: PhotographerFilter): Promise<{ rows: PublicPhotographer[]; total: number }> {
  const current = typeof filter.page === "number" ? filter.page : 1;
  const [rows, [total]] = await Promise.all([
    db.select(columns).from(photographerProfiles).where(where).orderBy(...orderBy(filter)).limit(PHOTOGRAPHERS_PER_PAGE).offset((current - 1) * PHOTOGRAPHERS_PER_PAGE),
    db.select({ n: count() }).from(photographerProfiles).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

export async function searchPhotographers(db: Db, actor: Actor, settings: Settings, filter: PhotographerFilter): Promise<{ rows: PublicPhotographer[]; total: number }> {
  authorize(actor, "browse_photographers", settings);
  const { userIds } = await hiddenFrom(db, actor);
  return page(db, and(listedPhotographer, ...filterConditions(filter), notInArray(photographerProfiles.userId, userIds)), filter);
}

export async function photographerByUserId(db: Db, actor: Actor, settings: Settings, userId: string): Promise<PublicPhotographer | null> {
  authorize(actor, "browse_photographers", settings);
  const { userIds } = await hiddenFrom(db, actor);
  const [row] = await db.select(columns).from(photographerProfiles).where(and(eq(photographerProfiles.userId, userId), visibleProfile, notInArray(photographerProfiles.userId, userIds))).limit(1);
  return row ?? null;
}

export async function searchPhotographersForStaff(db: Db, filter: z.input<typeof staffPhotographerFilterSchema>): Promise<{ rows: StaffPhotographer[]; total: number }> {
  const current = typeof filter.page === "number" ? filter.page : 1;
  const conditions = [
    ...filterConditions(filter, true),
    filter.visibility ? eq(photographerProfiles.visibility, filter.visibility) : undefined,
    filter.archived === "active" ? isNull(photographerProfiles.archivedAt) : filter.archived === "archived" ? isNotNull(photographerProfiles.archivedAt) : undefined,
    filter.claimable === "true" ? eq(photographerProfiles.claimable, true) : filter.claimable === "false" ? eq(photographerProfiles.claimable, false) : undefined,
  ];
  const where = and(...conditions);
  const staffColumns = {
    ...columns,
    claimable: photographerProfiles.claimable,
    ownerName: users.name,
    ownerEmail: users.email,
    suspended: sql<boolean>`${users.suspendedAt} is not null`,
  };
  const [rows, [total]] = await Promise.all([
    db.select(staffColumns).from(photographerProfiles).innerJoin(users, eq(users.id, photographerProfiles.userId)).where(where)
      .orderBy(...orderBy(filter)).limit(PHOTOGRAPHERS_PER_PAGE).offset((current - 1) * PHOTOGRAPHERS_PER_PAGE),
    db.select({ n: count() }).from(photographerProfiles).innerJoin(users, eq(users.id, photographerProfiles.userId)).where(where),
  ]);
  return { rows: rows.map((row) => ({ ...row, placeholder: isUnclaimedEmail(row.ownerEmail) })), total: total?.n ?? 0 };
}

export async function listedPhotographerCountries(db: Db): Promise<string[]> {
  return (await db.selectDistinct({ country: photographerProfiles.country }).from(photographerProfiles).where(listedPhotographer)).map((row) => row.country);
}

export async function photographerCountriesForStaff(db: Db): Promise<string[]> {
  return (await db.selectDistinct({ country: photographerProfiles.country }).from(photographerProfiles)).map((row) => row.country);
}

// --- Own profile ------------------------------------------------------------

export async function ownPhotographerProfile(db: Db, actor: Actor) {
  const [profile] = await db.select().from(photographerProfiles).where(eq(photographerProfiles.userId, actor.userId)).limit(1);
  return profile ?? null;
}

const ownProfileInput = z.object({
  professionalName: f.text(120),
  country: f.country,
  city: f.optionalText(80),
  portfolioUrl: f.url,
  image: f.imagePatch,
});

async function updateOwnProfile(db: Database, actor: Actor, input: z.output<typeof ownProfileInput>) {
  const [current] = await db.select().from(photographerProfiles).where(eq(photographerProfiles.userId, actor.userId)).limit(1);
  if (!current) throw new DomainError("not_found");
  if (current.archivedAt) throw new DomainError("wrong_state");
  const image = input.image === undefined ? current.profileImageFileId : input.image[0] ?? null;
  if (image && image !== current.profileImageFileId) await ownFiles(db, actor.userId, [image], "profile_image", "image");
  await db.transaction(async (tx) => {
    await tx.update(photographerProfiles).set({
      professionalName: input.professionalName, country: input.country, city: input.city,
      portfolioUrl: input.portfolioUrl, profileImageFileId: image,
    }).where(eq(photographerProfiles.userId, actor.userId));
    await audit(tx, { actorId: actor.userId, action: "photographer.update", entityType: "photographer", entityId: actor.userId });
  });
}

async function setOwnVisibility(db: Database, actor: Actor, visibility: "private" | "members") {
  const [current] = await db.select({ archivedAt: photographerProfiles.archivedAt }).from(photographerProfiles).where(eq(photographerProfiles.userId, actor.userId)).limit(1);
  if (!current) throw new DomainError("not_found");
  if (current.archivedAt) throw new DomainError("wrong_state");
  await db.transaction(async (tx) => {
    await tx.update(photographerProfiles).set({ visibility }).where(eq(photographerProfiles.userId, actor.userId));
    await audit(tx, { actorId: actor.userId, action: "photographer.visibility", entityType: "photographer", entityId: actor.userId, details: { visibility } });
  });
}

const ownOperations = [
  op({
    method: "PATCH", path: "/photographers/me", tag: "Profiles", summary: "Update your own photographer profile", auth: "user", output: dto.emptyDto,
    input: ownProfileInput, handler: ({ db, actor, input }) => updateOwnProfile(db, actor, input),
  }),
  op({
    method: "PATCH", path: "/photographers/me/visibility", tag: "Profiles", summary: "Show or hide your photographer profile", auth: "user", output: dto.emptyDto,
    input: z.object({ visibility: f.choice(["private", "members"]) }),
    handler: ({ db, actor, input }) => setOwnVisibility(db, actor, input.visibility),
  }),
];

export const photographerOperations = [...ownOperations, ...adminPhotographerOperations];
