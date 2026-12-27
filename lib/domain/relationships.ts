import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import { agencyProfiles, agencyReviews, brandClientProfiles, brandReviews, files, modelProfiles, modelReviews, photographerProfiles, photographerReviews, professionalRelationships, reviewEvidence, userRoles, users } from "@/lib/db/schema";
import { authorize, checkDirection, REVIEW_CAPABILITY, type Actor, type ReviewTarget } from "@/lib/permissions/check";
import { hiddenFrom } from "./blocks";
import { audit } from "./audit";
import { MEMBER_ROLES, RELATIONSHIP_KINDS, type MemberRole, type ReviewTargetType } from "./constants";
import { isIsoDate, today } from "./dates";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { askGuardian, isGuardianOf, needsGuardian } from "./guardians";
import { notify } from "./notify";
import { contains } from "./people";
import type { Settings } from "./settings";

export async function reviewTarget(db: Db, type: ReviewTargetType, id: string): Promise<(ReviewTarget & { name: string }) | null> {
  if (type === "agency") {
    const [row] = await db.select().from(agencyProfiles).where(and(eq(agencyProfiles.id, id), eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt))).limit(1);
    return row ? { type, id, kind: row.kind, name: row.name } : null;
  }
  if (type === "model") {
    const [row] = await db.select().from(modelProfiles).where(and(eq(modelProfiles.id, id), eq(modelProfiles.visibility, "members"), isNull(modelProfiles.archivedAt))).limit(1);
    return row ? { type, id, userId: row.userId, name: row.professionalName } : null;
  }
  if (type === "photographer") {
    const [row] = await db.select().from(photographerProfiles).where(and(eq(photographerProfiles.userId, id), eq(photographerProfiles.visibility, "members"), isNull(photographerProfiles.archivedAt))).limit(1);
    return row ? { type, id, userId: row.userId, name: row.professionalName } : null;
  }
  const [row] = await db.select().from(brandClientProfiles).where(and(eq(brandClientProfiles.userId, id), eq(brandClientProfiles.visibility, "members"), isNull(brandClientProfiles.archivedAt))).limit(1);
  return row ? { type, id, userId: row.userId, name: row.companyName } : null;
}

const input = z.object({
  agencyId: z.uuid(f.code("not_found")).optional(), modelId: z.uuid(f.code("not_found")).optional(),
  photographerId: z.string().trim().min(1).max(200).optional(), brandId: z.string().trim().min(1).max(200).optional(),
  kind: f.choice(RELATIONSHIP_KINDS), startedOn: f.pastDate, endedOn: f.optionalDate, description: f.text(1500, 20), files: f.requiredFiles,
}).refine((value) => [value.agencyId, value.modelId, value.photographerId, value.brandId].filter(Boolean).length === 1, { path: ["agencyId"], message: f.code("bad_choice") });

type TargetType = ReviewTargetType;
const RELATIONSHIP_DIRECTIONS: Record<TargetType, readonly MemberRole[]> = {
  agency: MEMBER_ROLES, model: MEMBER_ROLES, photographer: MEMBER_ROLES, brand: MEMBER_ROLES,
};
const ADMIN_RELATIONSHIP_STATUSES = ["pending", "info_requested", "verified", "rejected"] as const;
const OPEN_RELATIONSHIP_STATUSES = ["awaiting_guardian", "pending", "info_requested"] as const;
const STATUS_NOTICES = {
  verified: "relationship_verified", rejected: "relationship_rejected", info_requested: "relationship_info_requested",
} as const;

const optionalEmailField = z.string().trim().toLowerCase().max(254, f.code("too_long")).optional()
  .refine((value) => !value || z.email().safeParse(value).success, f.code("bad_email"))
  .transform((value) => value || undefined);
const optionalIdField = z.string().trim().min(1, f.code("required")).max(200, f.code("too_long")).optional();
const optionalUuidField = z.string().trim().max(64, f.code("not_found")).nullable().optional()
  .refine((value) => value === undefined || value === null || value === "" || z.uuid().safeParse(value).success, f.code("not_found"))
  .transform((value) => (value === undefined ? undefined : value || null));
const optionalPatchDate = z.string().trim().nullable().optional()
  .refine((value) => value === undefined || value === null || value === "" || isIsoDate(value), f.code("bad_date"));
const patchStartedOn = optionalPatchDate.transform((value) => (value === undefined ? undefined : value || undefined));
const patchEndedOn = optionalPatchDate.transform((value) => (value === undefined ? undefined : value || null));
const optionalReason = z.string().trim().max(2000, f.code("too_long")).optional()
  .refine((value) => !value || value.length >= 10, f.code("too_short"))
  .transform((value) => value || null);
const optionalFiles = z.array(z.uuid(f.code("bad_file"))).max(10, f.code("bad_file")).default([]);
const subjectFields = {
  subjectEmail: optionalEmailField, email: optionalEmailField,
  subjectId: optionalIdField, userId: optionalIdField,
};

const adminRelationshipCreateSchema = z.object({
  ...subjectFields,
  role: f.choice(MEMBER_ROLES),
  agencyId: optionalUuidField,
  targetAgencyId: optionalUuidField,
  targetModelId: optionalUuidField,
  targetPhotographerId: optionalIdField,
  targetBrandId: optionalIdField,
  kind: f.choice(RELATIONSHIP_KINDS),
  startedOn: f.pastDate,
  endedOn: f.optionalDate,
  description: f.text(1500, 20),
  status: f.choice(ADMIN_RELATIONSHIP_STATUSES).default("pending"),
  reason: optionalReason,
  files: optionalFiles,
});
const adminRelationshipUpdateSchema = z.object({
  ...subjectFields,
  role: f.choice(MEMBER_ROLES).optional(),
  agencyId: optionalUuidField,
  targetAgencyId: optionalUuidField,
  targetModelId: optionalUuidField,
  targetPhotographerId: optionalIdField,
  targetBrandId: optionalIdField,
  kind: f.choice(RELATIONSHIP_KINDS).optional(),
  startedOn: patchStartedOn,
  endedOn: patchEndedOn,
  description: f.text(1500, 20).optional(),
  status: f.choice(ADMIN_RELATIONSHIP_STATUSES).optional(),
  reason: f.reason,
  files: optionalFiles,
});
const archiveRelationshipSchema = z.object({ reason: f.reason });
const relationshipId = (value: string) => {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new DomainError("not_found");
  return parsed.data;
};

interface SubjectInput {
  subjectEmail?: string; email?: string; subjectId?: string; userId?: string;
}

async function resolveSubject(db: Db, values: SubjectInput) {
  const subjectId = values.subjectId ?? values.userId;
  const subjectEmail = values.subjectEmail ?? values.email;
  if (!subjectId && !subjectEmail) throw invalidField("subjectEmail", "required");
  const field = subjectId ? (values.subjectId ? "subjectId" : "userId") : (values.subjectEmail ? "subjectEmail" : "email");
  const [user] = await db.select({ id: users.id, email: users.email, emailVerified: users.emailVerified }).from(users)
    .where(subjectId ? eq(users.id, subjectId) : eq(users.email, subjectEmail!)).limit(1);
  if (!user || !user.emailVerified) throw invalidField(field, "bad_choice");
  return { user, field };
}

async function assertSubjectRole(db: Db, userId: string, role: MemberRole, field: string): Promise<void> {
  const [grant] = await db.select({ role: userRoles.role }).from(userRoles)
    .where(and(eq(userRoles.userId, userId), eq(userRoles.role, role), isNull(userRoles.revokedAt))).limit(1);
  if (!grant) throw invalidField(field, "bad_choice");
}

async function resolveTarget(db: Db, targets: { targetAgencyId: string | null; targetModelId: string | null; targetPhotographerId: string | null; targetBrandId: string | null }, allowArchived: boolean): Promise<TargetType> {
  const entries = Object.entries(targets).filter(([, value]) => value !== null);
  if (entries.length !== 1) throw new DomainError("invalid");
  const [key, id] = entries[0]! as [keyof typeof targets, string];
  if (key === "targetAgencyId") {
    const [row] = await db.select({ id: agencyProfiles.id }).from(agencyProfiles)
      .where(and(eq(agencyProfiles.id, id), allowArchived ? undefined : isNull(agencyProfiles.archivedAt))).limit(1);
    if (!row) throw new DomainError("not_found");
    return "agency";
  }
  if (key === "targetModelId") {
    const [row] = await db.select({ id: modelProfiles.id }).from(modelProfiles)
      .where(and(eq(modelProfiles.id, id), allowArchived ? undefined : isNull(modelProfiles.archivedAt))).limit(1);
    if (!row) throw new DomainError("not_found");
    return "model";
  }
  if (key === "targetPhotographerId") {
    const [row] = await db.select({ id: photographerProfiles.userId }).from(photographerProfiles)
      .where(and(eq(photographerProfiles.userId, id), allowArchived ? undefined : isNull(photographerProfiles.archivedAt))).limit(1);
    if (!row) throw new DomainError("not_found");
    return "photographer";
  }
  const [row] = await db.select({ id: brandClientProfiles.userId }).from(brandClientProfiles)
    .where(and(eq(brandClientProfiles.userId, id), allowArchived ? undefined : isNull(brandClientProfiles.archivedAt))).limit(1);
  if (!row) throw new DomainError("not_found");
  return "brand";
}

function assertDirection(role: MemberRole, type: TargetType): void {
  if (!RELATIONSHIP_DIRECTIONS[type].includes(role)) throw new DomainError("relationship_direction");
}

async function assertAgencyExists(db: Db, id: string): Promise<void> {
  const [row] = await db.select({ id: agencyProfiles.id }).from(agencyProfiles).where(eq(agencyProfiles.id, id)).limit(1);
  if (!row) throw invalidField("agencyId", "bad_choice");
}

function validateDates(startedOn: string, endedOn: string | null | undefined): void {
  if (startedOn > today()) throw invalidField("startedOn", "date_in_future");
  if (endedOn && endedOn < startedOn) throw invalidField("endedOn", "date_order");
  if (endedOn && endedOn > today()) throw invalidField("endedOn", "date_in_future");
}

function validateStatusReason(status: string, reason: string | null | undefined): void {
  if ((status === "rejected" || status === "info_requested") && !reason) throw invalidField("reason", "required");
}

const targetWhere = (t: { targetAgencyId: string | null; targetModelId: string | null; targetPhotographerId: string | null; targetBrandId: string | null }) =>
  t.targetAgencyId ? eq(professionalRelationships.targetAgencyId, t.targetAgencyId)
    : t.targetModelId ? eq(professionalRelationships.targetModelId, t.targetModelId)
      : t.targetPhotographerId ? eq(professionalRelationships.targetPhotographerId, t.targetPhotographerId)
        : eq(professionalRelationships.targetBrandId, t.targetBrandId!);

async function duplicateExists(
  db: Db, userId: string, t: { targetAgencyId: string | null; targetModelId: string | null; targetPhotographerId: string | null; targetBrandId: string | null }, excludeId?: string,
): Promise<boolean> {
  const [row] = await db.select({ id: professionalRelationships.id }).from(professionalRelationships)
    .where(and(
      eq(professionalRelationships.userId, userId), targetWhere(t),
      inArray(professionalRelationships.status, [...OPEN_RELATIONSHIP_STATUSES]),
      isNull(professionalRelationships.archivedAt), excludeId ? ne(professionalRelationships.id, excludeId) : undefined,
    )).limit(1);
  return Boolean(row);
}

const lockUser = (tx: Db, userId: string) =>
  tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update").limit(1);

async function notifyRelationshipDecision(db: Db, userId: string, status: string): Promise<void> {
  const type = status === "verified" || status === "rejected" || status === "info_requested" ? STATUS_NOTICES[status] : null;
  if (type) await notify(db, { userId, type, href: "/app/relationships" });
}

/** Neither side of a block can add work with the other. */
async function refuseIfBlocked(db: Db, actor: Actor, type: TargetType, id: string): Promise<void> {
  const hidden = await hiddenFrom(db, actor);
  const [owner] = type === "model" ? await db.select({ userId: modelProfiles.userId }).from(modelProfiles).where(eq(modelProfiles.id, id)).limit(1) : [{ userId: id }];
  if (type === "agency" ? hidden.agencyIds.includes(id) : hidden.userIds.includes(owner?.userId ?? "")) throw new DomainError("not_found");
}

async function createRelationship(db: Database, actor: Actor, settings: Settings, values: z.output<typeof input>) {
  const targetType: TargetType = values.agencyId ? "agency" : values.modelId ? "model" : values.photographerId ? "photographer" : "brand";
  const role = authorize(actor, REVIEW_CAPABILITY[targetType], settings);
  const targetId = (values.agencyId ?? values.modelId ?? values.photographerId ?? values.brandId)!;
  const target = await reviewTarget(db, targetType, targetId);
  if (!target) throw new DomainError("not_found");
  await refuseIfBlocked(db, actor, targetType, targetId);
  checkDirection(actor, role, target);
  validateDates(values.startedOn, values.endedOn);
  const evidence = await ownFiles(db, actor.userId, values.files, "relationship");
  const waits = await needsGuardian(db, actor, "reviews");
  const targets = {
    targetAgencyId: values.agencyId ?? null, targetModelId: values.modelId ?? null,
    targetPhotographerId: values.photographerId ?? null, targetBrandId: values.brandId ?? null,
  };

  const id = await db.transaction(async (tx) => {
    await lockUser(tx, actor.userId);
    if (await duplicateExists(tx, actor.userId, targets)) throw new DomainError("already_exists");
    const [row] = await tx.insert(professionalRelationships).values({
      userId: actor.userId, role, agencyId: role === "mother_agency" ? (actor.agencyIds[0] ?? null) : null,
      ...targets, kind: values.kind, startedOn: values.startedOn, endedOn: values.endedOn, description: values.description,
      status: waits ? "awaiting_guardian" : "pending",
    }).returning();
    await tx.insert(reviewEvidence).values(evidence.map((file) => ({ fileId: file.id, relationshipId: row!.id })));
    if (waits) await askGuardian(tx, actor, "relationship", row!.id);
    await audit(tx, { actorId: actor.userId, action: "relationship.submit", entityType: "relationship", entityId: row!.id, details: { type: targetType, kind: values.kind } });
    return row!.id;
  });
  if (waits) await notify(db, { userId: actor.userId, type: "guardian_approval_needed", href: "/app/relationships" });
  return { id };
}

export async function createAdminRelationship(db: Database, actor: Actor, values: z.output<typeof adminRelationshipCreateSchema>) {
  validateStatusReason(values.status, values.reason);
  const { user, field } = await resolveSubject(db, values);
  await assertSubjectRole(db, user.id, values.role, field);
  const targets = {
    targetAgencyId: values.targetAgencyId ?? null, targetModelId: values.targetModelId ?? null,
    targetPhotographerId: values.targetPhotographerId ?? null, targetBrandId: values.targetBrandId ?? null,
  };
  const targetType = await resolveTarget(db, targets, false);
  assertDirection(values.role, targetType);
  const agencyId = values.agencyId ?? null;
  if (agencyId) {
    if (targets.targetAgencyId && agencyId === targets.targetAgencyId) throw invalidField("agencyId", "own_organisation");
    await assertAgencyExists(db, agencyId);
  }
  validateDates(values.startedOn, values.endedOn);
  const evidence = await ownFiles(db, actor.userId, values.files, "relationship");
  const row = await db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    if (await duplicateExists(tx, user.id, targets)) throw new DomainError("already_exists");
    if (await isInvolvedInRelationship(tx, actor, { userId: user.id, agencyId, ...targets })) throw new DomainError("conflict_of_interest");
    const decided = values.status !== "pending";
    const memberReason = values.status === "rejected" || values.status === "info_requested" ? values.reason : null;
    const [inserted] = await tx.insert(professionalRelationships).values({
      userId: user.id, role: values.role, agencyId, ...targets, kind: values.kind,
      startedOn: values.startedOn, endedOn: values.endedOn, description: values.description,
      status: values.status, reason: memberReason, decidedBy: decided ? actor.userId : null, decidedAt: decided ? new Date() : null,
    }).returning();
    if (evidence.length > 0) await tx.insert(reviewEvidence).values(evidence.map((file) => ({ fileId: file.id, relationshipId: inserted!.id })));
    await audit(tx, {
      actorId: actor.userId, asStaff: true, action: "relationship.create", entityType: "relationship", entityId: inserted!.id, reason: values.reason,
      details: { role: values.role, kind: values.kind, status: values.status, targetType },
    });
    return inserted!;
  });
  await notifyRelationshipDecision(db, user.id, values.status);
  return { id: row.id };
}

export async function updateAdminRelationship(db: Database, actor: Actor, id: string, values: z.output<typeof adminRelationshipUpdateSchema>) {
  const evidence = await ownFiles(db, actor.userId, values.files, "relationship");
  const result = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(professionalRelationships).where(eq(professionalRelationships.id, id)).for("update").limit(1);
    if (!current) throw new DomainError("not_found");
    if (current.archivedAt) throw new DomainError("wrong_state");
    if (current.status === "awaiting_guardian") throw new DomainError("wrong_state");

    const hasSubject = values.subjectId !== undefined || values.userId !== undefined || values.subjectEmail !== undefined || values.email !== undefined;
    let nextUserId = current.userId;
    let subjectField: string | null = null;
    if (hasSubject) {
      const resolved = await resolveSubject(tx, values);
      nextUserId = resolved.user.id;
      subjectField = resolved.field;
    }
    const nextRole = values.role ?? (current.role as MemberRole);
    if (hasSubject || values.role !== undefined) await assertSubjectRole(tx, nextUserId, nextRole, subjectField ?? "role");

    const targetProvided = values.targetAgencyId !== undefined || values.targetModelId !== undefined || values.targetPhotographerId !== undefined || values.targetBrandId !== undefined;
    const nextTargets = targetProvided ? {
      targetAgencyId: values.targetAgencyId ?? null, targetModelId: values.targetModelId ?? null,
      targetPhotographerId: values.targetPhotographerId ?? null, targetBrandId: values.targetBrandId ?? null,
    } : {
      targetAgencyId: current.targetAgencyId, targetModelId: current.targetModelId,
      targetPhotographerId: current.targetPhotographerId, targetBrandId: current.targetBrandId,
    };
    const targetChanged = nextTargets.targetAgencyId !== current.targetAgencyId || nextTargets.targetModelId !== current.targetModelId
      || nextTargets.targetPhotographerId !== current.targetPhotographerId || nextTargets.targetBrandId !== current.targetBrandId;
    const nextTargetAgencyId = nextTargets.targetAgencyId;
    const targetType = await resolveTarget(tx, nextTargets, !targetChanged);
    assertDirection(nextRole, targetType);

    const nextAgencyId = values.agencyId !== undefined ? values.agencyId : current.agencyId;
    if (values.agencyId !== undefined && nextAgencyId !== null) await assertAgencyExists(tx, nextAgencyId);
    if (nextAgencyId && nextTargetAgencyId && nextAgencyId === nextTargetAgencyId) throw invalidField("agencyId", "own_organisation");

    const nextStartedOn = values.startedOn ?? current.startedOn;
    const nextEndedOn = values.endedOn !== undefined ? values.endedOn : current.endedOn;
    validateDates(nextStartedOn, nextEndedOn);

    const nextKind = values.kind ?? current.kind;
    const nextDescription = values.description ?? current.description;
    const nextStatus = values.status ?? current.status;
    validateStatusReason(nextStatus, values.reason);
    const statusChanged = nextStatus !== current.status;
    const setsMemberReason = statusChanged && (nextStatus === "rejected" || nextStatus === "info_requested");
    const nextReason = setsMemberReason ? values.reason : current.reason;
    const nextDecidedBy = nextStatus === "pending" ? null : statusChanged ? actor.userId : current.decidedBy;
    const nextDecidedAt = nextStatus === "pending" ? null : statusChanged ? new Date() : current.decidedAt;

    if (await isInvolvedInRelationship(tx, actor, current)) throw new DomainError("conflict_of_interest");
    const nextFacts = { userId: nextUserId, agencyId: nextAgencyId, ...nextTargets };
    if (await isInvolvedInRelationship(tx, actor, nextFacts)) throw new DomainError("conflict_of_interest");

    await lockUser(tx, nextUserId);
    const duplicateRelevant = nextUserId !== current.userId || targetChanged || (statusChanged && (OPEN_RELATIONSHIP_STATUSES as readonly string[]).includes(nextStatus));
    if (duplicateRelevant && await duplicateExists(tx, nextUserId, nextTargets, current.id)) throw new DomainError("already_exists");

    const next = {
      userId: nextUserId, role: nextRole, agencyId: nextAgencyId, ...nextTargets,
      kind: nextKind, startedOn: nextStartedOn, endedOn: nextEndedOn, description: nextDescription,
      status: nextStatus, reason: nextReason, decidedBy: nextDecidedBy, decidedAt: nextDecidedAt,
    };
    const currentValues = current as unknown as Record<string, unknown>;
    const changed = Object.keys(next).filter((key) => next[key as keyof typeof next] !== currentValues[key]);
    await tx.update(professionalRelationships).set(next).where(eq(professionalRelationships.id, current.id));
    if (evidence.length > 0) await tx.insert(reviewEvidence).values(evidence.map((file) => ({ fileId: file.id, relationshipId: current.id })));
    await audit(tx, {
      actorId: actor.userId, asStaff: true, action: "relationship.update", entityType: "relationship", entityId: current.id, reason: values.reason,
      details: { changed, status: nextStatus, targetType },
    });
    return { userId: nextUserId, status: nextStatus, statusChanged };
  });
  if (result.statusChanged) await notifyRelationshipDecision(db, result.userId, result.status);
}

export async function archiveAdminRelationship(db: Database, actor: Actor, id: string, reason: string) {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(professionalRelationships).where(eq(professionalRelationships.id, id)).for("update").limit(1);
    if (!current) throw new DomainError("not_found");
    if (current.archivedAt) throw new DomainError("wrong_state");
    if (current.status === "awaiting_guardian") throw new DomainError("wrong_state");
    if (await isInvolvedInRelationship(tx, actor, current)) throw new DomainError("conflict_of_interest");
    await tx.update(professionalRelationships).set({ archivedAt: new Date() }).where(eq(professionalRelationships.id, id));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "relationship.archive", entityType: "relationship", entityId: id, reason });
  });
}

export async function unarchiveAdminRelationship(db: Database, actor: Actor, id: string, reason: string) {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(professionalRelationships).where(eq(professionalRelationships.id, id)).for("update").limit(1);
    if (!current) throw new DomainError("not_found");
    if (!current.archivedAt) throw new DomainError("wrong_state");
    if (await isInvolvedInRelationship(tx, actor, current)) throw new DomainError("conflict_of_interest");
    await lockUser(tx, current.userId);
    if ((OPEN_RELATIONSHIP_STATUSES as readonly string[]).includes(current.status)
      && await duplicateExists(tx, current.userId, { targetAgencyId: current.targetAgencyId, targetModelId: current.targetModelId, targetPhotographerId: current.targetPhotographerId, targetBrandId: current.targetBrandId }, current.id)) throw new DomainError("already_exists");
    await tx.update(professionalRelationships).set({ archivedAt: null }).where(eq(professionalRelationships.id, id));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "relationship.unarchive", entityType: "relationship", entityId: id, reason });
  });
}

const columns = {
  relationship: professionalRelationships, agencyName: agencyProfiles.name, modelName: modelProfiles.professionalName,
  photographerName: photographerProfiles.professionalName, brandName: brandClientProfiles.companyName,
};

export async function myRelationships(db: Db, userId: string) {
  const rows = await db.select({
    ...columns,
    agencyArchivedAt: agencyProfiles.archivedAt, agencyCity: agencyProfiles.city, agencyCountry: agencyProfiles.country, agencySlug: agencyProfiles.slug,
    modelArchivedAt: modelProfiles.archivedAt,
    photographerArchivedAt: photographerProfiles.archivedAt,
    brandArchivedAt: brandClientProfiles.archivedAt,
  }).from(professionalRelationships)
    .leftJoin(agencyProfiles, eq(agencyProfiles.id, professionalRelationships.targetAgencyId))
    .leftJoin(modelProfiles, eq(modelProfiles.id, professionalRelationships.targetModelId))
    .leftJoin(photographerProfiles, eq(photographerProfiles.userId, professionalRelationships.targetPhotographerId))
    .leftJoin(brandClientProfiles, eq(brandClientProfiles.userId, professionalRelationships.targetBrandId))
    .where(and(eq(professionalRelationships.userId, userId), isNull(professionalRelationships.archivedAt))).orderBy(desc(professionalRelationships.createdAt)).limit(200);
  const ids = rows.map((row) => row.relationship.id);
  if (ids.length === 0) return [];
  const live = (status: string) => status !== "withdrawn" && status !== "rejected";
  const reviewed = [
    ...(await db.select({ id: agencyReviews.relationshipId, status: agencyReviews.status }).from(agencyReviews).where(inArray(agencyReviews.relationshipId, ids))),
    ...(await db.select({ id: modelReviews.relationshipId, status: modelReviews.status }).from(modelReviews).where(inArray(modelReviews.relationshipId, ids))),
    ...(await db.select({ id: photographerReviews.relationshipId, status: photographerReviews.status }).from(photographerReviews).where(inArray(photographerReviews.relationshipId, ids))),
    ...(await db.select({ id: brandReviews.relationshipId, status: brandReviews.status }).from(brandReviews).where(inArray(brandReviews.relationshipId, ids))),
  ].filter((row) => live(row.status)).map((row) => row.id);
  const targetType = (row: typeof rows[number]): TargetType => row.relationship.targetAgencyId ? "agency" : row.relationship.targetModelId ? "model" : row.relationship.targetPhotographerId ? "photographer" : "brand";
  return rows.map((row) => {
    const type = targetType(row);
    return {
      ...row.relationship,
      targetType: type,
      targetCity: type === "agency" ? row.agencyCity : null,
      targetCountry: type === "agency" ? row.agencyCountry : null,
      targetSlug: type === "agency" ? row.agencySlug : null,
      targetName: (type === "agency" ? row.agencyName : type === "model" ? row.modelName : type === "photographer" ? row.photographerName : row.brandName) ?? "",
      targetArchived: type === "agency" ? row.agencyArchivedAt !== null : type === "model" ? row.modelArchivedAt !== null : type === "photographer" ? row.photographerArchivedAt !== null : row.brandArchivedAt !== null,
      hasReview: reviewed.includes(row.relationship.id),
    };
  });
}

export async function relationshipEvidence(db: Db, relationshipIds: string[]) {
  if (relationshipIds.length === 0) return [];
  return db.select({ relationshipId: reviewEvidence.relationshipId, id: files.id, name: files.originalName }).from(reviewEvidence).innerJoin(files, eq(files.id, reviewEvidence.fileId))
    .where(and(inArray(reviewEvidence.relationshipId, relationshipIds), isNull(files.deletedAt)));
}

export const RELATIONSHIPS_PER_PAGE = 20;
/** Relationships that still wait for a guardian are not shown to staff. */
export const RELATIONSHIP_QUEUE = ["pending", "info_requested", "verified", "rejected"] as const;
export const RELATIONSHIP_ARCHIVED_FILTERS = ["active", "archived", "all"] as const;
export type RelationshipQueueOptions = {
  status?: (typeof RELATIONSHIP_QUEUE)[number];
  kind?: (typeof RELATIONSHIP_KINDS)[number];
  search?: string;
  archived?: (typeof RELATIONSHIP_ARCHIVED_FILTERS)[number];
  page?: number;
};

function relationshipsQuery(db: Db) {
  return db.select({ ...columns, submitter: users.name, submitterEmail: users.email }).from(professionalRelationships)
    .innerJoin(users, eq(users.id, professionalRelationships.userId))
    .leftJoin(agencyProfiles, eq(agencyProfiles.id, professionalRelationships.targetAgencyId))
    .leftJoin(modelProfiles, eq(modelProfiles.id, professionalRelationships.targetModelId))
    .leftJoin(photographerProfiles, eq(photographerProfiles.userId, professionalRelationships.targetPhotographerId))
    .leftJoin(brandClientProfiles, eq(brandClientProfiles.userId, professionalRelationships.targetBrandId));
}

function relationshipCountQuery(db: Db) {
  return db.select({ n: count() }).from(professionalRelationships)
    .innerJoin(users, eq(users.id, professionalRelationships.userId))
    .leftJoin(agencyProfiles, eq(agencyProfiles.id, professionalRelationships.targetAgencyId))
    .leftJoin(modelProfiles, eq(modelProfiles.id, professionalRelationships.targetModelId))
    .leftJoin(photographerProfiles, eq(photographerProfiles.userId, professionalRelationships.targetPhotographerId))
    .leftJoin(brandClientProfiles, eq(brandClientProfiles.userId, professionalRelationships.targetBrandId));
}

export async function relationshipQueue(
  db: Db,
  statusOrOptions?: (typeof RELATIONSHIP_QUEUE)[number] | RelationshipQueueOptions,
  page = 1,
) {
  const options: RelationshipQueueOptions = typeof statusOrOptions === "object" && statusOrOptions !== null
    ? statusOrOptions : { status: statusOrOptions, page };
  const currentPage = options.page ?? page;
  const archived = options.archived ?? "active";
  const search = options.search?.trim();
  const pattern = search ? contains(search) : undefined;
  const where = and(
    archived === "active" ? isNull(professionalRelationships.archivedAt) : archived === "archived" ? isNotNull(professionalRelationships.archivedAt) : undefined,
    options.status ? eq(professionalRelationships.status, options.status) : inArray(professionalRelationships.status, [...RELATIONSHIP_QUEUE]),
    options.kind ? eq(professionalRelationships.kind, options.kind) : undefined,
    pattern ? or(
      ilike(users.name, pattern), ilike(users.email, pattern),
      ilike(agencyProfiles.name, pattern), ilike(modelProfiles.professionalName, pattern),
      ilike(photographerProfiles.professionalName, pattern), ilike(brandClientProfiles.companyName, pattern),
    ) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    relationshipsQuery(db).where(where).orderBy(asc(professionalRelationships.createdAt)).limit(RELATIONSHIPS_PER_PAGE).offset((currentPage - 1) * RELATIONSHIPS_PER_PAGE),
    relationshipCountQuery(db).where(where),
  ]);
  return { rows, total: total?.n ?? 0, evidence: await relationshipEvidence(db, rows.map((row) => row.relationship.id)) };
}

/** One relationship with its evidence, for staff who decide on the review it supports. */
export async function relationshipForStaff(db: Db, id: string) {
  const [row] = await db.select({ ...columns, submitter: users.name, submitterEmail: users.email }).from(professionalRelationships).innerJoin(users, eq(users.id, professionalRelationships.userId))
    .leftJoin(agencyProfiles, eq(agencyProfiles.id, professionalRelationships.targetAgencyId)).leftJoin(modelProfiles, eq(modelProfiles.id, professionalRelationships.targetModelId))
    .leftJoin(photographerProfiles, eq(photographerProfiles.userId, professionalRelationships.targetPhotographerId))
    .leftJoin(brandClientProfiles, eq(brandClientProfiles.userId, professionalRelationships.targetBrandId))
    .where(eq(professionalRelationships.id, id)).limit(1);
  return row ? { ...row, evidence: await relationshipEvidence(db, [id]) } : null;
}

type InvolvementFacts = Pick<typeof professionalRelationships.$inferSelect, "userId" | "agencyId" | "targetAgencyId" | "targetModelId" | "targetPhotographerId" | "targetBrandId">;

/** Staff who are part of the relationship cannot decide on it. */
export async function isInvolvedInRelationship(db: Db, actor: Actor, row: InvolvementFacts): Promise<boolean> {
  if (row.userId === actor.userId || (row.agencyId && actor.agencyIds.includes(row.agencyId)) || (row.targetAgencyId && actor.agencyIds.includes(row.targetAgencyId))) return true;
  if (row.targetModelId !== null && row.targetModelId === actor.modelProfileId) return true;
  if (row.targetPhotographerId !== null && row.targetPhotographerId === actor.userId) return true;
  if (row.targetBrandId !== null && row.targetBrandId === actor.userId) return true;
  if (await isGuardianOf(db, actor.userId, row.userId)) return true;
  if (!row.targetModelId) return false;
  const [model] = await db.select({ userId: modelProfiles.userId }).from(modelProfiles).where(eq(modelProfiles.id, row.targetModelId)).limit(1);
  return model !== undefined && isGuardianOf(db, actor.userId, model.userId);
}

export const relationshipOperations = [
  op({
    method: "POST", path: "/relationships", tag: "Reviews", summary: "Document a professional relationship, with evidence", auth: "user", output: dto.createdDto, input, limit: { max: 20, windowSeconds: 86_400 },
    handler: ({ db, actor, settings, input: values }) => createRelationship(db, actor, settings, values),
  }),
  op({
    method: "POST", path: "/relationships/:id/evidence", tag: "Reviews", summary: "Add evidence a reviewer asked for", auth: "user", output: dto.emptyDto, input: z.object({ note: f.optionalText(1500), files: f.requiredFiles }),
    handler: async ({ db, actor, params, input: values }) => {
      const evidence = await ownFiles(db, actor.userId, values.files, "relationship");
      await db.transaction(async (tx) => {
        const [current] = await tx.select().from(professionalRelationships)
          .where(and(eq(professionalRelationships.id, params.id!), eq(professionalRelationships.userId, actor.userId), isNull(professionalRelationships.archivedAt))).for("update").limit(1);
        if (!current) throw new DomainError("not_found");
        if (current.status !== "info_requested") throw new DomainError("wrong_state");
        await tx.update(professionalRelationships).set({ status: "pending", description: values.note ? `${current.description}\n\n${values.note}` : current.description }).where(eq(professionalRelationships.id, current.id));
        await tx.insert(reviewEvidence).values(evidence.map((file) => ({ fileId: file.id, relationshipId: current.id })));
        await audit(tx, { actorId: actor.userId, action: "relationship.evidence", entityType: "relationship", entityId: current.id });
      });
    },
  }),
  op({
    method: "POST", path: "/admin/relationships", tag: "Administration", summary: "Create a professional relationship for a member", auth: { staff: "relationships" },
    output: dto.createdDto, input: adminRelationshipCreateSchema,
    handler: ({ db, actor, input: values }) => createAdminRelationship(db, actor, values),
  }),
  op({
    method: "PATCH", path: "/admin/relationships/:id", tag: "Administration", summary: "Edit a professional relationship or its status", auth: { staff: "relationships" },
    output: dto.emptyDto, input: adminRelationshipUpdateSchema,
    handler: async ({ db, actor, params, input: values }) => { await updateAdminRelationship(db, actor, relationshipId(params.id!), values); },
  }),
  op({
    method: "POST", path: "/admin/relationships/:id/archive", tag: "Administration", summary: "Archive a professional relationship", auth: { staff: "relationships" },
    output: dto.emptyDto, input: archiveRelationshipSchema,
    handler: ({ db, actor, params, input: values }) => archiveAdminRelationship(db, actor, relationshipId(params.id!), values.reason),
  }),
  op({
    method: "POST", path: "/admin/relationships/:id/unarchive", tag: "Administration", summary: "Restore an archived professional relationship", auth: { staff: "relationships" },
    output: dto.emptyDto, input: archiveRelationshipSchema,
    handler: ({ db, actor, params, input: values }) => unarchiveAdminRelationship(db, actor, relationshipId(params.id!), values.reason),
  }),
  op({
    method: "POST", path: "/admin/relationships/:id/decide", tag: "Administration", summary: "Verify, reject or ask for more evidence", auth: { staff: "relationships" }, output: dto.emptyDto,
    input: z.object({ status: z.enum(["verified", "rejected", "info_requested"]), reason: f.optionalText(2000) }),
    handler: async ({ db, actor, params, input: values }) => {
      if (values.status !== "verified" && !values.reason) throw invalidField("reason", "required");
      const row = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(professionalRelationships).where(eq(professionalRelationships.id, params.id!)).for("update").limit(1);
        if (!current) throw new DomainError("not_found");
        if (current.archivedAt) throw new DomainError("wrong_state");
        if (await isInvolvedInRelationship(tx, actor, current)) throw new DomainError("conflict_of_interest");
        if (current.status !== "pending") throw new DomainError("wrong_state");
        await tx.update(professionalRelationships).set({ status: values.status, reason: values.reason, decidedBy: actor.userId, decidedAt: new Date() }).where(eq(professionalRelationships.id, current.id));
        await audit(tx, { actorId: actor.userId, asStaff: true, action: `relationship.${values.status}`, entityType: "relationship", entityId: current.id, reason: values.reason });
        return current;
      });
      await notifyRelationshipDecision(db, row.userId, values.status);
    },
  }),
];
