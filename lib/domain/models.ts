import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL, notInArray } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import {
  auditLogs, brandAssociations, campaignRecords, files, modelProfiles, modelReviews, professionalRelationships, reviewScores, users,
} from "@/lib/db/schema";
import { authorize, type Actor } from "@/lib/permissions/check";
import { hiddenFrom } from "./blocks";
import { holdsRole } from "./age";
import { audit } from "./audit";
import { adminModelOperations } from "./admin-profiles";
import { COUNTED_REVIEW_STATUSES, JOB_CATEGORIES, MODEL_ROLES } from "./constants";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { isGuardianOf } from "./guardians";
import { notify } from "./notify";
import { isUnclaimedEmail } from "./people";
import { emptyReputation, reputationOf, type Reputation } from "./reputation";
import type { Settings } from "./settings";

export const MODEL_SORTS = ["name", "newest", "reputation"] as const;

export const modelFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  country: z.string().length(2).optional(),
  city: z.string().trim().max(80).optional(),
  verifiedWork: z.literal("1").optional(),
  reviewed: z.literal("1").optional(),
  workedWithMe: z.literal("1").optional(),
  sort: z.enum(MODEL_SORTS).default("name"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ModelFilter = z.input<typeof modelFilterSchema>;

export const staffModelFilterSchema = modelFilterSchema.omit({ workedWithMe: true }).extend({
  visibility: z.enum(["private", "members"]).optional(),
  archived: z.enum(["all", "active", "archived"]).default("all"),
  claimable: z.enum(["true", "false"]).optional(),
});

const like = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

const counted = sql.join(COUNTED_REVIEW_STATUSES.map((status) => sql`${status}`), sql`, `);
const reviewCount = sql`(select count(*)::int from ${modelReviews} r where r.model_id = model_profiles.id and r.status in (${counted}))`;
const reviewAverage = sql`(select avg(s.score) from ${modelReviews} r join ${reviewScores} s on s.model_review_id = r.id where r.model_id = model_profiles.id and r.status in (${counted}))`;
const verifiedWork = sql<boolean>`exists (select 1 from ${campaignRecords} c where c.model_id = model_profiles.id and c.status = 'verified')`;

/** What approved agencies, photographers and brands can see. No age, contact or account details. */
const visibleColumns = {
  id: modelProfiles.id, slug: modelProfiles.slug, professionalName: modelProfiles.professionalName, country: modelProfiles.country,
  city: sql<string | null>`case when ${modelProfiles.showCity} then ${modelProfiles.city} end`,
  bio: modelProfiles.bio, experience: modelProfiles.experience, portfolioUrl: modelProfiles.portfolioUrl, instagramUrl: modelProfiles.instagramUrl,
  profileImageFileId: modelProfiles.profileImageFileId, synthetic: modelProfiles.synthetic, archived: sql<boolean>`${modelProfiles.archivedAt} is not null`, verifiedWork,
};
export interface VisibleModel {
  id: string; slug: string; professionalName: string; country: string; city: string | null; bio: string; experience: string;
  portfolioUrl: string | null; instagramUrl: string | null; profileImageFileId: string | null; synthetic: boolean; archived: boolean; verifiedWork: boolean;
  reputation: Reputation | null;
}

export interface StaffModel {
  id: string; slug: string; professionalName: string; country: string; city: string | null; showCity: boolean; visibility: "private" | "members";
  userId: string; ownerName: string; ownerEmail: string; createdAt: Date; suspended: boolean; archived: boolean; claimable: boolean;
  placeholder: boolean; verifiedWork: boolean; reviewCount: number;
}

export const MODELS_PER_PAGE = 24;
/** Suspended people disappear from the directory, and come back when the suspension is lifted. So do models whose role was revoked. */
const shown = and(
  eq(modelProfiles.visibility, "members"),
  sql`exists (select 1 from users where users.id = ${modelProfiles.userId} and users.suspended_at is null)`,
  holdsRole(modelProfiles.userId, MODEL_ROLES),
);
export const listedModel = and(shown, isNull(modelProfiles.archivedAt));

/** Model reviews may be limited to the person they are about. That decision is still open (23.5). */
export const modelReviewsVisible = (settings: Settings) => settings["visibility.model_reviews"] === "eligible_members";

async function attach(db: Db, rows: Array<Omit<VisibleModel, "reputation">>, settings: Settings): Promise<VisibleModel[]> {
  if (!modelReviewsVisible(settings)) return rows.map((row) => ({ ...row, reputation: null }));
  const reputation = await reputationOf(db, "model", rows.map((row) => row.id), settings["reputation.minimum_reviews"]);
  return rows.map((row) => ({ ...row, reputation: reputation.get(row.id) ?? emptyReputation("model") }));
}

function orderBy(filter: ModelFilter, settings: Settings, reviewsVisible: boolean): SQL[] {
  const name = [asc(modelProfiles.professionalName), asc(modelProfiles.id)];
  if (filter.sort === "newest") return [desc(modelProfiles.createdAt), ...name];
  if (filter.sort === "reputation" && reviewsVisible) {
    return [sql`case when ${reviewCount} >= ${settings["reputation.minimum_reviews"]} then ${reviewAverage} end desc nulls last`, ...name];
  }
  return name;
}

function memberConditions(actor: Actor, settings: Settings, filter: ModelFilter): Array<SQL | undefined> {
  return [
    listedModel,
    filter.q ? ilike(modelProfiles.professionalName, like(filter.q)) : undefined,
    filter.country ? eq(modelProfiles.country, filter.country) : undefined,
    filter.city ? and(eq(modelProfiles.showCity, true), ilike(modelProfiles.city, like(filter.city))) : undefined,
    filter.verifiedWork ? verifiedWork : undefined,
    filter.reviewed && modelReviewsVisible(settings) ? sql`${reviewCount} > 0` : undefined,
    filter.workedWithMe
      ? sql`exists (select 1 from ${professionalRelationships} r where r.user_id = ${actor.userId} and r.role = 'photographer' and r.status = 'verified' and r.archived_at is null and r.target_model_id = model_profiles.id)`
      : undefined,
  ];
}

const pageOffset = (filter: { page?: unknown }) => ((typeof filter.page === "number" ? filter.page : 1) - 1) * MODELS_PER_PAGE;

export async function searchModels(db: Db, actor: Actor, settings: Settings, filter: ModelFilter) {
  authorize(actor, "browse_models", settings);
  const { userIds } = await hiddenFrom(db, actor);
  const where = and(...memberConditions(actor, settings, filter), notInArray(modelProfiles.userId, userIds));
  const [rows, [total]] = await Promise.all([
    db.select(visibleColumns).from(modelProfiles).where(where).orderBy(...orderBy(filter, settings, modelReviewsVisible(settings))).limit(MODELS_PER_PAGE).offset(pageOffset(filter)),
    db.select({ n: count() }).from(modelProfiles).where(where),
  ]);
  return { rows: await attach(db, rows, settings), total: total?.n ?? 0 };
}

const staffColumns = {
  id: modelProfiles.id, slug: modelProfiles.slug, professionalName: modelProfiles.professionalName, country: modelProfiles.country,
  city: modelProfiles.city, showCity: modelProfiles.showCity, visibility: modelProfiles.visibility, userId: modelProfiles.userId,
  ownerName: users.name, ownerEmail: users.email,
  createdAt: modelProfiles.createdAt, suspended: sql<boolean>`users.suspended_at is not null`,
  archived: sql<boolean>`${modelProfiles.archivedAt} is not null`, claimable: modelProfiles.claimable, verifiedWork,
  reviewCount: sql<number>`${reviewCount}`,
};

export async function searchModelsForStaff(db: Db, settings: Settings, filter: z.input<typeof staffModelFilterSchema>): Promise<{ rows: StaffModel[]; total: number }> {
  const where = and(
    filter.q ? or(
      ilike(modelProfiles.professionalName, like(filter.q)),
      ilike(users.name, like(filter.q)),
      ilike(users.email, like(filter.q)),
    ) : undefined,
    filter.country ? eq(modelProfiles.country, filter.country) : undefined,
    filter.city ? ilike(modelProfiles.city, like(filter.city)) : undefined,
    filter.verifiedWork ? verifiedWork : undefined,
    filter.reviewed ? sql`${reviewCount} > 0` : undefined,
    filter.visibility ? eq(modelProfiles.visibility, filter.visibility) : undefined,
    filter.archived === "active" ? isNull(modelProfiles.archivedAt) : filter.archived === "archived" ? isNotNull(modelProfiles.archivedAt) : undefined,
    filter.claimable === "true" ? eq(modelProfiles.claimable, true) : filter.claimable === "false" ? eq(modelProfiles.claimable, false) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select(staffColumns).from(modelProfiles).innerJoin(users, eq(users.id, modelProfiles.userId)).where(where)
      .orderBy(...orderBy(filter, settings, true)).limit(MODELS_PER_PAGE).offset(pageOffset(filter)),
    db.select({ n: count() }).from(modelProfiles).innerJoin(users, eq(users.id, modelProfiles.userId)).where(where),
  ]);
  return { rows: rows.map((row) => ({ ...row, placeholder: isUnclaimedEmail(row.ownerEmail) })), total: total?.n ?? 0 };
}

export async function listedModelCountries(db: Db): Promise<string[]> {
  return (await db.selectDistinct({ country: modelProfiles.country }).from(modelProfiles).where(listedModel)).map((row) => row.country);
}

export async function modelCountriesForStaff(db: Db): Promise<string[]> {
  return (await db.selectDistinct({ country: modelProfiles.country }).from(modelProfiles)).map((row) => row.country);
}

export async function modelBySlug(db: Db, actor: Actor, settings: Settings, slug: string): Promise<VisibleModel | null> {
  authorize(actor, "browse_models", settings);
  const { userIds } = await hiddenFrom(db, actor);
  const rows = await db.select(visibleColumns).from(modelProfiles).where(and(eq(modelProfiles.slug, slug), shown, notInArray(modelProfiles.userId, userIds))).limit(1);
  return (await attach(db, rows, settings))[0] ?? null;
}

/** Campaigns appear only when proven. The brand is named only with confirmed permission. */
export async function provenCampaigns(db: Db, modelId: string) {
  return db.select({ id: campaignRecords.id, title: campaignRecords.title, category: campaignRecords.category, year: campaignRecords.year,
    brand: sql<string | null>`case when ${brandAssociations.permissionConfirmed} then ${brandAssociations.brandName} end` })
    .from(campaignRecords).leftJoin(brandAssociations, eq(brandAssociations.campaignId, campaignRecords.id))
    .where(and(eq(campaignRecords.modelId, modelId), eq(campaignRecords.status, "verified"))).orderBy(desc(campaignRecords.year));
}

/** Campaigns waiting for a check, with what the member said about naming the brand. */
export async function campaignQueue(db: Db) {
  const rows = await db.select({ campaign: campaignRecords, brand: brandAssociations.brandName, model: modelProfiles.professionalName, modelUserId: modelProfiles.userId, fileName: files.originalName }).from(campaignRecords)
    .innerJoin(modelProfiles, eq(modelProfiles.id, campaignRecords.modelId)).leftJoin(brandAssociations, eq(brandAssociations.campaignId, campaignRecords.id))
    .leftJoin(files, and(eq(files.id, campaignRecords.evidenceFileId), isNull(files.deletedAt))).where(eq(campaignRecords.status, "pending")).orderBy(asc(campaignRecords.createdAt)).limit(50);
  const claims = rows.length ? await db.select({ id: auditLogs.entityId, details: auditLogs.details }).from(auditLogs)
    .where(and(eq(auditLogs.entityType, "campaign"), eq(auditLogs.action, "campaign.submit"), inArray(auditLogs.entityId, rows.map((row) => row.campaign.id)))) : [];
  return rows.map((row) => ({ ...row, claimsPermission: claims.find((claim) => claim.id === row.campaign.id)?.details.claimsPermission === true }));
}

/** A model, or the guardian of one, cannot confirm that model's own campaigns. */
export const isInvolvedInCampaign = async (db: Db, actor: Actor, modelUserId: string): Promise<boolean> =>
  modelUserId === actor.userId || isGuardianOf(db, actor.userId, modelUserId);

// --- Own profile ------------------------------------------------------------

export async function ownProfile(db: Db, actor: Actor) {
  if (!actor.modelProfileId) return null;
  const [profile] = await db.select().from(modelProfiles).where(eq(modelProfiles.id, actor.modelProfileId)).limit(1);
  if (!profile) return null;
  const campaigns = await db.select({ campaign: campaignRecords, brand: brandAssociations.brandName }).from(campaignRecords)
    .leftJoin(brandAssociations, eq(brandAssociations.campaignId, campaignRecords.id)).where(eq(campaignRecords.modelId, profile.id)).orderBy(desc(campaignRecords.createdAt));
  return { profile, campaigns };
}

const profileInput = z.object({
  professionalName: f.text(120), country: f.country, city: f.text(80), showCity: z.boolean().default(false), bio: f.optionalText(1000), experience: f.text(2000, 20),
  portfolioUrl: f.url, instagramUrl: f.optionalUrl, image: f.files.default([]),
});

async function updateProfile(db: Database, actor: Actor, input: z.output<typeof profileInput>) {
  const own = await ownProfile(db, actor);
  if (!own) throw new DomainError("not_found");
  if (own.profile.archivedAt) throw new DomainError("wrong_state");
  if (actor.isMinor && !actor.guardianRelationshipId) throw new DomainError("guardian_required");
  const image = input.image[0] ?? null;
  if (image && image !== own.profile.profileImageFileId) await ownFiles(db, actor.userId, [image], "profile_image", "image");
  await db.transaction(async (tx) => {
    await tx.update(modelProfiles).set({
      professionalName: input.professionalName, country: input.country, city: input.city, bio: input.bio ?? "", experience: input.experience,
      portfolioUrl: input.portfolioUrl, instagramUrl: input.instagramUrl, profileImageFileId: image,
      // A young member's city is never shown, whatever the form says.
      showCity: actor.isMinor ? false : input.showCity, updatedAt: new Date(),
    }).where(eq(modelProfiles.id, own.profile.id));
    await audit(tx, { actorId: actor.userId, action: "model.update", entityType: "model", entityId: own.profile.id });
  });
}

export const modelOperations = [
  op({
    method: "PATCH", path: "/models/me", tag: "Profiles", summary: "Update your own model profile", auth: "user", output: dto.emptyDto, input: profileInput,
    handler: ({ db, actor, input }) => updateProfile(db, actor, input),
  }),
  op({
    method: "POST", path: "/models/me/visibility", tag: "Profiles", summary: "Show or hide your profile. For members under 18, only the guardian can", auth: "user", output: dto.emptyDto,
    input: z.object({ visibility: z.enum(["private", "members"]) }),
    handler: async ({ db, actor, input }) => {
      if (!actor.modelProfileId) throw new DomainError("not_found");
      const [profile] = await db.select({ archivedAt: modelProfiles.archivedAt }).from(modelProfiles).where(eq(modelProfiles.id, actor.modelProfileId)).limit(1);
      if (!profile) throw new DomainError("not_found");
      if (profile.archivedAt) throw new DomainError("wrong_state");
      // Hiding is always allowed. Showing is the guardian's decision, and needs a model role that has not been revoked.
      if (actor.isMinor && input.visibility === "members") throw new DomainError("guardian_only");
      if (input.visibility === "members" && !actor.roles.some((role) => MODEL_ROLES.includes(role))) throw new DomainError("role_not_allowed");
      await db.update(modelProfiles).set({ visibility: input.visibility, updatedAt: new Date() }).where(eq(modelProfiles.id, actor.modelProfileId));
      await audit(db, { actorId: actor.userId, action: "model.visibility", entityType: "model", entityId: actor.modelProfileId, details: input });
    },
  }),
  op({
    method: "POST", path: "/models/me/campaigns", tag: "Profiles", summary: "Add a campaign with evidence, for checking", auth: "user", output: dto.createdDto,
    input: z.object({
      title: f.text(160), brandName: f.text(120), category: f.choice(JOB_CATEGORIES), year: z.coerce.number({ error: f.code("bad_date") }).int().min(1980, f.code("bad_date")).max(new Date().getFullYear() + 1, f.code("bad_date")),
      permissionConfirmed: z.boolean().default(false), files: f.requiredFiles,
    }),
    handler: async ({ db, actor, input }) => {
      if (!actor.modelProfileId) throw new DomainError("role_not_allowed");
      const [profile] = await db.select({ archivedAt: modelProfiles.archivedAt }).from(modelProfiles).where(eq(modelProfiles.id, actor.modelProfileId)).limit(1);
      if (!profile) throw new DomainError("not_found");
      if (profile.archivedAt) throw new DomainError("wrong_state");
      const [file] = await ownFiles(db, actor.userId, input.files.slice(0, 1), "campaign");
      return db.transaction(async (tx) => {
        const [row] = await tx.insert(campaignRecords).values({ modelId: actor.modelProfileId!, title: input.title, category: input.category, year: input.year, evidenceFileId: file!.id }).returning();
        // The member's word alone does not publish a brand name: a reviewer confirms it.
        await tx.insert(brandAssociations).values({ campaignId: row!.id, brandName: input.brandName, permissionConfirmed: false });
        await audit(tx, { actorId: actor.userId, action: "campaign.submit", entityType: "campaign", entityId: row!.id, details: { claimsPermission: input.permissionConfirmed } });
        return { id: row!.id };
      });
    },
  }),
  op({
    method: "DELETE", path: "/models/me/campaigns/:id", tag: "Profiles", summary: "Remove one of your campaigns", auth: "user", output: dto.emptyDto, input: z.object({}),
    handler: async ({ db, actor, params }) => {
      if (!actor.modelProfileId) throw new DomainError("not_found");
      const [profile] = await db.select({ archivedAt: modelProfiles.archivedAt }).from(modelProfiles).where(eq(modelProfiles.id, actor.modelProfileId)).limit(1);
      if (!profile) throw new DomainError("not_found");
      if (profile.archivedAt) throw new DomainError("wrong_state");
      const [row] = await db.delete(campaignRecords).where(and(eq(campaignRecords.id, params.id!), eq(campaignRecords.modelId, actor.modelProfileId))).returning({ id: campaignRecords.id });
      if (!row) throw new DomainError("not_found");
      await audit(db, { actorId: actor.userId, action: "campaign.remove", entityType: "campaign", entityId: row.id });
    },
  }),
  op({
    method: "POST", path: "/admin/campaigns/:id/decide", tag: "Administration", summary: "Confirm or reject a campaign record", auth: { staff: "relationships" }, output: dto.emptyDto,
    input: z.object({ approve: z.boolean(), permissionConfirmed: z.boolean().default(false), reason: f.optionalText(2000) }),
    handler: async ({ db, actor, params, input }) => {
      if (!input.approve && !input.reason) throw invalidField("reason", "required");
      const row = await db.transaction(async (tx) => {
        const [done] = await tx.update(campaignRecords).set({ status: input.approve ? "verified" : "rejected", reason: input.reason, decidedBy: actor.userId, decidedAt: new Date() })
          .where(and(eq(campaignRecords.id, params.id!), eq(campaignRecords.status, "pending"))).returning();
        if (!done) throw new DomainError("wrong_state");
        const [owner] = await tx.select({ userId: modelProfiles.userId }).from(modelProfiles).where(eq(modelProfiles.id, done.modelId));
        if (owner && (await isInvolvedInCampaign(tx, actor, owner.userId))) throw new DomainError("conflict_of_interest");
        await tx.update(brandAssociations).set({ permissionConfirmed: input.approve && input.permissionConfirmed }).where(eq(brandAssociations.campaignId, done.id));
        await audit(tx, { actorId: actor.userId, asStaff: true, action: input.approve ? "campaign.verify" : "campaign.reject", entityType: "campaign", entityId: done.id, reason: input.reason });
        return done;
      });
      const [model] = await db.select({ userId: modelProfiles.userId }).from(modelProfiles).where(eq(modelProfiles.id, row.modelId));
      if (model) await notify(db, { userId: model.userId, type: "campaign_decided", href: "/app/profile" });
    },
  }),
  ...adminModelOperations,
];
