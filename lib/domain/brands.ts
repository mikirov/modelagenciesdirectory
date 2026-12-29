import "server-only";
import { and, asc, count, desc, eq, ilike, isNotNull, isNull, sql, type SQL, notInArray } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import { brandClientProfiles, userRoles, users } from "@/lib/db/schema";
import { authorize, type Actor } from "@/lib/permissions/check";
import { hiddenFrom } from "./blocks";
import { adminBrandOperations } from "./admin-profiles";
import { audit } from "./audit";
import { DomainError } from "./errors";
import { ownFiles } from "./files";
import { isUnclaimedEmail } from "./people";
import type { Settings } from "./settings";

export const BRAND_SORTS = ["name", "newest"] as const;
export const BRANDS_PER_PAGE = 24;

export const brandFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  country: z.string().length(2).optional(),
  sort: z.enum(BRAND_SORTS).default("name"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type BrandFilter = z.input<typeof brandFilterSchema>;
export const staffBrandFilterSchema = brandFilterSchema.extend({
  visibility: z.enum(["private", "members"]).optional(),
  archived: z.enum(["all", "active", "archived"]).default("all"),
  claimable: z.enum(["true", "false"]).optional(),
});

export interface PublicBrand {
  userId: string;
  companyName: string;
  country: string;
  website: string | null;
  representativeName: string;
  position: string;
  profileImageFileId: string | null;
  archived: boolean;
  createdAt: Date;
}

export interface StaffBrand extends PublicBrand {
  visibility: "private" | "members";
  claimable: boolean;
  placeholder: boolean;
  ownerName: string;
  ownerEmail: string;
  suspended: boolean;
}

const like = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

const visibleBrand = and(
  eq(brandClientProfiles.visibility, "members"),
  sql`exists (select 1 from ${users} u where u.id = ${brandClientProfiles.userId} and u.suspended_at is null)`,
  sql`exists (select 1 from ${userRoles} ur where ur.user_id = ${brandClientProfiles.userId} and ur.role = 'brand_client' and ur.revoked_at is null)`,
);
export const listedBrand = and(visibleBrand, isNull(brandClientProfiles.archivedAt));

const columns = {
  userId: brandClientProfiles.userId,
  companyName: brandClientProfiles.companyName,
  country: brandClientProfiles.country,
  website: brandClientProfiles.website,
  representativeName: brandClientProfiles.representativeName,
  position: brandClientProfiles.position,
  profileImageFileId: brandClientProfiles.profileImageFileId,
  archived: sql<boolean>`${brandClientProfiles.archivedAt} is not null`,
  createdAt: brandClientProfiles.createdAt,
};

function filterConditions(filter: BrandFilter): Array<SQL | undefined> {
  return [
    filter.q ? ilike(brandClientProfiles.companyName, like(filter.q)) : undefined,
    filter.country ? eq(brandClientProfiles.country, filter.country) : undefined,
  ];
}

function orderBy(filter: BrandFilter): SQL[] {
  return filter.sort === "newest"
    ? [desc(brandClientProfiles.createdAt), asc(brandClientProfiles.companyName)]
    : [asc(brandClientProfiles.companyName), asc(brandClientProfiles.userId)];
}

export async function searchBrands(db: Db, actor: Actor, settings: Settings, filter: BrandFilter): Promise<{ rows: PublicBrand[]; total: number }> {
  authorize(actor, "browse_brands", settings);
  const { userIds } = await hiddenFrom(db, actor);
  const where = and(listedBrand, ...filterConditions(filter), notInArray(brandClientProfiles.userId, userIds));
  const current = typeof filter.page === "number" ? filter.page : 1;
  const [rows, [total]] = await Promise.all([
    db.select(columns).from(brandClientProfiles).where(where).orderBy(...orderBy(filter)).limit(BRANDS_PER_PAGE).offset((current - 1) * BRANDS_PER_PAGE),
    db.select({ n: count() }).from(brandClientProfiles).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

export async function brandByUserId(db: Db, actor: Actor, settings: Settings, userId: string): Promise<PublicBrand | null> {
  authorize(actor, "browse_brands", settings);
  const [row] = await db.select(columns).from(brandClientProfiles)
    .where(and(eq(brandClientProfiles.userId, userId), visibleBrand, notInArray(brandClientProfiles.userId, (await hiddenFrom(db, actor)).userIds))).limit(1);
  return row ?? null;
}

export async function searchBrandsForStaff(db: Db, filter: z.input<typeof staffBrandFilterSchema>): Promise<{ rows: StaffBrand[]; total: number }> {
  const current = typeof filter.page === "number" ? filter.page : 1;
  const where = and(
    ...filterConditions(filter),
    filter.visibility ? eq(brandClientProfiles.visibility, filter.visibility) : undefined,
    filter.archived === "active" ? isNull(brandClientProfiles.archivedAt) : filter.archived === "archived" ? isNotNull(brandClientProfiles.archivedAt) : undefined,
    filter.claimable === "true" ? eq(brandClientProfiles.claimable, true) : filter.claimable === "false" ? eq(brandClientProfiles.claimable, false) : undefined,
  );
  const staffColumns = {
    ...columns,
    visibility: brandClientProfiles.visibility,
    claimable: brandClientProfiles.claimable,
    ownerName: users.name,
    ownerEmail: users.email,
    suspended: sql<boolean>`${users.suspendedAt} is not null`,
  };
  const [rows, [total]] = await Promise.all([
    db.select(staffColumns).from(brandClientProfiles).innerJoin(users, eq(users.id, brandClientProfiles.userId)).where(where)
      .orderBy(...orderBy(filter)).limit(BRANDS_PER_PAGE).offset((current - 1) * BRANDS_PER_PAGE),
    db.select({ n: count() }).from(brandClientProfiles).innerJoin(users, eq(users.id, brandClientProfiles.userId)).where(where),
  ]);
  return { rows: rows.map((row) => ({ ...row, placeholder: isUnclaimedEmail(row.ownerEmail) })), total: total?.n ?? 0 };
}

export async function listedBrandCountries(db: Db): Promise<string[]> {
  return (await db.selectDistinct({ country: brandClientProfiles.country }).from(brandClientProfiles).where(listedBrand)).map((row) => row.country);
}

export async function brandCountriesForStaff(db: Db): Promise<string[]> {
  return (await db.selectDistinct({ country: brandClientProfiles.country }).from(brandClientProfiles)).map((row) => row.country);
}

// --- Own profile ------------------------------------------------------------

export async function ownBrandProfile(db: Db, actor: Actor) {
  const [profile] = await db.select().from(brandClientProfiles).where(eq(brandClientProfiles.userId, actor.userId)).limit(1);
  return profile ?? null;
}

const ownProfileInput = z.object({
  companyName: f.text(120),
  country: f.country,
  website: f.optionalUrl,
  representativeName: f.text(120),
  position: f.text(80),
  image: f.imagePatch,
});

async function updateOwnProfile(db: Database, actor: Actor, input: z.output<typeof ownProfileInput>) {
  const [current] = await db.select().from(brandClientProfiles).where(eq(brandClientProfiles.userId, actor.userId)).limit(1);
  if (!current) throw new DomainError("not_found");
  if (current.archivedAt) throw new DomainError("wrong_state");
  const image = input.image === undefined ? current.profileImageFileId : input.image[0] ?? null;
  if (image && image !== current.profileImageFileId) await ownFiles(db, actor.userId, [image], "profile_image", "image");
  await db.transaction(async (tx) => {
    await tx.update(brandClientProfiles).set({
      companyName: input.companyName, country: input.country, website: input.website,
      representativeName: input.representativeName, position: input.position, profileImageFileId: image,
    }).where(eq(brandClientProfiles.userId, actor.userId));
    await audit(tx, { actorId: actor.userId, action: "brand.update", entityType: "brand", entityId: actor.userId });
  });
}

async function setOwnVisibility(db: Database, actor: Actor, visibility: "private" | "members") {
  const [current] = await db.select({ archivedAt: brandClientProfiles.archivedAt }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, actor.userId)).limit(1);
  if (!current) throw new DomainError("not_found");
  if (current.archivedAt) throw new DomainError("wrong_state");
  await db.transaction(async (tx) => {
    await tx.update(brandClientProfiles).set({ visibility }).where(eq(brandClientProfiles.userId, actor.userId));
    await audit(tx, { actorId: actor.userId, action: "brand.visibility", entityType: "brand", entityId: actor.userId, details: { visibility } });
  });
}

const ownOperations = [
  op({
    method: "PATCH", path: "/brands/me", tag: "Profiles", summary: "Update your own brand profile", auth: "user", output: dto.emptyDto,
    input: ownProfileInput, handler: ({ db, actor, input }) => updateOwnProfile(db, actor, input),
  }),
  op({
    method: "PATCH", path: "/brands/me/visibility", tag: "Profiles", summary: "Show or hide your brand profile", auth: "user", output: dto.emptyDto,
    input: z.object({ visibility: f.choice(["private", "members"]) }),
    handler: ({ db, actor, input }) => setOwnVisibility(db, actor, input.visibility),
  }),
];

export const brandOperations = [...ownOperations, ...adminBrandOperations];
