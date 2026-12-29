import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, or, sql, type SQL, notInArray } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import {
  agencyClaims, agencyPrivate, agencyProfiles, agencyRepresentatives, agencyReviews, agencyViews, savedAgencies, users, verificationDocuments,
} from "@/lib/db/schema";
import { authorize, type Actor } from "@/lib/permissions/check";
import { NOTHING_HIDDEN, type Hidden } from "./blocks";
import { adminAgencyOperations } from "./admin-profiles";
import { byImportance } from "./agency-importance";
import { agencyImportOperations, awaitingApproval } from "./agency-imports";
import { audit } from "./audit";
import { COUNTED_REVIEW_STATUSES, MARKETS } from "./constants";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { notify } from "./notify";
import { isAgencyInviteOnly, isOwnApplicationAgency, rejectPendingProfileClaimsForAgency } from "./profile-claims";
import { publicSummary, publicSummaryFilterSchema, searchPublicDirectory, type PublicSummary } from "./public-directory";
import { emptyReputation, reputationOf, type Reputation } from "./reputation";
import type { Settings } from "./settings";

/**
 * The only columns that may leave this module. Adding one here makes it public,
 * so private details stay in agency_private, which is never selected.
 */
const publicColumns = {
  id: agencyProfiles.id, slug: agencyProfiles.slug, name: agencyProfiles.name, kind: agencyProfiles.kind, country: agencyProfiles.country, city: agencyProfiles.city,
  description: agencyProfiles.description, markets: agencyProfiles.markets, website: agencyProfiles.website, instagram: agencyProfiles.instagram, logoFileId: agencyProfiles.logoFileId,
  claimed: sql<boolean>`${agencyProfiles.claimedAt} is not null`, businessVerified: sql<boolean>`${agencyProfiles.businessVerifiedAt} is not null`,
  // Booking arrangements appear only once they have been checked.
  offersOnStay: sql<boolean | null>`case when ${agencyProfiles.bookingModelVerifiedAt} is not null then ${agencyProfiles.offersOnStay} end`,
  offersDirectBooking: sql<boolean | null>`case when ${agencyProfiles.bookingModelVerifiedAt} is not null then ${agencyProfiles.offersDirectBooking} end`,
  founderAffiliated: agencyProfiles.founderAffiliated, synthetic: agencyProfiles.synthetic, updatedAt: agencyProfiles.updatedAt,
  archived: sql<boolean>`${agencyProfiles.archivedAt} is not null`,
};

export interface PublicAgency {
  id: string; slug: string; name: string; kind: "mother" | "local"; country: string; city: string; description: string; markets: string[];
  website: string | null; instagram: string | null; logoFileId: string | null; claimed: boolean; businessVerified: boolean;
  offersOnStay: boolean | null; offersDirectBooking: boolean | null; founderAffiliated: boolean; synthetic: boolean; archived: boolean; updatedAt: Date;
  reputation: Reputation;
}

export const AGENCY_SORTS = ["name", "place", "reputation", "updated"] as const;
export const LISTING_STATES = ["unclaimed", "claimed", "verified"] as const;
export const AGENCIES_PER_PAGE = 20;

export const agencyFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  country: z.string().length(2).optional(),
  city: z.string().trim().max(80).optional(),
  kind: z.enum(["mother", "local"]).optional(),
  market: z.enum(MARKETS).optional(),
  booking: z.enum(["on_stay", "direct"]).optional(),
  state: z.enum(LISTING_STATES).optional(),
  reviewed: z.literal("1").optional(),
  sort: z.enum(AGENCY_SORTS).default("name"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type AgencyFilter = z.output<typeof agencyFilterSchema>;

const like = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

/**
 * Search results depend only on the filters and, when asked for, on published
 * reviews. Nothing about payment is read here, so it cannot affect the order.
 */
export async function searchAgencies(db: Db, filter: AgencyFilter, settings: Settings, options: { cityNames?: string[]; hidden?: Hidden } = {}): Promise<{ rows: PublicAgency[]; total: number }> {
  const counted = sql.join(COUNTED_REVIEW_STATUSES.map((status) => sql`${status}`), sql`, `);
  const reviewCount = sql`(select count(*) from ${agencyReviews} r where r.agency_id = ${agencyProfiles.id} and r.status in (${counted}))`;
  const average = sql`(select avg(s.score) from ${agencyReviews} r join review_scores s on s.agency_review_id = r.id where r.agency_id = ${agencyProfiles.id} and r.status in (${counted}))`;
  const conditions: Array<SQL | undefined> = [
    eq(agencyProfiles.listed, true),
    isNull(agencyProfiles.archivedAt),
    notInArray(agencyProfiles.id, options.hidden?.agencyIds ?? []),
    filter.q ? or(ilike(agencyProfiles.name, like(filter.q)), ilike(agencyProfiles.city, like(filter.q))) : undefined,
    filter.country ? eq(agencyProfiles.country, filter.country) : undefined,
    options.cityNames ? inArray(agencyProfiles.city, options.cityNames) : undefined,
    filter.city ? ilike(agencyProfiles.city, like(filter.city)) : undefined,
    filter.kind ? eq(agencyProfiles.kind, filter.kind) : undefined,
    filter.market ? sql`${filter.market} = any(${agencyProfiles.markets})` : undefined,
    filter.booking ? and(isNotNull(agencyProfiles.bookingModelVerifiedAt), eq(filter.booking === "on_stay" ? agencyProfiles.offersOnStay : agencyProfiles.offersDirectBooking, true)) : undefined,
    filter.state === "unclaimed" ? isNull(agencyProfiles.claimedAt) : filter.state === "claimed" ? isNotNull(agencyProfiles.claimedAt) : filter.state === "verified" ? isNotNull(agencyProfiles.businessVerifiedAt) : undefined,
    filter.reviewed ? sql`${reviewCount} > 0` : undefined,
  ];
  const order: SQL[] =
    filter.sort === "place" ? [asc(agencyProfiles.country), asc(agencyProfiles.city), asc(agencyProfiles.name)]
    : filter.sort === "updated" ? [desc(agencyProfiles.updatedAt), asc(agencyProfiles.name)]
    // Agencies with too few reviews for an average come after the rest, by name.
    : filter.sort === "reputation" ? [sql`case when ${reviewCount} >= ${settings["reputation.minimum_reviews"]} then ${average} end desc nulls last`, asc(agencyProfiles.name)]
    : filter.q ? [sql`(lower(${agencyProfiles.name}) like ${`${filter.q.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`}) desc`, asc(agencyProfiles.name)] : [asc(agencyProfiles.name)];
  const where = and(...conditions);
  const [rows, [total]] = await Promise.all([
    db.select(publicColumns).from(agencyProfiles).where(where).orderBy(...order, asc(agencyProfiles.id)).limit(AGENCIES_PER_PAGE).offset((filter.page - 1) * AGENCIES_PER_PAGE),
    db.select({ n: count() }).from(agencyProfiles).where(where),
  ]);
  return { rows: await withReputation(db, rows, settings), total: total?.n ?? 0 };
}

async function withReputation<T extends { id: string }>(db: Db, rows: T[], settings: Settings): Promise<Array<T & { reputation: Reputation }>> {
  const reputation = await reputationOf(db, "agency", rows.map((row) => row.id), settings["reputation.minimum_reviews"]);
  return rows.map((row) => ({ ...row, reputation: reputation.get(row.id) ?? emptyReputation("agency") }));
}

export async function agencyBySlug(db: Db, slug: string, settings: Settings, hidden: Hidden = NOTHING_HIDDEN): Promise<PublicAgency | null> {
  const rows = await db.select(publicColumns).from(agencyProfiles).where(and(eq(agencyProfiles.slug, slug), eq(agencyProfiles.listed, true), notInArray(agencyProfiles.id, hidden.agencyIds))).limit(1);
  return (await withReputation(db, rows, settings))[0] ?? null;
}

export async function agenciesByIds(db: Db, ids: string[], settings: Settings, hidden: Hidden = NOTHING_HIDDEN): Promise<PublicAgency[]> {
  if (ids.length === 0) return [];
  const rows = await db.select(publicColumns).from(agencyProfiles).where(and(inArray(agencyProfiles.id, ids), notInArray(agencyProfiles.id, hidden.agencyIds), eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt))).orderBy(asc(agencyProfiles.name));
  return withReputation(db, rows, settings);
}

/** Countries that have at least one listing, for the filter. */
export async function listedCountries(db: Db): Promise<string[]> {
  return (await db.selectDistinct({ country: agencyProfiles.country }).from(agencyProfiles).where(and(eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt)))).map((row) => row.country);
}

export async function listedAgencyCount(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(agencyProfiles).where(and(eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt)));
  return Number(row?.n ?? 0);
}

export const staffAgencyFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  country: z.string().length(2).optional(),
  kind: z.enum(["mother", "local"]).optional(),
  listed: z.enum(["true", "false"]).optional(),
  state: z.enum(LISTING_STATES).optional(),
  archived: z.enum(["all", "active", "archived"]).default("all"),
  claimable: z.enum(["true", "false"]).optional(),
  approval: z.enum(["waiting"]).optional(),
  sort: z.enum(["importance", "name", "newest", "updated"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export interface StaffAgency {
  id: string; slug: string; name: string; kind: "mother" | "local"; country: string; city: string; listed: boolean;
  claimed: boolean; businessVerified: boolean; claimable: boolean; archived: boolean; founderAffiliated: boolean;
  website: string | null; createdAt: Date; updatedAt: Date;
}

export async function searchAgenciesForStaff(db: Db, filter: z.input<typeof staffAgencyFilterSchema>): Promise<{ rows: StaffAgency[]; total: number }> {
  const current = typeof filter.page === "number" ? filter.page : 1;
  const archivedAt = filter.archived ?? "all";
  const sort = filter.sort ?? (filter.approval === "waiting" ? "importance" : "name");
  const where = and(
    filter.q ? or(ilike(agencyProfiles.name, like(filter.q)), ilike(agencyProfiles.city, like(filter.q))) : undefined,
    filter.country ? eq(agencyProfiles.country, filter.country) : undefined,
    filter.kind ? eq(agencyProfiles.kind, filter.kind) : undefined,
    filter.listed === "true" ? eq(agencyProfiles.listed, true) : filter.listed === "false" ? eq(agencyProfiles.listed, false) : undefined,
    filter.state === "unclaimed" ? isNull(agencyProfiles.claimedAt) : filter.state === "claimed" ? isNotNull(agencyProfiles.claimedAt) : filter.state === "verified" ? isNotNull(agencyProfiles.businessVerifiedAt) : undefined,
    archivedAt === "active" ? isNull(agencyProfiles.archivedAt) : archivedAt === "archived" ? isNotNull(agencyProfiles.archivedAt) : undefined,
    filter.claimable === "true" ? eq(agencyProfiles.claimable, true) : filter.claimable === "false" ? eq(agencyProfiles.claimable, false) : undefined,
    filter.approval === "waiting" ? awaitingApproval : undefined,
  );
  const order: SQL[] = sort === "updated" ? [desc(agencyProfiles.updatedAt), asc(agencyProfiles.name)] : sort === "newest" ? [desc(agencyProfiles.createdAt), asc(agencyProfiles.name)] : [...(sort === "importance" ? byImportance : []), asc(agencyProfiles.name), asc(agencyProfiles.id)];
  const columns = {
    id: agencyProfiles.id, slug: agencyProfiles.slug, name: agencyProfiles.name, kind: agencyProfiles.kind,
    country: agencyProfiles.country, city: agencyProfiles.city, listed: agencyProfiles.listed,
    claimed: sql<boolean>`${agencyProfiles.claimedAt} is not null`, businessVerified: sql<boolean>`${agencyProfiles.businessVerifiedAt} is not null`,
    claimable: agencyProfiles.claimable, archived: sql<boolean>`${agencyProfiles.archivedAt} is not null`,
    founderAffiliated: agencyProfiles.founderAffiliated, website: agencyProfiles.website, createdAt: agencyProfiles.createdAt, updatedAt: agencyProfiles.updatedAt,
  };
  const [rows, [total]] = await Promise.all([
    db.select(columns).from(agencyProfiles).where(where).orderBy(...order).limit(AGENCIES_PER_PAGE).offset((current - 1) * AGENCIES_PER_PAGE),
    db.select({ n: count() }).from(agencyProfiles).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

// --- Shortlist and views ----------------------------------------------------

export const savedAgencyIds = async (db: Db, userId: string) =>
  (await db.select({ id: savedAgencies.agencyId }).from(savedAgencies).where(eq(savedAgencies.userId, userId)).orderBy(desc(savedAgencies.createdAt))).map((row) => row.id);

export async function recordView(db: Db, userId: string, agencyId: string): Promise<void> {
  await db.insert(agencyViews).values({ userId, agencyId }).onConflictDoUpdate({ target: [agencyViews.userId, agencyViews.agencyId], set: { viewedAt: new Date() } });
}

export async function recentlyViewed(db: Db, userId: string, limit: number): Promise<string[]> {
  return (await db.select({ id: agencyViews.agencyId }).from(agencyViews).where(eq(agencyViews.userId, userId)).orderBy(desc(agencyViews.viewedAt)).limit(limit)).map((row) => row.id);
}

/** Members who viewed the profile in 90 days. Hidden while the number could point to a person. */
export async function viewerCount(db: Db, agencyId: string): Promise<number | null> {
  const since = new Date(Date.now() - 90 * 86_400_000);
  const [row] = await db.select({ n: count() }).from(agencyViews).where(and(eq(agencyViews.agencyId, agencyId), gte(agencyViews.viewedAt, since)));
  return row && row.n >= 5 ? row.n : null;
}

// --- Managing a profile -----------------------------------------------------

export async function managedAgencies(db: Db, actor: Actor) {
  if (actor.agencyIds.length === 0) return [];
  return db.select().from(agencyProfiles).where(inArray(agencyProfiles.id, actor.agencyIds)).orderBy(asc(agencyProfiles.name));
}

const editable = z.object({
  description: f.text(1500, 20),
  markets: z.array(f.choice(MARKETS), { error: f.code("required") }).min(1, f.code("required")),
  website: f.url,
  instagram: f.optionalUrl,
  offersOnStay: z.boolean().default(false),
  offersDirectBooking: z.boolean().default(false),
  logo: f.files.default([]),
});

async function updateAgency(db: Database, actor: Actor, settings: Settings, agencyId: string, input: z.output<typeof editable>) {
  authorize(actor, "claim_agency", settings);
  if (!actor.agencyIds.includes(agencyId)) throw new DomainError("not_found");
  const [current] = await db.select().from(agencyProfiles).where(eq(agencyProfiles.id, agencyId)).limit(1);
  if (!current) throw new DomainError("not_found");
  if (current.archivedAt) throw new DomainError("wrong_state");
  const logoFileId = input.logo[0] ?? null;
  // An unchanged logo may have been uploaded by a colleague, so only new files are checked.
  if (logoFileId && logoFileId !== current.logoFileId) await ownFiles(db, actor.userId, [logoFileId], "agency_logo", "logo");
  const arrangementsChanged = current.offersOnStay !== input.offersOnStay || current.offersDirectBooking !== input.offersDirectBooking;
  await db.transaction(async (tx) => {
    await tx.update(agencyProfiles).set({
      description: input.description, markets: input.markets, website: input.website, instagram: input.instagram, logoFileId,
      offersOnStay: input.offersOnStay, offersDirectBooking: input.offersDirectBooking,
      bookingModelVerifiedAt: arrangementsChanged ? null : current.bookingModelVerifiedAt, updatedAt: new Date(),
    }).where(eq(agencyProfiles.id, agencyId));
    await audit(tx, { actorId: actor.userId, action: "agency.update", entityType: "agency", entityId: agencyId, details: { arrangementsChanged } });
  });
}

async function claimAgency(db: Database, actor: Actor, settings: Settings, agencyId: string, input: { position: string; statement: string; files: string[] }) {
  const role = authorize(actor, "claim_agency", settings);
  const [agency] = await db.select().from(agencyProfiles).where(and(eq(agencyProfiles.id, agencyId), eq(agencyProfiles.listed, true))).limit(1);
  if (!agency) throw new DomainError("not_found");
  if (agency.archivedAt || agency.claimedAt) throw new DomainError("wrong_state");
  if (await isAgencyInviteOnly(db, agency.id)) throw new DomainError("wrong_state");
  if (await isOwnApplicationAgency(db, agency.id, actor.userId)) throw new DomainError("own_profile");
  if ((role === "mother_agency") !== (agency.kind === "mother")) throw new DomainError("role_not_allowed");
  const documents = await ownFiles(db, actor.userId, input.files, "claim");
  return db.transaction(async (tx) => {
    const [open] = await tx.select({ id: agencyClaims.id }).from(agencyClaims).where(and(eq(agencyClaims.agencyId, agencyId), eq(agencyClaims.userId, actor.userId), eq(agencyClaims.status, "pending"))).limit(1);
    if (open) throw new DomainError("already_exists");
    const [claim] = await tx.insert(agencyClaims).values({ agencyId, userId: actor.userId, position: input.position, statement: input.statement }).returning();
    await tx.insert(verificationDocuments).values(documents.map((file) => ({ fileId: file.id, claimId: claim!.id })));
    await audit(tx, { actorId: actor.userId, action: "claim.submit", entityType: "claim", entityId: claim!.id });
    return { id: claim!.id };
  });
}

async function decideClaim(db: Database, staff: Actor, claimId: string, input: { approve: boolean; reason: string | null }) {
  if (!input.approve && !input.reason) throw invalidField("reason", "required");
  const result = await db.transaction(async (tx) => {
    const [row] = await tx.update(agencyClaims)
      .set({ status: input.approve ? "verified" : "rejected", reason: input.reason, decidedBy: staff.userId, decidedAt: new Date() })
      .where(and(eq(agencyClaims.id, claimId), eq(agencyClaims.status, "pending"))).returning();
    if (!row) throw new DomainError("wrong_state");
    if (row.userId === staff.userId) throw new DomainError("conflict_of_interest");
    let rejectedProfileClaims: Array<{ id: string; claimantId: string }> = [];
    if (input.approve) {
      const now = new Date();
      const [agency] = await tx.update(agencyProfiles).set({ claimedAt: now, businessVerifiedAt: now, claimable: false, updatedAt: now })
        .where(and(eq(agencyProfiles.id, row.agencyId), isNull(agencyProfiles.claimedAt), isNull(agencyProfiles.archivedAt))).returning({ id: agencyProfiles.id });
      if (!agency) {
        const [target] = await tx.select({ archivedAt: agencyProfiles.archivedAt }).from(agencyProfiles).where(eq(agencyProfiles.id, row.agencyId)).limit(1);
        if (!target) throw new DomainError("not_found");
        if (target.archivedAt) throw new DomainError("wrong_state");
        throw new DomainError("conflict");
      }
      await tx.insert(agencyRepresentatives).values({ agencyId: row.agencyId, userId: row.userId, position: row.position }).onConflictDoUpdate({ target: [agencyRepresentatives.agencyId, agencyRepresentatives.userId], set: { revokedAt: null } });
      rejectedProfileClaims = await rejectPendingProfileClaimsForAgency(tx, row.agencyId, staff.userId, row.id);
    }
    await audit(tx, { actorId: staff.userId, asStaff: true, action: input.approve ? "claim.approve" : "claim.reject", entityType: "claim", entityId: claimId, reason: input.reason });
    return { row, rejectedProfileClaims };
  });
  await notify(db, { userId: result.row.userId, type: "claim_decided", href: "/app/organisation" });
  for (const rejected of result.rejectedProfileClaims) await notify(db, { userId: rejected.claimantId, type: "profile_claim_rejected", href: "/app/claims" });
}

const requireBrowse = (actor: Actor | null, settings: Settings) => authorize(actor, "browse_directory", settings);

const publicAgencyOf = (summary: PublicSummary) => ({
  id: summary.id, slug: summary.slug ?? summary.key, name: summary.name, country: summary.country, logoFileId: summary.imageFileId,
});

export const agencyOperations = [
  op({
    method: "GET", path: "/agencies", tag: "Directory", summary: "Search listed agencies", auth: "public", output: dto.publicAgencyPageDto, input: publicSummaryFilterSchema,
    handler: async ({ db, input }) => {
      const { rows, total } = await searchPublicDirectory(db, "agency", input);
      return { rows: rows.map(publicAgencyOf), total };
    },
  }),
  op({
    method: "GET", path: "/agencies/:slug", tag: "Directory", summary: "One agency’s public profile", auth: "public", output: dto.publicAgencySummaryDto,
    handler: async ({ db, params }) => {
      const summary = await publicSummary(db, "agency", params.slug!);
      if (!summary) throw new DomainError("not_found");
      return publicAgencyOf(summary);
    },
  }),
  op({
    method: "POST", path: "/agencies/:id/save", tag: "Directory", summary: "Add an agency to your private shortlist", auth: "user", output: dto.emptyDto, input: z.object({}),
    handler: async ({ db, actor, settings, params }) => {
      requireBrowse(actor, settings);
      const [agency] = await agenciesByIds(db, [params.id!], settings);
      if (!agency) throw new DomainError("not_found");
      await db.insert(savedAgencies).values({ userId: actor.userId, agencyId: agency.id }).onConflictDoNothing();
    },
  }),
  op({
    method: "DELETE", path: "/agencies/:id/save", tag: "Directory", summary: "Remove an agency from your shortlist", auth: "user", output: dto.emptyDto, input: z.object({}),
    handler: async ({ db, actor, params }) => void (await db.delete(savedAgencies).where(and(eq(savedAgencies.userId, actor.userId), eq(savedAgencies.agencyId, params.id!)))),
  }),
  op({
    method: "PATCH", path: "/agencies/:id", tag: "Directory", summary: "Update an agency you represent", auth: "user", output: dto.emptyDto, input: editable,
    handler: ({ db, actor, settings, params, input }) => updateAgency(db, actor, settings, params.id!, input),
  }),
  op({
    method: "POST", path: "/agencies/:id/claims", tag: "Directory", summary: "Claim an unclaimed listing", auth: "user", output: dto.createdDto,
    input: z.object({ position: f.text(80), statement: f.text(1500, 20), files: f.requiredFiles }),
    handler: ({ db, actor, settings, params, input }) => claimAgency(db, actor, settings, params.id!, input),
  }),
  op({
    method: "POST", path: "/admin/claims/:id/decide", tag: "Administration", summary: "Approve or reject an agency claim", auth: { staff: "claims" }, output: dto.emptyDto,
    input: z.object({ approve: z.boolean(), reason: f.optionalText(2000) }),
    handler: ({ db, actor, params, input }) => decideClaim(db, actor, params.id!, input),
  }),
  ...adminAgencyOperations,
  ...agencyImportOperations,
];

/** Staff view. The private part is joined only here. */
export async function agencyForStaff(db: Db, id: string) {
  const [row] = await db.select({ agency: agencyProfiles, details: agencyPrivate }).from(agencyProfiles).leftJoin(agencyPrivate, eq(agencyPrivate.agencyId, agencyProfiles.id)).where(eq(agencyProfiles.id, id)).limit(1);
  if (!row) return null;
  const people = await db.select({ name: users.name, email: users.email, position: agencyRepresentatives.position }).from(agencyRepresentatives).innerJoin(users, eq(users.id, agencyRepresentatives.userId)).where(and(eq(agencyRepresentatives.agencyId, id), isNull(agencyRepresentatives.revokedAt)));
  return { ...row, people };
}

