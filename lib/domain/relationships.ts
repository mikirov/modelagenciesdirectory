import "server-only";
import { and, asc, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import { agencyProfiles, agencyReviews, files, modelProfiles, modelReviews, professionalRelationships, reviewEvidence, users } from "@/lib/db/schema";
import { authorize, checkDirection, type Actor, type ReviewTarget } from "@/lib/permissions/check";
import { audit } from "./audit";
import { RELATIONSHIP_KINDS } from "./constants";
import { today } from "./dates";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { askGuardian, isGuardianOf, needsGuardian } from "./guardians";
import { notify } from "./notify";
import type { Settings } from "./settings";

export async function reviewTarget(db: Db, type: "agency" | "model", id: string): Promise<(ReviewTarget & { name: string }) | null> {
  if (type === "agency") {
    const [row] = await db.select().from(agencyProfiles).where(and(eq(agencyProfiles.id, id), eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt))).limit(1);
    return row ? { type, id, kind: row.kind, name: row.name } : null;
  }
  const [row] = await db.select().from(modelProfiles).where(and(eq(modelProfiles.id, id), eq(modelProfiles.visibility, "members"), isNull(modelProfiles.archivedAt))).limit(1);
  return row ? { type, id, userId: row.userId, name: row.professionalName } : null;
}

const input = z.object({
  agencyId: z.uuid(f.code("not_found")).optional(), modelId: z.uuid(f.code("not_found")).optional(),
  kind: f.choice(RELATIONSHIP_KINDS), startedOn: f.pastDate, endedOn: f.optionalDate, description: f.text(1500, 20), files: f.requiredFiles,
});

async function createRelationship(db: Database, actor: Actor, settings: Settings, values: z.output<typeof input>) {
  if (Boolean(values.agencyId) === Boolean(values.modelId)) throw new DomainError("invalid");
  const type = values.agencyId ? "agency" : "model";
  const role = authorize(actor, type === "agency" ? "review_agency" : "review_model", settings);
  const target = await reviewTarget(db, type, (values.agencyId ?? values.modelId)!);
  if (!target) throw new DomainError("not_found");
  checkDirection(actor, role, target);
  if (values.endedOn && values.endedOn < values.startedOn) throw invalidField("endedOn", "date_order");
  if (values.endedOn && values.endedOn > today()) throw invalidField("endedOn", "date_in_future");
  const evidence = await ownFiles(db, actor.userId, values.files, "relationship");
  const waits = await needsGuardian(db, actor, "reviews");

  const id = await db.transaction(async (tx) => {
    const targetColumn = type === "agency" ? professionalRelationships.targetAgencyId : professionalRelationships.targetModelId;
    const [open] = await tx.select({ id: professionalRelationships.id }).from(professionalRelationships)
      .where(and(eq(professionalRelationships.userId, actor.userId), eq(targetColumn, target.id), inArray(professionalRelationships.status, ["awaiting_guardian", "pending", "info_requested"]), isNull(professionalRelationships.archivedAt))).limit(1);
    if (open) throw new DomainError("already_exists");
    const [row] = await tx.insert(professionalRelationships).values({
      userId: actor.userId, role, agencyId: role === "mother_agency" || role === "local_agency" ? (actor.agencyIds[0] ?? null) : null,
      targetAgencyId: values.agencyId ?? null, targetModelId: values.modelId ?? null, kind: values.kind, startedOn: values.startedOn, endedOn: values.endedOn, description: values.description,
      status: waits ? "awaiting_guardian" : "pending",
    }).returning();
    await tx.insert(reviewEvidence).values(evidence.map((file) => ({ fileId: file.id, relationshipId: row!.id })));
    if (waits) await askGuardian(tx, actor, "relationship", row!.id);
    await audit(tx, { actorId: actor.userId, action: "relationship.submit", entityType: "relationship", entityId: row!.id, details: { type, kind: values.kind } });
    return row!.id;
  });
  if (waits) await notify(db, { userId: actor.userId, type: "guardian_approval_needed", href: "/app/relationships" });
  return { id };
}

const columns = { relationship: professionalRelationships, agencyName: agencyProfiles.name, modelName: modelProfiles.professionalName };

export async function myRelationships(db: Db, userId: string) {
  const rows = await db.select({
    ...columns,
    agencyArchivedAt: agencyProfiles.archivedAt,
    modelArchivedAt: modelProfiles.archivedAt,
  }).from(professionalRelationships)
    .leftJoin(agencyProfiles, eq(agencyProfiles.id, professionalRelationships.targetAgencyId)).leftJoin(modelProfiles, eq(modelProfiles.id, professionalRelationships.targetModelId))
    .where(and(eq(professionalRelationships.userId, userId), isNull(professionalRelationships.archivedAt))).orderBy(desc(professionalRelationships.createdAt)).limit(200);
  const ids = rows.map((row) => row.relationship.id);
  if (ids.length === 0) return [];
  const live = (status: string) => status !== "withdrawn" && status !== "rejected";
  const reviewed = [
    ...(await db.select({ id: agencyReviews.relationshipId, status: agencyReviews.status }).from(agencyReviews).where(inArray(agencyReviews.relationshipId, ids))),
    ...(await db.select({ id: modelReviews.relationshipId, status: modelReviews.status }).from(modelReviews).where(inArray(modelReviews.relationshipId, ids))),
  ].filter((row) => live(row.status)).map((row) => row.id);
  return rows.map((row) => ({
    ...row.relationship,
    targetName: row.agencyName ?? row.modelName ?? "",
    targetArchived: row.relationship.targetAgencyId !== null ? row.agencyArchivedAt !== null : row.modelArchivedAt !== null,
    hasReview: reviewed.includes(row.relationship.id),
  }));
}

export async function relationshipEvidence(db: Db, relationshipIds: string[]) {
  if (relationshipIds.length === 0) return [];
  return db.select({ relationshipId: reviewEvidence.relationshipId, id: files.id, name: files.originalName }).from(reviewEvidence).innerJoin(files, eq(files.id, reviewEvidence.fileId))
    .where(and(inArray(reviewEvidence.relationshipId, relationshipIds), isNull(files.deletedAt)));
}

export const RELATIONSHIPS_PER_PAGE = 20;
/** Relationships that still wait for a guardian are not shown to staff. */
export const RELATIONSHIP_QUEUE = ["pending", "info_requested", "verified", "rejected"] as const;
export async function relationshipQueue(db: Db, status: (typeof RELATIONSHIP_QUEUE)[number] | undefined, page: number) {
  const where = and(
    isNull(professionalRelationships.archivedAt),
    status ? eq(professionalRelationships.status, status) : inArray(professionalRelationships.status, [...RELATIONSHIP_QUEUE]),
  );
  const [rows, [total]] = await Promise.all([
    db.select({ ...columns, submitter: users.name }).from(professionalRelationships).innerJoin(users, eq(users.id, professionalRelationships.userId))
      .leftJoin(agencyProfiles, eq(agencyProfiles.id, professionalRelationships.targetAgencyId)).leftJoin(modelProfiles, eq(modelProfiles.id, professionalRelationships.targetModelId))
      .where(where).orderBy(asc(professionalRelationships.createdAt)).limit(RELATIONSHIPS_PER_PAGE).offset((page - 1) * RELATIONSHIPS_PER_PAGE),
    db.select({ n: count() }).from(professionalRelationships).where(where),
  ]);
  return { rows, total: total?.n ?? 0, evidence: await relationshipEvidence(db, rows.map((row) => row.relationship.id)) };
}

/** One relationship with its evidence, for staff who decide on the review it supports. */
export async function relationshipForStaff(db: Db, id: string) {
  const [row] = await db.select({ ...columns, submitter: users.name }).from(professionalRelationships).innerJoin(users, eq(users.id, professionalRelationships.userId))
    .leftJoin(agencyProfiles, eq(agencyProfiles.id, professionalRelationships.targetAgencyId)).leftJoin(modelProfiles, eq(modelProfiles.id, professionalRelationships.targetModelId))
    .where(eq(professionalRelationships.id, id)).limit(1);
  return row ? { ...row, evidence: await relationshipEvidence(db, [id]) } : null;
}

/** Staff who are part of the relationship cannot decide on it. */
export async function isInvolvedInRelationship(db: Db, actor: Actor, row: typeof professionalRelationships.$inferSelect): Promise<boolean> {
  if (row.userId === actor.userId || (row.agencyId && actor.agencyIds.includes(row.agencyId)) || (row.targetAgencyId && actor.agencyIds.includes(row.targetAgencyId))) return true;
  if (row.targetModelId !== null && row.targetModelId === actor.modelProfileId) return true;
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
        const [current] = await tx.select().from(professionalRelationships).where(and(eq(professionalRelationships.id, params.id!), eq(professionalRelationships.userId, actor.userId))).for("update").limit(1);
        if (!current) throw new DomainError("not_found");
        if (current.status !== "info_requested") throw new DomainError("wrong_state");
        await tx.update(professionalRelationships).set({ status: "pending", description: values.note ? `${current.description}\n\n${values.note}` : current.description }).where(eq(professionalRelationships.id, current.id));
        await tx.insert(reviewEvidence).values(evidence.map((file) => ({ fileId: file.id, relationshipId: current.id })));
        await audit(tx, { actorId: actor.userId, action: "relationship.evidence", entityType: "relationship", entityId: current.id });
      });
    },
  }),
  op({
    method: "POST", path: "/admin/relationships/:id/decide", tag: "Administration", summary: "Verify, reject or ask for more evidence", auth: { staff: "relationships" }, output: dto.emptyDto,
    input: z.object({ status: z.enum(["verified", "rejected", "info_requested"]), reason: f.optionalText(2000) }),
    handler: async ({ db, actor, params, input: values }) => {
      if (values.status !== "verified" && !values.reason) throw invalidField("reason", "required");
      const row = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(professionalRelationships).where(eq(professionalRelationships.id, params.id!)).for("update").limit(1);
        if (!current) throw new DomainError("not_found");
        if (await isInvolvedInRelationship(tx, actor, current)) throw new DomainError("conflict_of_interest");
        if (current.status !== "pending") throw new DomainError("wrong_state");
        await tx.update(professionalRelationships).set({ status: values.status, reason: values.reason, decidedBy: actor.userId, decidedAt: new Date() }).where(eq(professionalRelationships.id, current.id));
        await audit(tx, { actorId: actor.userId, asStaff: true, action: `relationship.${values.status}`, entityType: "relationship", entityId: current.id, reason: values.reason });
        return current;
      });
      const type = ({ verified: "relationship_verified", rejected: "relationship_rejected", info_requested: "relationship_info_requested" } as const)[values.status];
      await notify(db, { userId: row.userId, type, href: "/app/relationships" });
    },
  }),
];
