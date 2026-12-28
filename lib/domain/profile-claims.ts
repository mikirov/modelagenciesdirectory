import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import {
  accounts, agencyClaims, agencyInvites, agencyProfiles, agencyRepresentatives, agencyReviews, applications, brandClientProfiles, brandReviews, campaignRecords, files,
  memberships, modelPrivate, modelProfiles, modelReviews, photographerProfiles, photographerReviews, profileClaimDocuments, profileClaims,
  professionalRelationships, reviewAppeals, reviewDisputes, reviewEvidence, reviewResponses, sessions, subscriptionRecords, userRoles, users,
} from "@/lib/db/schema";
import { PROFILE_CLAIM_TARGET_TYPES, type ProfileClaimTargetType } from "@/lib/db/schema/claims";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { ADULT_AGE, isErased, type DecisionStatus, type MemberRole } from "./constants";
import { ageOn, today } from "./dates";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { notify } from "./notify";
import { isReservedEmail } from "./people";

export const PROFILE_CLAIMS_PER_PAGE = 50;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESERVED_EXAMPLE_DOMAINS = ["example.com", "example.org", "example.net"] as const;
const SUPERSEDED_BY_AGENCY_REASON = "The listing was verified through the agency claim process.";
const SUPERSEDED_BY_PROFILE_REASON = "The listing was verified through a profile claim.";

const emailDomain = (value: string): string => {
  const at = value.lastIndexOf("@");
  return at === -1 ? value : value.slice(at + 1);
};

export const isPlaceholderOwnerEmail = (email: string): boolean => {
  const value = email.trim().toLowerCase();
  if (isErased(value)) return false;
  const domain = emailDomain(value);
  if (isReservedEmail(domain)) return true;
  if (domain.endsWith(".test") || domain.endsWith(".example")) return true;
  return RESERVED_EXAMPLE_DOMAINS.some((reserved) => domain === reserved || domain.endsWith(`.${reserved}`));
};

async function placeholderUser(db: Db, owner: { id: string; email: string }): Promise<boolean> {
  if (isErased(owner.email.trim().toLowerCase())) return false;
  if (isPlaceholderOwnerEmail(owner.email)) return true;
  const [account] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, owner.id)).limit(1);
  return !account;
}

export async function isClaimableOwner(db: Db, userId: string): Promise<boolean> {
  const [owner] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
  return owner ? placeholderUser(db, owner) : false;
}

export interface ClaimTarget {
  type: ProfileClaimTargetType;
  id: string;
  key: string;
  displayName: string;
  link: string;
  ownerUserId: string | null;
  ownerUserIds: string[];
  ownerIsPlaceholder: boolean;
  archived: boolean;
  claimable: boolean;
  inviteOnly: boolean;
  slug?: string | null;
  agencyKind?: "mother" | "local";
}

export const isClaimableTarget = (target: ClaimTarget): boolean => !target.archived && target.claimable && target.ownerIsPlaceholder && !target.inviteOnly;
export const isApprovableTarget = (target: ClaimTarget): boolean => !target.archived && target.claimable && target.ownerIsPlaceholder;

export async function isAgencyInviteOnly(db: Db, agencyId: string): Promise<boolean> {
  if (!UUID_PATTERN.test(agencyId)) return false;
  const [invite] = await db.select({ id: agencyInvites.id }).from(agencyInvites).where(eq(agencyInvites.agencyId, agencyId)).limit(1);
  return Boolean(invite);
}

export async function isOwnApplicationAgency(db: Db, agencyId: string, userId: string): Promise<boolean> {
  if (!UUID_PATTERN.test(agencyId)) return false;
  const [row] = await db.select({ id: applications.id }).from(applications).where(and(
    eq(applications.userId, userId),
    sql`${applications.answers}->>'createdAgencyId' = ${agencyId}`,
  )).limit(1);
  return Boolean(row);
}

async function activeAgencyOwners(db: Db, agencyId: string) {
  const representatives = await db.select({ userId: agencyRepresentatives.userId }).from(agencyRepresentatives)
    .where(and(eq(agencyRepresentatives.agencyId, agencyId), isNull(agencyRepresentatives.revokedAt)));
  if (representatives.length === 0) return { ownerUserIds: [] as string[], ownerIsPlaceholder: true };
  const rows = await db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, representatives.map((row) => row.userId)));
  const checks = await Promise.all(rows.map((row) => placeholderUser(db, row)));
  return { ownerUserIds: rows.map((row) => row.id), ownerIsPlaceholder: checks.every(Boolean) };
}

export async function resolveClaimTarget(db: Db, targetType: ProfileClaimTargetType, targetId: string): Promise<ClaimTarget | null> {
  if (!targetId) return null;
  if (targetType === "model") {
    const match = UUID_PATTERN.test(targetId) ? eq(modelProfiles.id, targetId) : eq(modelProfiles.slug, targetId);
    const [row] = await db.select({
      id: modelProfiles.id, slug: modelProfiles.slug, professionalName: modelProfiles.professionalName,
      ownerId: users.id, ownerEmail: users.email, archivedAt: modelProfiles.archivedAt, claimable: modelProfiles.claimable,
    }).from(modelProfiles).innerJoin(users, eq(users.id, modelProfiles.userId)).where(match).limit(1);
    if (!row) return null;
    return {
      type: "model", id: row.id, key: row.id, displayName: row.professionalName, link: `/models/${row.slug}`,
      ownerUserId: row.ownerId, ownerUserIds: [row.ownerId], ownerIsPlaceholder: await placeholderUser(db, { id: row.ownerId, email: row.ownerEmail }),
      archived: row.archivedAt !== null, claimable: row.claimable, inviteOnly: false, slug: row.slug,
    };
  }
  if (targetType === "photographer") {
    const [row] = await db.select({
      userId: photographerProfiles.userId, professionalName: photographerProfiles.professionalName, ownerEmail: users.email,
      archivedAt: photographerProfiles.archivedAt, claimable: photographerProfiles.claimable,
    }).from(photographerProfiles).innerJoin(users, eq(users.id, photographerProfiles.userId)).where(eq(photographerProfiles.userId, targetId)).limit(1);
    if (!row) return null;
    return {
      type: "photographer", id: row.userId, key: row.userId, displayName: row.professionalName, link: `/photographers/${row.userId}`,
      ownerUserId: row.userId, ownerUserIds: [row.userId], ownerIsPlaceholder: await placeholderUser(db, { id: row.userId, email: row.ownerEmail }),
      archived: row.archivedAt !== null, claimable: row.claimable, inviteOnly: false,
    };
  }
  if (targetType === "brand") {
    const [row] = await db.select({
      userId: brandClientProfiles.userId, companyName: brandClientProfiles.companyName, ownerEmail: users.email,
      archivedAt: brandClientProfiles.archivedAt, claimable: brandClientProfiles.claimable,
    }).from(brandClientProfiles).innerJoin(users, eq(users.id, brandClientProfiles.userId)).where(eq(brandClientProfiles.userId, targetId)).limit(1);
    if (!row) return null;
    return {
      type: "brand", id: row.userId, key: row.userId, displayName: row.companyName, link: `/brands/${row.userId}`,
      ownerUserId: row.userId, ownerUserIds: [row.userId], ownerIsPlaceholder: await placeholderUser(db, { id: row.userId, email: row.ownerEmail }),
      archived: row.archivedAt !== null, claimable: row.claimable, inviteOnly: false,
    };
  }
  if (targetType === "agency") {
    const match = UUID_PATTERN.test(targetId) ? eq(agencyProfiles.id, targetId) : eq(agencyProfiles.slug, targetId);
    const [row] = await db.select({
      id: agencyProfiles.id, slug: agencyProfiles.slug, name: agencyProfiles.name, kind: agencyProfiles.kind,
      archivedAt: agencyProfiles.archivedAt, claimable: agencyProfiles.claimable,
    }).from(agencyProfiles).where(match).limit(1);
    if (!row) return null;
    const [ownerIds, inviteOnly] = await Promise.all([
      activeAgencyOwners(db, row.id),
      isAgencyInviteOnly(db, row.id),
    ]);
    return {
      type: "agency", id: row.id, key: row.id, displayName: row.name, link: `/agencies/${row.slug}`,
      ownerUserId: ownerIds.ownerUserIds[0] ?? null, ownerUserIds: ownerIds.ownerUserIds, ownerIsPlaceholder: ownerIds.ownerIsPlaceholder,
      archived: row.archivedAt !== null, claimable: row.claimable, inviteOnly, slug: row.slug, agencyKind: row.kind,
    };
  }
  return null;
}

const submitSchema = z.object({
  targetType: f.choice(PROFILE_CLAIM_TARGET_TYPES),
  targetId: f.text(200),
  statement: f.text(1500, 20),
  files: f.requiredFiles,
});

export function isDuplicateClaimError(error: unknown): boolean {
  const cause = (error as { cause?: { constraint_name?: string; message?: string } }).cause;
  const detail = `${cause?.constraint_name ?? ""} ${cause?.message ?? ""}`;
  return detail.includes("profile_claims_pending_claimant_target_idx") || detail.includes("profile_claims_pending_target_idx");
}

export interface ProfileClaimEntry {
  claimantId: string;
  targetType: ProfileClaimTargetType;
  targetId: string;
  statement: string;
  position?: string | null;
  fileIds: string[];
}

export async function insertProfileClaim(tx: Db, input: ProfileClaimEntry): Promise<{ id: string }> {
  const [existing] = await tx.select({ id: profileClaims.id }).from(profileClaims).where(and(
    eq(profileClaims.claimantId, input.claimantId), eq(profileClaims.targetType, input.targetType),
    eq(profileClaims.targetId, input.targetId), eq(profileClaims.status, "pending"),
  )).limit(1);
  if (existing) throw new DomainError("already_exists");
  const [taken] = await tx.select({ id: profileClaims.id }).from(profileClaims).where(and(
    eq(profileClaims.targetType, input.targetType), eq(profileClaims.targetId, input.targetId), eq(profileClaims.status, "pending"),
  )).limit(1);
  if (taken) throw new DomainError("already_exists");
  const [claim] = await tx.insert(profileClaims).values({
    claimantId: input.claimantId, targetType: input.targetType, targetId: input.targetId,
    statement: input.statement, position: input.position ?? null,
  }).returning();
  const fileIds = [...new Set(input.fileIds)];
  if (fileIds.length > 0) await tx.insert(profileClaimDocuments).values(fileIds.map((fileId) => ({ claimId: claim!.id, fileId })));
  return { id: claim!.id };
}

export async function createProfileClaim(db: Database, actor: Actor, input: z.output<typeof submitSchema>) {
  if (actor.suspended) throw new DomainError("suspended");
  if (!actor.emailVerified) throw new DomainError("email_unverified");
  const statement = input.statement.trim();
  if (statement.length < 20) throw invalidField("statement", "too_short");
  if (statement.length > 1500) throw invalidField("statement", "too_long");
  if (input.files.length === 0) throw invalidField("files", "files_required");
  const target = await resolveClaimTarget(db, input.targetType, input.targetId);
  if (!target) throw new DomainError("not_found");
  if (target.ownerUserIds.includes(actor.userId)) throw new DomainError("own_profile");
  if (target.type === "agency" && await isOwnApplicationAgency(db, target.id, actor.userId)) throw new DomainError("own_profile");
  if (!isClaimableTarget(target)) throw new DomainError("wrong_state");
  const documents = await ownFiles(db, actor.userId, input.files, "claim");
  const fileIds = documents.map((file) => file.id);
  try {
    return await db.transaction(async (tx) => {
      const { id } = await insertProfileClaim(tx, {
        claimantId: actor.userId, targetType: target.type, targetId: target.id, statement, fileIds,
      });
      await audit(tx, {
        actorId: actor.userId, action: "profile_claim.submit", entityType: "profile_claim", entityId: id,
        details: { targetType: target.type, targetId: target.id },
      });
      return { id };
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    if (isDuplicateClaimError(error)) throw new DomainError("already_exists");
    throw error;
  }
}

type ProfileClaimRow = typeof profileClaims.$inferSelect;
type ClaimSubject = Pick<ProfileClaimRow, "claimantId" | "targetType" | "targetId"> & { id: string | null; position?: string | null };
type RelationshipRow = typeof professionalRelationships.$inferSelect;
type ModelRow = typeof modelProfiles.$inferSelect;
type PhotographerRow = typeof photographerProfiles.$inferSelect;
type BrandRow = typeof brandClientProfiles.$inferSelect;

const nonEmpty = (value: string | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  return value.trim().length > 0 ? value : null;
};

async function lockClaimant(tx: Db, claimantId: string) {
  const [user] = await tx.select().from(users).where(eq(users.id, claimantId)).for("update").limit(1);
  if (!user) throw new DomainError("not_found");
  if (user.suspendedAt) throw new DomainError("suspended");
  if (!user.emailVerified) throw new DomainError("email_unverified");
  return user;
}

async function lockPlaceholderOwner(tx: Db, ownerId: string) {
  const [owner] = await tx.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, ownerId)).for("update").limit(1);
  if (!owner) throw new DomainError("not_found");
  return owner;
}

async function grantClaimRole(tx: Db, userId: string, role: MemberRole, grantedBy: string, now: Date) {
  const active = await tx.select({ role: userRoles.role }).from(userRoles)
    .where(and(eq(userRoles.userId, userId), isNull(userRoles.revokedAt))).for("update");
  if (active.some((row) => row.role !== role)) throw new DomainError("role_exists");
  await tx.insert(userRoles).values({ userId, role, grantedBy }).onConflictDoUpdate({
    target: [userRoles.userId, userRoles.role],
    set: { grantedBy, grantedAt: now, revokedAt: null },
  });
}

async function isClaimantMinor(db: Db, userId: string): Promise<boolean> {
  const [model] = await db.select({ dateOfBirth: modelPrivate.dateOfBirth }).from(modelProfiles)
    .leftJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id)).where(eq(modelProfiles.userId, userId)).limit(1);
  const rows = await db.select({ dateOfBirth: applications.dateOfBirth }).from(applications)
    .where(and(eq(applications.userId, userId), inArray(applications.role, ["freelance_model", "represented_model"])));
  const births = [model?.dateOfBirth, ...rows.map((row) => row.dateOfBirth)].filter((value): value is string => Boolean(value));
  return births.some((value) => ageOn(value, today()) < ADULT_AGE);
}

const relationshipActive = (row: RelationshipRow) => row.archivedAt === null && row.status !== "rejected";

async function representedAgencyId(tx: Db, userIds: string[]): Promise<string | null> {
  for (const userId of userIds) {
    const [row] = await tx.select({ targetAgencyId: professionalRelationships.targetAgencyId }).from(professionalRelationships).where(and(
      eq(professionalRelationships.userId, userId),
      eq(professionalRelationships.role, "represented_model"),
      isNotNull(professionalRelationships.targetAgencyId),
      eq(professionalRelationships.status, "verified"),
      isNull(professionalRelationships.archivedAt),
    )).orderBy(asc(professionalRelationships.createdAt)).limit(1);
    if (row?.targetAgencyId) return row.targetAgencyId;
  }
  return null;
}

async function modelRepresentation(
  tx: Db, claimantId: string, target: ModelRow, survivor: ModelRow | null,
): Promise<{ motherAgencyId: string | null; represented: boolean }> {
  const motherAgencyId = target.motherAgencyId ?? survivor?.motherAgencyId ?? null;
  if (motherAgencyId) return { motherAgencyId, represented: true };
  const linkedAgencyId = await representedAgencyId(tx, [...new Set([target.userId, claimantId])]);
  if (linkedAgencyId) return { motherAgencyId: linkedAgencyId, represented: true };
  const [role] = await tx.select({ role: userRoles.role }).from(userRoles).where(and(
    eq(userRoles.userId, claimantId), eq(userRoles.role, "represented_model"), isNull(userRoles.revokedAt),
  )).limit(1);
  return { motherAgencyId: null, represented: Boolean(role) };
}

async function relationshipDuplicate(tx: Db, claimantId: string, source: RelationshipRow): Promise<boolean> {
  const [duplicate] = await tx.select({ id: professionalRelationships.id }).from(professionalRelationships).where(and(
    eq(professionalRelationships.userId, claimantId),
    eq(professionalRelationships.role, source.role),
    source.agencyId === null ? isNull(professionalRelationships.agencyId) : eq(professionalRelationships.agencyId, source.agencyId),
    source.targetAgencyId === null ? isNull(professionalRelationships.targetAgencyId) : eq(professionalRelationships.targetAgencyId, source.targetAgencyId),
    source.targetModelId === null ? isNull(professionalRelationships.targetModelId) : eq(professionalRelationships.targetModelId, source.targetModelId),
    source.targetPhotographerId === null ? isNull(professionalRelationships.targetPhotographerId) : eq(professionalRelationships.targetPhotographerId, source.targetPhotographerId),
    source.targetBrandId === null ? isNull(professionalRelationships.targetBrandId) : eq(professionalRelationships.targetBrandId, source.targetBrandId),
    isNull(professionalRelationships.archivedAt),
    sql`${professionalRelationships.status} <> 'rejected'`,
  )).limit(1);
  return Boolean(duplicate);
}

async function movePlaceholderHistory(tx: Db, placeholderId: string, claimantId: string): Promise<number> {
  if (placeholderId === claimantId) return 0;
  const relationships = await tx.select().from(professionalRelationships)
    .where(eq(professionalRelationships.userId, placeholderId)).for("update");
  let archivedDuplicates = 0;
  for (const relationship of relationships) {
    if (relationshipActive(relationship) && await relationshipDuplicate(tx, claimantId, relationship)) {
      await tx.update(professionalRelationships).set({ userId: claimantId, archivedAt: new Date() })
        .where(eq(professionalRelationships.id, relationship.id));
      archivedDuplicates += 1;
    } else {
      await tx.update(professionalRelationships).set({ userId: claimantId }).where(eq(professionalRelationships.id, relationship.id));
    }
  }
  await tx.update(agencyReviews).set({ reviewerId: claimantId }).where(eq(agencyReviews.reviewerId, placeholderId));
  await tx.update(modelReviews).set({ reviewerId: claimantId }).where(eq(modelReviews.reviewerId, placeholderId));
  await tx.update(photographerReviews).set({ reviewerId: claimantId }).where(eq(photographerReviews.reviewerId, placeholderId));
  await tx.update(brandReviews).set({ reviewerId: claimantId }).where(eq(brandReviews.reviewerId, placeholderId));
  await tx.update(files).set({ ownerId: claimantId }).where(eq(files.ownerId, placeholderId));
  await tx.update(reviewResponses).set({ authorId: claimantId }).where(eq(reviewResponses.authorId, placeholderId));
  await tx.update(reviewDisputes).set({ openedBy: claimantId }).where(eq(reviewDisputes.openedBy, placeholderId));
  const placeholderAppeals = await tx.select().from(reviewAppeals).where(eq(reviewAppeals.openedBy, placeholderId)).for("update");
  for (const appeal of placeholderAppeals) {
    const [existing] = await tx.select({ id: reviewAppeals.id }).from(reviewAppeals)
      .where(and(eq(reviewAppeals.disputeId, appeal.disputeId), eq(reviewAppeals.openedBy, claimantId))).limit(1);
    if (existing) {
      await tx.update(reviewEvidence).set({ appealId: existing.id }).where(eq(reviewEvidence.appealId, appeal.id));
      await tx.delete(reviewAppeals).where(eq(reviewAppeals.id, appeal.id));
    } else {
      await tx.update(reviewAppeals).set({ openedBy: claimantId }).where(eq(reviewAppeals.id, appeal.id));
    }
  }
  return archivedDuplicates;
}

async function hasBlockingPlaceholderReferences(db: Db, userId: string): Promise<boolean> {
  const rows = await db.execute<{ kind: string }>(sql`
    select 'model_profiles' as kind where exists (select 1 from model_profiles where user_id = ${userId})
    union all select 'photographer_profiles' where exists (select 1 from photographer_profiles where user_id = ${userId})
    union all select 'brand_client_profiles' where exists (select 1 from brand_client_profiles where user_id = ${userId})
    union all select 'agency_representatives' where exists (select 1 from agency_representatives where user_id = ${userId} and revoked_at is null)
    union all select 'staff_roles' where exists (select 1 from staff_roles where user_id = ${userId})
    union all select 'applications' where exists (select 1 from applications where user_id = ${userId} or assigned_to = ${userId} or decided_by = ${userId})
    union all select 'guardian_relationships' where exists (select 1 from guardian_relationships where minor_user_id = ${userId} or guardian_user_id = ${userId} or verified_by = ${userId})
    union all select 'consent_records' where exists (select 1 from consent_records where user_id = ${userId})
    union all select 'data_requests' where exists (select 1 from data_requests where user_id = ${userId} or handled_by = ${userId})
    union all select 'agency_claims' where exists (select 1 from agency_claims where user_id = ${userId} or decided_by = ${userId})
    union all select 'files' where exists (select 1 from files where owner_id = ${userId})
    union all select 'verification_records' where exists (select 1 from verification_records where user_id = ${userId} or reviewed_by = ${userId})
    union all select 'stripe_customers' where exists (select 1 from stripe_customers where user_id = ${userId})
    union all select 'memberships' where exists (select 1 from memberships where user_id = ${userId})
    union all select 'withdrawal_requests' where exists (select 1 from withdrawal_requests where user_id = ${userId} or handled_by = ${userId})
    union all select 'support_cases' where exists (select 1 from support_cases where user_id = ${userId} or assigned_to = ${userId})
    union all select 'abuse_reports' where exists (select 1 from abuse_reports where reporter_id = ${userId} or handled_by = ${userId})
    union all select 'professional_relationships' where exists (select 1 from professional_relationships where user_id = ${userId} or decided_by = ${userId})
    union all select 'agency_reviews' where exists (select 1 from agency_reviews where reviewer_id = ${userId})
    union all select 'model_reviews' where exists (select 1 from model_reviews where reviewer_id = ${userId})
    union all select 'photographer_reviews' where exists (select 1 from photographer_reviews where reviewer_id = ${userId})
    union all select 'brand_reviews' where exists (select 1 from brand_reviews where reviewer_id = ${userId})
    union all select 'review_responses' where exists (select 1 from review_responses where author_id = ${userId} or decided_by = ${userId})
    union all select 'review_disputes' where exists (select 1 from review_disputes where opened_by = ${userId} or assigned_to = ${userId} or decided_by = ${userId})
    union all select 'review_appeals' where exists (select 1 from review_appeals where opened_by = ${userId} or decided_by = ${userId})
    union all select 'booking_records' where exists (select 1 from booking_records where user_id = ${userId})
    union all select 'financial_reports' where exists (select 1 from financial_reports where user_id = ${userId} or decided_by = ${userId})
    union all select 'campaign_records' where exists (select 1 from campaign_records where decided_by = ${userId})
    union all select 'profile_claims' where exists (select 1 from profile_claims where claimant_id = ${userId} or decided_by = ${userId})
  `);
  return rows.length > 0;
}

async function retirePlaceholder(db: Db, placeholderId: string, claimantId: string): Promise<boolean> {
  if (placeholderId === claimantId) return false;
  const [owner] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, placeholderId)).for("update").limit(1);
  if (!owner || !(await placeholderUser(db, owner))) return false;
  await db.delete(agencyRepresentatives).where(and(eq(agencyRepresentatives.userId, placeholderId), isNotNull(agencyRepresentatives.revokedAt)));
  const removableMemberships = await db.select({ id: memberships.id }).from(memberships)
    .leftJoin(subscriptionRecords, eq(subscriptionRecords.membershipId, memberships.id))
    .where(and(eq(memberships.userId, placeholderId), isNull(subscriptionRecords.membershipId)));
  if (removableMemberships.length > 0) await db.delete(memberships).where(inArray(memberships.id, removableMemberships.map((row) => row.id)));
  if (await hasBlockingPlaceholderReferences(db, placeholderId)) return false;
  await db.delete(userRoles).where(eq(userRoles.userId, placeholderId));
  await db.delete(sessions).where(eq(sessions.userId, placeholderId));
  await db.delete(users).where(eq(users.id, placeholderId));
  return true;
}

type ApprovalOutcome = "merged" | "transferred" | "claimed";
type AuditEntity = "model" | "photographer" | "brand" | "agency";
interface TargetApproval {
  role: MemberRole;
  outcome: ApprovalOutcome;
  survivorId: string;
  duplicateRelationshipsArchived: number;
  placeholderDeleted: boolean;
  auditEntity: AuditEntity;
  supersededAgencyUserIds: string[];
}

async function mergeOrTransferModel(tx: Db, claimantId: string, target: ModelRow, survivor: ModelRow | null, now: Date) {
  const representation = await modelRepresentation(tx, claimantId, target, survivor);
  const role: MemberRole = representation.represented ? "represented_model" : "freelance_model";
  let outcome: ApprovalOutcome;
  let survivorId: string;
  if (survivor) {
    const [targetPrivate] = await tx.select().from(modelPrivate).where(eq(modelPrivate.modelProfileId, target.id)).limit(1);
    const [survivorPrivate] = await tx.select().from(modelPrivate).where(eq(modelPrivate.modelProfileId, survivor.id)).limit(1);
    const effectiveDob = survivorPrivate?.dateOfBirth ?? targetPrivate?.dateOfBirth ?? null;
    const minor = effectiveDob !== null && ageOn(effectiveDob, today()) < ADULT_AGE;
    const targetSlug = target.slug;
    await tx.update(modelProfiles).set({ slug: `${targetSlug}-retired-${randomUUID().slice(0, 8)}` }).where(eq(modelProfiles.id, target.id));
    await tx.update(modelProfiles).set({
      slug: targetSlug,
      professionalName: nonEmpty(survivor.professionalName) ?? target.professionalName,
      country: nonEmpty(survivor.country) ?? target.country,
      city: nonEmpty(survivor.city) ?? target.city,
      showCity: minor ? false : survivor.showCity,
      bio: nonEmpty(survivor.bio) ?? target.bio,
      experience: nonEmpty(survivor.experience) ?? target.experience,
      portfolioUrl: nonEmpty(survivor.portfolioUrl) ?? target.portfolioUrl,
      instagramUrl: nonEmpty(survivor.instagramUrl) ?? target.instagramUrl,
      motherAgencyId: representation.motherAgencyId,
      profileImageFileId: survivor.profileImageFileId ?? target.profileImageFileId,
      visibility: minor ? "private" : "members",
      claimable: false,
      updatedAt: now,
    }).where(eq(modelProfiles.id, survivor.id));
    if (!survivorPrivate && targetPrivate) {
      await tx.insert(modelPrivate).values({ modelProfileId: survivor.id, dateOfBirth: targetPrivate.dateOfBirth, legalName: targetPrivate.legalName });
    }
    await tx.update(modelReviews).set({ modelId: survivor.id }).where(eq(modelReviews.modelId, target.id));
    await tx.update(professionalRelationships).set({ targetModelId: survivor.id }).where(eq(professionalRelationships.targetModelId, target.id));
    await tx.update(campaignRecords).set({ modelId: survivor.id }).where(eq(campaignRecords.modelId, target.id));
    await tx.delete(modelProfiles).where(eq(modelProfiles.id, target.id));
    outcome = "merged";
    survivorId = survivor.id;
  } else {
    const [targetPrivate] = await tx.select().from(modelPrivate).where(eq(modelPrivate.modelProfileId, target.id)).limit(1);
    const effectiveDob = targetPrivate?.dateOfBirth ?? null;
    const minor = effectiveDob !== null && ageOn(effectiveDob, today()) < ADULT_AGE;
    await tx.update(modelProfiles).set({
      userId: claimantId, motherAgencyId: representation.motherAgencyId,
      showCity: minor ? false : target.showCity, visibility: minor ? "private" : "members", claimable: false, updatedAt: now,
    }).where(eq(modelProfiles.id, target.id));
    outcome = "transferred";
    survivorId = target.id;
  }
  const duplicateRelationshipsArchived = await movePlaceholderHistory(tx, target.userId, claimantId);
  const placeholderDeleted = await retirePlaceholder(tx, target.userId, claimantId);
  return { role, outcome, survivorId, duplicateRelationshipsArchived, placeholderDeleted };
}

async function mergeOrTransferPhotographer(tx: Db, claimantId: string, target: PhotographerRow, survivor: PhotographerRow | null) {
  const minor = await isClaimantMinor(tx, claimantId);
  const visibility = minor ? "private" : "members";
  let outcome: ApprovalOutcome;
  if (survivor) {
    await tx.update(photographerProfiles).set({
      professionalName: nonEmpty(survivor.professionalName) ?? target.professionalName,
      country: nonEmpty(survivor.country) ?? target.country,
      city: nonEmpty(survivor.city) ?? target.city,
      portfolioUrl: nonEmpty(survivor.portfolioUrl) ?? target.portfolioUrl,
      profileImageFileId: survivor.profileImageFileId ?? target.profileImageFileId,
      visibility,
      claimable: false,
    }).where(eq(photographerProfiles.userId, claimantId));
    outcome = "merged";
  } else {
    await tx.insert(photographerProfiles).values({ ...target, userId: claimantId, visibility, claimable: false });
    outcome = "transferred";
  }
  await tx.update(photographerReviews).set({ photographerId: claimantId }).where(eq(photographerReviews.photographerId, target.userId));
  await tx.update(professionalRelationships).set({ targetPhotographerId: claimantId }).where(eq(professionalRelationships.targetPhotographerId, target.userId));
  await tx.delete(photographerProfiles).where(eq(photographerProfiles.userId, target.userId));
  const duplicateRelationshipsArchived = await movePlaceholderHistory(tx, target.userId, claimantId);
  const placeholderDeleted = await retirePlaceholder(tx, target.userId, claimantId);
  return { outcome, survivorId: claimantId, duplicateRelationshipsArchived, placeholderDeleted };
}

async function mergeOrTransferBrand(tx: Db, claimantId: string, target: BrandRow, survivor: BrandRow | null) {
  const minor = await isClaimantMinor(tx, claimantId);
  const visibility = minor ? "private" : "members";
  let outcome: ApprovalOutcome;
  if (survivor) {
    await tx.update(brandClientProfiles).set({
      companyName: nonEmpty(survivor.companyName) ?? target.companyName,
      country: nonEmpty(survivor.country) ?? target.country,
      website: nonEmpty(survivor.website) ?? target.website,
      representativeName: nonEmpty(survivor.representativeName) ?? target.representativeName,
      position: nonEmpty(survivor.position) ?? target.position,
      profileImageFileId: survivor.profileImageFileId ?? target.profileImageFileId,
      visibility,
      claimable: false,
    }).where(eq(brandClientProfiles.userId, claimantId));
    outcome = "merged";
  } else {
    await tx.insert(brandClientProfiles).values({ ...target, userId: claimantId, visibility, claimable: false });
    outcome = "transferred";
  }
  await tx.update(brandReviews).set({ brandId: claimantId }).where(eq(brandReviews.brandId, target.userId));
  await tx.update(professionalRelationships).set({ targetBrandId: claimantId }).where(eq(professionalRelationships.targetBrandId, target.userId));
  await tx.delete(brandClientProfiles).where(eq(brandClientProfiles.userId, target.userId));
  const duplicateRelationshipsArchived = await movePlaceholderHistory(tx, target.userId, claimantId);
  const placeholderDeleted = await retirePlaceholder(tx, target.userId, claimantId);
  return { outcome, survivorId: claimantId, duplicateRelationshipsArchived, placeholderDeleted };
}

async function approveModelClaim(tx: Db, claim: ClaimSubject, staffId: string, now: Date): Promise<TargetApproval> {
  if (!UUID_PATTERN.test(claim.targetId)) throw new DomainError("not_found");
  const [target] = await tx.select().from(modelProfiles).where(eq(modelProfiles.id, claim.targetId)).for("update").limit(1);
  if (!target) throw new DomainError("not_found");
  const owner = await lockPlaceholderOwner(tx, target.userId);
  if (target.userId === claim.claimantId) throw new DomainError("wrong_state");
  if (target.archivedAt || !target.claimable || !(await placeholderUser(tx, owner))) throw new DomainError("wrong_state");
  await lockClaimant(tx, claim.claimantId);
  const [survivor] = await tx.select().from(modelProfiles).where(eq(modelProfiles.userId, claim.claimantId)).for("update").limit(1);
  if (survivor?.archivedAt) throw new DomainError("wrong_state");
  const result = await mergeOrTransferModel(tx, claim.claimantId, target, survivor ?? null, now);
  await grantClaimRole(tx, claim.claimantId, result.role, staffId, now);
  return { ...result, auditEntity: "model", supersededAgencyUserIds: [] };
}

async function approvePhotographerClaim(tx: Db, claim: ClaimSubject, staffId: string, now: Date): Promise<TargetApproval> {
  const [target] = await tx.select().from(photographerProfiles).where(eq(photographerProfiles.userId, claim.targetId)).for("update").limit(1);
  if (!target) throw new DomainError("not_found");
  const owner = await lockPlaceholderOwner(tx, target.userId);
  if (target.userId === claim.claimantId) throw new DomainError("wrong_state");
  if (target.archivedAt || !target.claimable || !(await placeholderUser(tx, owner))) throw new DomainError("wrong_state");
  await lockClaimant(tx, claim.claimantId);
  const [survivor] = await tx.select().from(photographerProfiles).where(eq(photographerProfiles.userId, claim.claimantId)).for("update").limit(1);
  if (survivor?.archivedAt) throw new DomainError("wrong_state");
  const result = await mergeOrTransferPhotographer(tx, claim.claimantId, target, survivor ?? null);
  await grantClaimRole(tx, claim.claimantId, "photographer", staffId, now);
  return { ...result, role: "photographer", auditEntity: "photographer", supersededAgencyUserIds: [] };
}

async function approveBrandClaim(tx: Db, claim: ClaimSubject, staffId: string, now: Date): Promise<TargetApproval> {
  const [target] = await tx.select().from(brandClientProfiles).where(eq(brandClientProfiles.userId, claim.targetId)).for("update").limit(1);
  if (!target) throw new DomainError("not_found");
  const owner = await lockPlaceholderOwner(tx, target.userId);
  if (target.userId === claim.claimantId) throw new DomainError("wrong_state");
  if (target.archivedAt || !target.claimable || !(await placeholderUser(tx, owner))) throw new DomainError("wrong_state");
  await lockClaimant(tx, claim.claimantId);
  const [survivor] = await tx.select().from(brandClientProfiles).where(eq(brandClientProfiles.userId, claim.claimantId)).for("update").limit(1);
  if (survivor?.archivedAt) throw new DomainError("wrong_state");
  const result = await mergeOrTransferBrand(tx, claim.claimantId, target, survivor ?? null);
  await grantClaimRole(tx, claim.claimantId, "brand_client", staffId, now);
  return { ...result, role: "brand_client", auditEntity: "brand", supersededAgencyUserIds: [] };
}

async function approveAgencyClaim(tx: Db, claim: ClaimSubject, staffId: string, now: Date): Promise<TargetApproval> {
  if (!UUID_PATTERN.test(claim.targetId)) throw new DomainError("not_found");
  const [agency] = await tx.select().from(agencyProfiles).where(eq(agencyProfiles.id, claim.targetId)).for("update").limit(1);
  if (!agency) throw new DomainError("not_found");
  const representativeRows = await tx.select({ userId: agencyRepresentatives.userId }).from(agencyRepresentatives)
    .where(and(eq(agencyRepresentatives.agencyId, agency.id), isNull(agencyRepresentatives.revokedAt))).for("update");
  const representativeIds = representativeRows.map((row) => row.userId);
  const representativeUsers = representativeIds.length > 0
    ? await tx.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, representativeIds)).for("update")
    : [];
  const placeholderChecks = await Promise.all(representativeUsers.map((row) => placeholderUser(tx, row)));
  if (agency.archivedAt || !agency.claimable || placeholderChecks.some((ok) => !ok)) throw new DomainError("wrong_state");
  if (representativeUsers.some((row) => row.id === claim.claimantId)) throw new DomainError("wrong_state");
  await lockClaimant(tx, claim.claimantId);
  if (agency.kind !== "mother") throw new DomainError("wrong_state");
  const role: MemberRole = "mother_agency";
  const placeholderIds = representativeUsers.map((row) => row.id);
  if (placeholderIds.length > 0) {
    await tx.update(agencyRepresentatives).set({ revokedAt: now })
      .where(and(eq(agencyRepresentatives.agencyId, agency.id), inArray(agencyRepresentatives.userId, placeholderIds)));
  }
  const position = nonEmpty(claim.position);
  await tx.insert(agencyRepresentatives).values({ agencyId: agency.id, userId: claim.claimantId, position, verifiedAt: now }).onConflictDoUpdate({
    target: [agencyRepresentatives.agencyId, agencyRepresentatives.userId],
    set: { revokedAt: null, verifiedAt: now, ...(position ? { position } : {}) },
  });
  await tx.update(agencyProfiles).set({ claimedAt: now, businessVerifiedAt: now, claimable: false, updatedAt: now }).where(eq(agencyProfiles.id, agency.id));
  const pendingAgencyClaims = await tx.select({ id: agencyClaims.id, userId: agencyClaims.userId }).from(agencyClaims)
    .where(and(eq(agencyClaims.agencyId, agency.id), eq(agencyClaims.status, "pending"))).for("update");
  const supersededAgencyUserIds: string[] = [];
  for (const pendingClaim of pendingAgencyClaims) {
    await tx.update(agencyClaims).set({ status: "rejected", reason: SUPERSEDED_BY_PROFILE_REASON, decidedBy: staffId, decidedAt: now })
      .where(eq(agencyClaims.id, pendingClaim.id));
    await audit(tx, {
      actorId: staffId, asStaff: true, action: "claim.reject", entityType: "claim", entityId: pendingClaim.id,
      reason: SUPERSEDED_BY_PROFILE_REASON, details: { supersededByProfileClaim: claim.id ?? claim.targetId },
    });
    supersededAgencyUserIds.push(pendingClaim.userId);
  }
  let duplicateRelationshipsArchived = 0;
  let placeholderDeleted = false;
  for (const placeholderId of placeholderIds) {
    duplicateRelationshipsArchived += await movePlaceholderHistory(tx, placeholderId, claim.claimantId);
    if (await retirePlaceholder(tx, placeholderId, claim.claimantId)) placeholderDeleted = true;
  }
  await grantClaimRole(tx, claim.claimantId, role, staffId, now);
  return { role, outcome: "claimed", survivorId: agency.id, duplicateRelationshipsArchived, placeholderDeleted, auditEntity: "agency", supersededAgencyUserIds };
}

async function approveClaimTarget(tx: Db, claim: ClaimSubject, staffId: string, now: Date): Promise<TargetApproval> {
  if (claim.targetType === "model") return approveModelClaim(tx, claim, staffId, now);
  if (claim.targetType === "photographer") return approvePhotographerClaim(tx, claim, staffId, now);
  if (claim.targetType === "brand") return approveBrandClaim(tx, claim, staffId, now);
  return approveAgencyClaim(tx, claim, staffId, now);
}

export interface DecideProfileClaimInput {
  approve: boolean;
  reason?: string | null;
}

export interface ProfileClaimDecision {
  claimId: string | null;
  approved: boolean;
  claimantId: string;
  targetType: ProfileClaimTargetType;
  targetId: string;
  reason: string | null;
  role: MemberRole | null;
  outcome: ApprovalOutcome | null;
  survivorId: string | null;
  duplicateRelationshipsArchived: number;
  placeholderDeleted: boolean;
}

export async function decideProfileClaim(db: Database, staff: Actor, claimId: string, input: DecideProfileClaimInput): Promise<ProfileClaimDecision> {
  const reason = input.reason?.trim() || null;
  if (!input.approve && !reason) throw invalidField("reason", "required");
  if (!UUID_PATTERN.test(claimId)) throw new DomainError("not_found");
  const result = await db.transaction(async (tx) => {
    const [claim] = await tx.select().from(profileClaims).where(eq(profileClaims.id, claimId)).for("update").limit(1);
    if (!claim) throw new DomainError("not_found");
    if (claim.claimantId === staff.userId) throw new DomainError("conflict_of_interest");
    if (claim.status !== "pending") throw new DomainError("wrong_state");
    const now = new Date();
    if (!input.approve) {
      await tx.update(profileClaims).set({ status: "rejected", reason, decidedBy: staff.userId, decidedAt: now }).where(eq(profileClaims.id, claim.id));
      await audit(tx, { actorId: staff.userId, asStaff: true, action: "profile_claim.reject", entityType: "profile_claim", entityId: claim.id, reason });
      const decision: ProfileClaimDecision = {
        claimId: claim.id, approved: false, claimantId: claim.claimantId, targetType: claim.targetType, targetId: claim.targetId,
        reason, role: null, outcome: null, survivorId: null, duplicateRelationshipsArchived: 0, placeholderDeleted: false,
      };
      return { decision, supersededAgencyUserIds: [] as string[] };
    }
    const approval = await approveClaimTarget(tx, claim, staff.userId, now);
    await tx.update(profileClaims).set({ status: "verified", reason, decidedBy: staff.userId, decidedAt: now }).where(eq(profileClaims.id, claim.id));
    const position = nonEmpty(claim.position);
    await audit(tx, {
      actorId: staff.userId, asStaff: true, action: "profile_claim.approve", entityType: "profile_claim", entityId: claim.id, reason,
      details: {
        targetType: claim.targetType, targetId: claim.targetId, outcome: approval.outcome, survivorId: approval.survivorId, role: approval.role,
        duplicateRelationshipsArchived: approval.duplicateRelationshipsArchived, placeholderDeleted: approval.placeholderDeleted,
        ...(position ? { position } : {}),
      },
    });
    await audit(tx, {
      actorId: staff.userId, asStaff: true, action: `${approval.auditEntity}.claim`, entityType: approval.auditEntity, entityId: approval.survivorId, reason,
      details: { claimId: claim.id, targetId: claim.targetId, outcome: approval.outcome, role: approval.role },
    });
    const decision: ProfileClaimDecision = {
      claimId: claim.id, approved: true, claimantId: claim.claimantId, targetType: claim.targetType, targetId: claim.targetId,
      reason, role: approval.role, outcome: approval.outcome, survivorId: approval.survivorId,
      duplicateRelationshipsArchived: approval.duplicateRelationshipsArchived, placeholderDeleted: approval.placeholderDeleted,
    };
    return { decision, supersededAgencyUserIds: approval.supersededAgencyUserIds };
  });
  await notify(db, { userId: result.decision.claimantId, type: result.decision.approved ? "profile_claim_approved" : "profile_claim_rejected", href: "/app/claims" });
  for (const userId of result.supersededAgencyUserIds) await notify(db, { userId, type: "claim_decided", href: "/app/organisation" });
  return result.decision;
}

export interface ApproveClaimedProfileInput {
  claimantId: string;
  targetType: ProfileClaimTargetType;
  targetId: string;
  claimId?: string | null;
  reason?: string | null;
}

export async function approveClaimedProfile(db: Database, staff: Actor, input: ApproveClaimedProfileInput): Promise<ProfileClaimDecision> {
  if (input.claimId) {
    if (!UUID_PATTERN.test(input.claimId)) throw new DomainError("not_found");
    const [claim] = await db.select({ claimantId: profileClaims.claimantId, targetType: profileClaims.targetType, targetId: profileClaims.targetId })
      .from(profileClaims).where(eq(profileClaims.id, input.claimId)).limit(1);
    if (!claim) throw new DomainError("not_found");
    if (claim.claimantId !== input.claimantId || claim.targetType !== input.targetType || claim.targetId !== input.targetId) {
      throw new DomainError("wrong_state");
    }
    return decideProfileClaim(db, staff, input.claimId, { approve: true, reason: input.reason ?? null });
  }
  if (input.claimantId === staff.userId) throw new DomainError("conflict_of_interest");
  const reason = input.reason?.trim() || null;
  const result = await db.transaction(async (tx) => {
    const now = new Date();
    const approval = await approveClaimTarget(tx, {
      id: null, claimantId: input.claimantId, targetType: input.targetType, targetId: input.targetId,
    }, staff.userId, now);
    await audit(tx, {
      actorId: staff.userId, asStaff: true, action: `${approval.auditEntity}.claim`, entityType: approval.auditEntity, entityId: approval.survivorId, reason,
      details: { claimId: null, targetId: input.targetId, outcome: approval.outcome, role: approval.role },
    });
    return approval;
  });
  await notify(db, { userId: input.claimantId, type: "profile_claim_approved", href: "/app/claims" });
  for (const userId of result.supersededAgencyUserIds) await notify(db, { userId, type: "claim_decided", href: "/app/organisation" });
  return {
    claimId: null, approved: true, claimantId: input.claimantId, targetType: input.targetType, targetId: input.targetId,
    reason, role: result.role, outcome: result.outcome, survivorId: result.survivorId,
    duplicateRelationshipsArchived: result.duplicateRelationshipsArchived, placeholderDeleted: result.placeholderDeleted,
  };
}

export async function rejectPendingProfileClaimsForAgency(
  tx: Db, agencyId: string, actorId: string, supersededByAgencyClaim: string, reason = SUPERSEDED_BY_AGENCY_REASON,
): Promise<Array<{ id: string; claimantId: string }>> {
  const pending = await tx.select({ id: profileClaims.id, claimantId: profileClaims.claimantId }).from(profileClaims)
    .where(and(eq(profileClaims.targetType, "agency"), eq(profileClaims.targetId, agencyId), eq(profileClaims.status, "pending")))
    .for("update");
  const now = new Date();
  for (const row of pending) {
    await tx.update(profileClaims).set({ status: "rejected", reason, decidedBy: actorId, decidedAt: now }).where(eq(profileClaims.id, row.id));
    await audit(tx, {
      actorId, asStaff: true, action: "profile_claim.reject", entityType: "profile_claim", entityId: row.id, reason,
      details: { supersededByAgencyClaim },
    });
  }
  return pending;
}

export interface ProfileClaimEvidence {
  id: string;
  name: string;
  size: number;
}

async function evidenceForClaims(db: Db, claimIds: string[]): Promise<Map<string, ProfileClaimEvidence[]>> {
  const result = new Map<string, ProfileClaimEvidence[]>();
  if (claimIds.length === 0) return result;
  const rows = await db.select({ claimId: profileClaimDocuments.claimId, id: files.id, name: files.originalName, size: files.size })
    .from(profileClaimDocuments)
    .innerJoin(files, eq(files.id, profileClaimDocuments.fileId))
    .where(and(inArray(profileClaimDocuments.claimId, claimIds), isNull(files.deletedAt)));
  for (const row of rows) {
    const list = result.get(row.claimId) ?? [];
    list.push({ id: row.id, name: row.name, size: row.size });
    result.set(row.claimId, list);
  }
  return result;
}

export interface AdminProfileClaimsFilter {
  status?: "all" | DecisionStatus;
  targetType?: ProfileClaimTargetType;
  page?: number;
}

export interface AdminProfileClaimRow {
  id: string;
  targetType: ProfileClaimTargetType;
  targetId: string;
  target: ClaimTarget | null;
  claimantId: string;
  claimantName: string;
  claimantEmail: string;
  statement: string;
  position: string | null;
  status: DecisionStatus;
  reason: string | null;
  decidedBy: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  evidence: ProfileClaimEvidence[];
}

function adminRow(
  row: { claim: ProfileClaimRow; claimantName: string; claimantEmail: string },
  target: ClaimTarget | null,
  evidence: ProfileClaimEvidence[],
): AdminProfileClaimRow {
  return {
    id: row.claim.id, targetType: row.claim.targetType, targetId: row.claim.targetId, target,
    claimantId: row.claim.claimantId, claimantName: row.claimantName, claimantEmail: row.claimantEmail,
    statement: row.claim.statement, position: row.claim.position, status: row.claim.status, reason: row.claim.reason,
    decidedBy: row.claim.decidedBy, decidedAt: row.claim.decidedAt, createdAt: row.claim.createdAt, evidence,
  };
}

export async function adminProfileClaims(
  db: Db, filter: AdminProfileClaimsFilter | "all" | DecisionStatus = {},
): Promise<{ rows: AdminProfileClaimRow[]; total: number }> {
  const options: AdminProfileClaimsFilter = typeof filter === "string" ? { status: filter } : filter;
  const status = options.status ?? "pending";
  const page = typeof options.page === "number" ? options.page : 1;
  const where = and(
    status === "all" ? undefined : eq(profileClaims.status, status),
    options.targetType ? eq(profileClaims.targetType, options.targetType) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select({ claim: profileClaims, claimantName: users.name, claimantEmail: users.email }).from(profileClaims)
      .innerJoin(users, eq(users.id, profileClaims.claimantId)).where(where)
      .orderBy(asc(profileClaims.createdAt), asc(profileClaims.id))
      .limit(PROFILE_CLAIMS_PER_PAGE).offset((page - 1) * PROFILE_CLAIMS_PER_PAGE),
    db.select({ n: count() }).from(profileClaims).where(where),
  ]);
  const evidence = await evidenceForClaims(db, rows.map((row) => row.claim.id));
  const items = await Promise.all(rows.map(async (row) => adminRow(
    row,
    await resolveTargetForClaim(db, row.claim),
    evidence.get(row.claim.id) ?? [],
  )));
  return { rows: items, total: total?.n ?? 0 };
}

export async function profileClaimForStaff(db: Db, id: string): Promise<AdminProfileClaimRow | null> {
  if (!UUID_PATTERN.test(id)) return null;
  const [row] = await db.select({ claim: profileClaims, claimantName: users.name, claimantEmail: users.email }).from(profileClaims)
    .innerJoin(users, eq(users.id, profileClaims.claimantId)).where(eq(profileClaims.id, id)).limit(1);
  if (!row) return null;
  const evidence = await evidenceForClaims(db, [row.claim.id]);
  return adminRow(row, await resolveTargetForClaim(db, row.claim), evidence.get(row.claim.id) ?? []);
}

async function claimantVerifiedTarget(db: Db, claimantId: string, targetType: ProfileClaimTargetType): Promise<ClaimTarget | null> {
  if (targetType === "model") {
    const [profile] = await db.select({ id: modelProfiles.id }).from(modelProfiles).where(eq(modelProfiles.userId, claimantId)).limit(1);
    return profile ? resolveClaimTarget(db, "model", profile.id) : null;
  }
  if (targetType === "photographer") return resolveClaimTarget(db, "photographer", claimantId);
  if (targetType === "brand") return resolveClaimTarget(db, "brand", claimantId);
  return null;
}

async function resolveTargetForClaim(
  db: Db, claim: Pick<ProfileClaimRow, "claimantId" | "targetType" | "targetId" | "status">,
): Promise<ClaimTarget | null> {
  const target = await resolveClaimTarget(db, claim.targetType, claim.targetId);
  if (target || claim.status !== "verified") return target;
  return claimantVerifiedTarget(db, claim.claimantId, claim.targetType);
}

export interface MyProfileClaim {
  id: string;
  targetType: ProfileClaimTargetType;
  targetId: string;
  target: ClaimTarget | null;
  targetName: string | null;
  targetLink: string | null;
  statement: string;
  position: string | null;
  status: DecisionStatus;
  reason: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  editHref: string | null;
}

export async function myProfileClaims(db: Db, userId: string): Promise<MyProfileClaim[]> {
  const rows = await db.select().from(profileClaims).where(eq(profileClaims.claimantId, userId))
    .orderBy(desc(profileClaims.createdAt), desc(profileClaims.id));
  return Promise.all(rows.map(async (claim) => {
    const target = await resolveTargetForClaim(db, claim);
    return {
      id: claim.id, targetType: claim.targetType, targetId: claim.targetId, target,
      targetName: target?.displayName ?? null, targetLink: target?.link ?? null,
      statement: claim.statement, position: claim.position, status: claim.status, reason: claim.reason,
      decidedAt: claim.decidedAt, createdAt: claim.createdAt,
      editHref: claim.status === "verified" ? (claim.targetType === "agency" ? "/app/organisation" : "/app/profile") : null,
    };
  }));
}

const decideSchema = z.object({ approve: z.boolean(), reason: f.optionalText(2000) });

export const profileClaimOperations = [
  op({
    method: "POST", path: "/claims", tag: "Profiles", summary: "Claim a public profile you own", auth: "user",
    output: dto.createdDto, input: submitSchema,
    handler: ({ db, actor, input }) => createProfileClaim(db, actor, input),
  }),
  op({
    method: "POST", path: "/admin/profile-claims/:id/decide", tag: "Administration", summary: "Approve or reject a profile claim",
    auth: { staff: "claims" }, output: dto.emptyDto, input: decideSchema,
    handler: async ({ db, actor, params, input }) => { await decideProfileClaim(db, actor, params.id!, input); },
  }),
];
