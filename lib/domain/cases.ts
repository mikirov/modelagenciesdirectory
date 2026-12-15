import "server-only";
import { and, asc, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as f from "@/lib/api/fields";
import type { Database, Db, Transaction } from "@/lib/db";
import { abuseReports, files, guardianRelationships, reviewAppeals, reviewDisputes, reviewEvidence, users } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { notify } from "./notify";
import { getReview, moveReview, notifyTarget, refuseIfInvolved, requireTargetVoice, REVIEW_TYPES, reviewLink, speaksForTarget, type ReviewRow, type ReviewType } from "./reviews";

export const DISPUTE_REASONS = ["no_relationship", "factually_wrong", "personal_information", "discrimination", "conflict_of_interest", "other"] as const;
export const POLICY_BASES = ["relationship", "accuracy", "conduct_only", "privacy", "harassment", "conflict", "no_breach"] as const;
export const OUTCOMES = ["upheld", "amended", "removed"] as const;
type Outcome = (typeof OUTCOMES)[number];
type Dispute = typeof reviewDisputes.$inferSelect;

export const reviewOf = (db: Db, dispute: Pick<Dispute, "agencyReviewId" | "modelReviewId">, lock = false) =>
  getReview(db, dispute.agencyReviewId ? "agency" : "model", (dispute.agencyReviewId ?? dispute.modelReviewId)!, lock);

/**
 * Which side this person speaks for. For members under 18 the guardian speaks;
 * the young member can follow the case but not act in it.
 */
export async function partyOf(db: Db, actor: Actor, review: ReviewRow): Promise<{ side: "reviewer" | "reviewed"; mayAct: boolean } | null> {
  if (review.reviewerId === actor.userId) return { side: "reviewer", mayAct: !actor.isMinor };
  const [guardian] = await db.select({ id: guardianRelationships.id }).from(guardianRelationships)
    .where(and(eq(guardianRelationships.guardianUserId, actor.userId), eq(guardianRelationships.minorUserId, review.reviewerId), eq(guardianRelationships.status, "verified"))).limit(1);
  if (guardian) return { side: "reviewer", mayAct: true };
  const voice = await speaksForTarget(db, actor, review);
  return voice === "no" ? null : { side: "reviewed", mayAct: voice === "yes" };
}

async function requireParty(db: Db, actor: Actor, review: ReviewRow): Promise<void> {
  const party = await partyOf(db, actor, review);
  if (!party) throw new DomainError("not_found");
  if (!party.mayAct) throw new DomainError("guardian_only");
}

async function openDispute(db: Database, actor: Actor, type: ReviewType, reviewId: string, input: { reason: string; statement: string; files: string[] }) {
  // Disputes are free and need no active membership.
  const evidence = await ownFiles(db, actor.userId, input.files, "dispute");
  const { id, review } = await db.transaction(async (tx) => {
    const current = await getReview(tx, type, reviewId, true);
    if (!current) throw new DomainError("not_found");
    await requireTargetVoice(tx, actor, current);
    if (!["right_of_reply", "published", "restricted"].includes(current.status)) throw new DomainError(current.status === "disputed" ? "already_exists" : "wrong_state");
    const [open] = await tx.select({ id: reviewDisputes.id }).from(reviewDisputes).where(and(eq(type === "agency" ? reviewDisputes.agencyReviewId : reviewDisputes.modelReviewId, reviewId), ne(reviewDisputes.status, "decided"))).limit(1);
    if (open) throw new DomainError("already_exists");
    const [dispute] = await tx.insert(reviewDisputes).values({ ...reviewLink(type, reviewId), openedBy: actor.userId, reason: input.reason, statement: input.statement }).returning();
    if (evidence.length) await tx.insert(reviewEvidence).values(evidence.map((file) => ({ fileId: file.id, disputeId: dispute!.id })));
    // A published review stays visible. Before publication, the dispute is simply decided first.
    if (current.status === "published") await moveReview(tx, current, "disputed", { actorId: actor.userId, action: "dispute" });
    await audit(tx, { actorId: actor.userId, action: "dispute.open", entityType: "dispute", entityId: dispute!.id, details: { reason: input.reason } });
    return { id: dispute!.id, review: current };
  });
  await notify(db, { userId: review.reviewerId, type: "dispute_opened", href: `/app/cases/${id}` });
  return { id };
}

async function applyOutcome(tx: Transaction, review: ReviewRow, outcome: Outcome, staff: Actor, message: string) {
  const to = outcome === "removed" ? "removed" : outcome === "amended" ? "restricted" : review.publishedAt ? "published" : "right_of_reply";
  if (review.status !== to) await moveReview(tx, review, to, { actorId: staff.userId, asStaff: true, action: `dispute_${outcome}`, message });
}

const lockDispute = async (tx: Transaction, id: string): Promise<Dispute> => {
  const [row] = await tx.select().from(reviewDisputes).where(eq(reviewDisputes.id, id)).for("update").limit(1);
  if (!row) throw new DomainError("not_found");
  return row;
};

async function tellBothSides(db: Db, dispute: Dispute, type: "dispute_decided" | "appeal_opened" | "appeal_decided") {
  const review = await reviewOf(db, dispute);
  if (!review) return;
  await notify(db, { userId: review.reviewerId, type, href: `/app/cases/${dispute.id}` });
  await notifyTarget(db, review, type, `/app/cases/${dispute.id}`);
}

const decision = { rationale: f.text(3000, 20), policyBasis: f.choice(POLICY_BASES) };

async function decideDispute(db: Database, staff: Actor, id: string, input: { outcome: Outcome; rationale: string; policyBasis: string }) {
  const dispute = await db.transaction(async (tx) => {
    const current = await lockDispute(tx, id);
    const review = (await reviewOf(tx, current, true))!;
    await refuseIfInvolved(tx, staff, review);
    if (current.status !== "in_review") throw new DomainError("wrong_state");
    await tx.update(reviewDisputes).set({ status: "decided", ...input, decidedBy: staff.userId, decidedAt: new Date() }).where(eq(reviewDisputes.id, id));
    await applyOutcome(tx, review, input.outcome, staff, input.rationale);
    await audit(tx, { actorId: staff.userId, asStaff: true, action: "dispute.decide", entityType: "dispute", entityId: id, reason: input.rationale, details: { outcome: input.outcome, policyBasis: input.policyBasis } });
    return current;
  });
  await tellBothSides(db, dispute, "dispute_decided");
}

async function openAppeal(db: Database, actor: Actor, disputeId: string, input: { grounds: string; files: string[] }) {
  const evidence = await ownFiles(db, actor.userId, input.files, "dispute");
  const dispute = await db.transaction(async (tx) => {
    const current = await lockDispute(tx, disputeId);
    const review = (await reviewOf(tx, current))!;
    await requireParty(tx, actor, review);
    if (current.status !== "decided") throw new DomainError("wrong_state");
    const [existing] = await tx.select({ id: reviewAppeals.id }).from(reviewAppeals).where(and(eq(reviewAppeals.disputeId, disputeId), or(eq(reviewAppeals.openedBy, actor.userId), ne(reviewAppeals.status, "decided")))).limit(1);
    if (existing) throw new DomainError("already_exists");
    const [appeal] = await tx.insert(reviewAppeals).values({ disputeId, openedBy: actor.userId, grounds: input.grounds }).returning();
    if (evidence.length) await tx.insert(reviewEvidence).values(evidence.map((file) => ({ fileId: file.id, appealId: appeal!.id })));
    await audit(tx, { actorId: actor.userId, action: "appeal.open", entityType: "appeal", entityId: appeal!.id });
    return current;
  });
  await tellBothSides(db, dispute, "appeal_opened");
}

async function decideAppeal(db: Database, staff: Actor, id: string, input: { outcome: "confirmed" | "overturned"; newOutcome: Outcome | null; rationale: string }) {
  const dispute = await db.transaction(async (tx) => {
    const [appeal] = await tx.select().from(reviewAppeals).where(eq(reviewAppeals.id, id)).for("update").limit(1);
    if (!appeal) throw new DomainError("not_found");
    const current = await lockDispute(tx, appeal.disputeId);
    if (current.decidedBy === staff.userId) throw new DomainError("same_reviewer");
    const review = (await reviewOf(tx, current, true))!;
    await refuseIfInvolved(tx, staff, review);
    if (appeal.status !== "in_review") throw new DomainError("wrong_state");
    if (input.outcome === "overturned" && (!input.newOutcome || input.newOutcome === current.outcome)) throw invalidField("newOutcome", "bad_choice");
    await tx.update(reviewAppeals).set({ status: "decided", outcome: input.outcome, rationale: input.rationale, decidedBy: staff.userId, decidedAt: new Date() }).where(eq(reviewAppeals.id, id));
    if (input.outcome === "overturned") {
      await tx.update(reviewDisputes).set({ outcome: input.newOutcome }).where(eq(reviewDisputes.id, current.id));
      await applyOutcome(tx, review, input.newOutcome!, staff, input.rationale);
    }
    await audit(tx, { actorId: staff.userId, asStaff: true, action: "appeal.decide", entityType: "appeal", entityId: id, reason: input.rationale, details: { outcome: input.outcome, from: current.outcome, to: input.newOutcome } });
    return current;
  });
  await tellBothSides(db, dispute, "appeal_decided");
}

// --- Reading ----------------------------------------------------------------

export async function myCases(db: Db, reviewIds: { agency: string[]; model: string[] }) {
  const where = or(reviewIds.agency.length ? inArray(reviewDisputes.agencyReviewId, reviewIds.agency) : undefined, reviewIds.model.length ? inArray(reviewDisputes.modelReviewId, reviewIds.model) : undefined);
  return where ? db.select().from(reviewDisputes).where(where).orderBy(desc(reviewDisputes.createdAt)).limit(100) : [];
}

export async function caseDetail(db: Db, id: string) {
  const [dispute] = await db.select().from(reviewDisputes).where(eq(reviewDisputes.id, id)).limit(1);
  if (!dispute) return null;
  const review = await reviewOf(db, dispute);
  if (!review) return null;
  const appeals = await db.select().from(reviewAppeals).where(eq(reviewAppeals.disputeId, id)).orderBy(asc(reviewAppeals.createdAt));
  const evidence = await db.select({ id: files.id, name: files.originalName, ownerId: files.ownerId, disputeId: reviewEvidence.disputeId, appealId: reviewEvidence.appealId }).from(reviewEvidence).innerJoin(files, eq(files.id, reviewEvidence.fileId))
    .where(and(or(eq(reviewEvidence.disputeId, id), appeals.length ? inArray(reviewEvidence.appealId, appeals.map((appeal) => appeal.id)) : undefined), isNull(files.deletedAt)));
  return { dispute, review, appeals, evidence };
}

export async function caseQueue(db: Db) {
  const [disputes, appeals] = await Promise.all([
    db.select({ dispute: reviewDisputes, name: users.name }).from(reviewDisputes).innerJoin(users, eq(users.id, reviewDisputes.openedBy)).where(ne(reviewDisputes.status, "decided")).orderBy(asc(reviewDisputes.createdAt)).limit(100),
    db.select({ appeal: reviewAppeals, name: users.name, decidedBy: reviewDisputes.decidedBy }).from(reviewAppeals).innerJoin(users, eq(users.id, reviewAppeals.openedBy)).innerJoin(reviewDisputes, eq(reviewDisputes.id, reviewAppeals.disputeId)).where(ne(reviewAppeals.status, "decided")).orderBy(asc(reviewAppeals.createdAt)).limit(100),
  ]);
  return { disputes, appeals };
}

const ABUSE_SUBJECTS = ["agency", "agency_review", "model", "model_review"] as const;
const ABUSE_CATEGORIES = ["inaccurate", "personal_information", "harassment", "discrimination", "fake", "impersonation", "minor_safety", "other"] as const;

export const caseOperations = [
  op({
    method: "POST", path: "/reviews/:type/:id/disputes", tag: "Disputes", summary: "Dispute a review about you or your agency. Free of charge", auth: "user",
    input: z.object({ reason: f.choice(DISPUTE_REASONS), statement: f.text(3000, 20), files: f.files.default([]) }), limit: { max: 20, windowSeconds: 86_400 },
    handler: ({ db, actor, params, input }) => {
      if (!REVIEW_TYPES.includes(params.type as ReviewType)) throw new DomainError("not_found");
      return openDispute(db, actor, params.type as ReviewType, params.id!, input);
    },
  }),
  op({
    method: "POST", path: "/disputes/:id/evidence", tag: "Disputes", summary: "Add private evidence to an open dispute", auth: "user", input: z.object({ files: f.requiredFiles }),
    handler: async ({ db, actor, params, input }) => {
      const evidence = await ownFiles(db, actor.userId, input.files, "dispute");
      await db.transaction(async (tx) => {
        const dispute = await lockDispute(tx, params.id!);
        await requireParty(tx, actor, (await reviewOf(tx, dispute))!);
        if (dispute.status === "decided") throw new DomainError("wrong_state");
        await tx.insert(reviewEvidence).values(evidence.map((file) => ({ fileId: file.id, disputeId: dispute.id })));
        await audit(tx, { actorId: actor.userId, action: "dispute.evidence", entityType: "dispute", entityId: dispute.id });
      });
    },
  }),
  op({
    method: "POST", path: "/disputes/:id/appeals", tag: "Disputes", summary: "Appeal a decision. Someone else reviews it", auth: "user", input: z.object({ grounds: f.text(3000, 20), files: f.files.default([]) }),
    handler: ({ db, actor, params, input }) => openAppeal(db, actor, params.id!, input),
  }),
  op({
    method: "POST", path: "/admin/disputes/:id/start", tag: "Administration", summary: "Take a dispute, and decide whether the review stays visible meanwhile", auth: { staff: "cases" },
    input: z.object({ hide: z.boolean().default(false), reason: f.optionalText(2000) }),
    handler: ({ db, actor, params, input }) => db.transaction(async (tx) => {
      if (input.hide && !input.reason) throw invalidField("reason", "required");
      const dispute = await lockDispute(tx, params.id!);
      const review = (await reviewOf(tx, dispute, true))!;
      await refuseIfInvolved(tx, actor, review);
      if (dispute.status !== "open") throw new DomainError("wrong_state");
      await tx.update(reviewDisputes).set({ status: "in_review", assignedTo: actor.userId }).where(eq(reviewDisputes.id, dispute.id));
      if (input.hide && review.status === "disputed") await moveReview(tx, review, "restricted", { actorId: actor.userId, asStaff: true, action: "restrict", message: input.reason });
      await audit(tx, { actorId: actor.userId, asStaff: true, action: "dispute.start", entityType: "dispute", entityId: dispute.id, reason: input.reason, details: { hidden: input.hide } });
    }),
  }),
  op({
    method: "POST", path: "/admin/disputes/:id/decide", tag: "Administration", summary: "Decide a dispute, with rationale and policy basis", auth: { staff: "cases" }, input: z.object({ outcome: f.choice(OUTCOMES), ...decision }),
    handler: ({ db, actor, params, input }) => decideDispute(db, actor, params.id!, input),
  }),
  op({
    method: "POST", path: "/admin/appeals/:id/start", tag: "Administration", summary: "Take an appeal", auth: { staff: "cases" }, input: z.object({}),
    handler: ({ db, actor, params }) => db.transaction(async (tx) => {
      const [appeal] = await tx.select().from(reviewAppeals).where(eq(reviewAppeals.id, params.id!)).for("update").limit(1);
      if (!appeal) throw new DomainError("not_found");
      const dispute = await lockDispute(tx, appeal.disputeId);
      if (dispute.decidedBy === actor.userId) throw new DomainError("same_reviewer");
      await refuseIfInvolved(tx, actor, (await reviewOf(tx, dispute))!);
      if (appeal.status !== "open") throw new DomainError("wrong_state");
      await tx.update(reviewAppeals).set({ status: "in_review" }).where(eq(reviewAppeals.id, appeal.id));
      await audit(tx, { actorId: actor.userId, asStaff: true, action: "appeal.start", entityType: "appeal", entityId: appeal.id });
    }),
  }),
  op({
    method: "POST", path: "/admin/appeals/:id/decide", tag: "Administration", summary: "Confirm or overturn a dispute decision", auth: { staff: "cases" },
    input: z.object({ outcome: z.enum(["confirmed", "overturned"], { error: f.code("bad_choice") }), newOutcome: f.choice(OUTCOMES).optional().transform((v) => v ?? null), rationale: f.text(3000, 20) }),
    handler: ({ db, actor, params, input }) => decideAppeal(db, actor, params.id!, input),
  }),
  op({
    method: "POST", path: "/abuse-reports", tag: "Safety", summary: "Report content to moderators", auth: "user", limit: { max: 20, windowSeconds: 86_400 },
    input: z.object({ subjectType: f.choice(ABUSE_SUBJECTS), subjectId: f.uuid, category: f.choice(ABUSE_CATEGORIES), body: f.text(2000, 10) }),
    handler: async ({ db, actor, input }) => {
      const [row] = await db.insert(abuseReports).values({ reporterId: actor.userId, ...input }).returning({ id: abuseReports.id });
      await audit(db, { actorId: actor.userId, action: "abuse.report", entityType: "abuse_report", entityId: row!.id, details: { category: input.category } });
      return row;
    },
  }),
  op({
    method: "POST", path: "/admin/abuse-reports/:id/close", tag: "Administration", summary: "Close an abuse report with the outcome", auth: { staff: "abuse" }, input: z.object({ resolution: f.reason }),
    handler: async ({ db, actor, params, input }) => {
      const [row] = await db.update(abuseReports).set({ status: "closed", resolution: input.resolution, handledBy: actor.userId, closedAt: new Date() }).where(and(eq(abuseReports.id, params.id!), ne(abuseReports.status, "closed"))).returning();
      if (!row) throw new DomainError("wrong_state");
      await audit(db, { actorId: actor.userId, asStaff: true, action: "abuse.close", entityType: "abuse_report", entityId: row.id, reason: input.resolution });
      await notify(db, { userId: row.reporterId, type: "abuse_report_closed", href: "/app/notifications" });
    },
  }),
];
