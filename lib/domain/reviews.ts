import "server-only";
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db, Transaction } from "@/lib/db";
import {
  agencyProfiles, agencyRepresentatives, agencyReviews, guardianRelationships, modelPrivate, modelProfiles, modelReviews, moderationEvents, professionalRelationships, reviewDisputes, reviewResponses, reviewScores, users,
} from "@/lib/db/schema";
import { authorizeReview, type Actor, type ReviewTarget } from "@/lib/permissions/check";
import { audit } from "./audit";
import { ADULT_AGE, AGENCY_DIMENSIONS, MODEL_DIMENSIONS, REVIEW_STATUSES, type MemberRole, type ReviewStatus } from "./constants";
import { contentFlags, hasContactDetails, mentionsAppearance, normalise } from "./content-check";
import { ageOn, today } from "./dates";
import { DomainError, invalidField } from "./errors";
import { askGuardian, isGuardianOf, needsGuardian } from "./guardians";
import { notify, notifyAgency, type NotificationType } from "./notify";
import type { Settings } from "./settings";

export type ReviewType = "agency" | "model";
export const REVIEW_TYPES = ["agency", "model"] as const;
/** Both tables share these columns, so one set of rules covers both directions. */
export interface ReviewRow {
  id: string; type: ReviewType; reviewerId: string; reviewerRole: (typeof agencyReviews.$inferSelect)["reviewerRole"]; reviewerAgencyId: string | null; targetId: string; relationshipId: string;
  title: string; body: string; status: ReviewStatus; flags: string[]; version: number; replyDeadline: Date | null; submittedAt: Date; publishedAt: Date | null; createdAt: Date;
}

const tableOf = (type: ReviewType) => (type === "agency" ? agencyReviews : modelReviews);
const targetOf = (type: ReviewType) => (type === "agency" ? agencyReviews.agencyId : modelReviews.modelId);
export const reviewLink = (type: ReviewType, id: string) => (type === "agency" ? { agencyReviewId: id } : { modelReviewId: id });
const selection = (type: ReviewType) => {
  const t = tableOf(type);
  return {
    id: t.id, type: sql<ReviewType>`${type}`.as("type"), reviewerId: t.reviewerId, reviewerRole: t.reviewerRole, reviewerAgencyId: t.reviewerAgencyId, targetId: targetOf(type), relationshipId: t.relationshipId,
    title: t.title, body: t.body, status: t.status, flags: t.flags, version: t.version, replyDeadline: t.replyDeadline, submittedAt: t.submittedAt, publishedAt: t.publishedAt, createdAt: t.createdAt,
  };
};

export async function getReview(db: Db, type: ReviewType, id: string, lock = false): Promise<ReviewRow | null> {
  const query = db.select(selection(type)).from(tableOf(type)).where(eq(tableOf(type).id, id)).limit(1);
  return ((lock ? await query.for("update") : await query)[0] as ReviewRow | undefined) ?? null;
}
async function lockReview(tx: Transaction, type: ReviewType, id: string): Promise<ReviewRow> {
  const row = await getReview(tx, type, id, true);
  if (!row) throw new DomainError("not_found");
  return row;
}

/** Every status change leaves a moderation event and an audit entry. */
export async function moveReview(
  tx: Transaction, review: ReviewRow, to: ReviewStatus,
  by: { actorId: string | null; asStaff?: boolean; action: string; message?: string | null; internalNote?: string | null; previous?: string | null },
  values: { replyDeadline?: Date | null; publishedAt?: Date } = {},
) {
  await tx.update(tableOf(review.type)).set({ status: to, ...values }).where(eq(tableOf(review.type).id, review.id));
  await tx.insert(moderationEvents).values({
    ...reviewLink(review.type, review.id), actorId: by.actorId, action: by.action, fromStatus: review.status, toStatus: to, message: by.message ?? null, internalNote: by.internalNote ?? null, previous: by.previous ?? null,
  });
  await audit(tx, { actorId: by.actorId, asStaff: by.asStaff, action: `review.${by.action}`, entityType: `${review.type}_review`, entityId: review.id, reason: by.message, details: { from: review.status, to } });
}

// --- Who is involved --------------------------------------------------------

/**
 * May this person answer for the reviewed party? Agencies: a verified
 * representative. Models: the person, or only the guardian while under 18.
 */
export async function speaksForTarget(db: Db, actor: Actor, review: Pick<ReviewRow, "type" | "targetId">): Promise<"yes" | "no" | "guardian_only"> {
  if (review.type === "agency") return actor.agencyIds.includes(review.targetId) ? "yes" : "no";
  const [model] = await db.select({ userId: modelProfiles.userId, dateOfBirth: modelPrivate.dateOfBirth }).from(modelProfiles).innerJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id)).where(eq(modelProfiles.id, review.targetId)).limit(1);
  if (!model) return "no";
  const isMinor = ageOn(model.dateOfBirth, today()) < ADULT_AGE;
  if (model.userId === actor.userId) return isMinor ? "guardian_only" : "yes";
  if (!isMinor) return "no";
  const [guardian] = await db.select({ id: guardianRelationships.id }).from(guardianRelationships)
    .where(and(eq(guardianRelationships.minorUserId, model.userId), eq(guardianRelationships.guardianUserId, actor.userId), eq(guardianRelationships.status, "verified"))).limit(1);
  return guardian ? "yes" : "no";
}

export async function requireTargetVoice(db: Db, actor: Actor, review: Pick<ReviewRow, "type" | "targetId">): Promise<void> {
  const voice = await speaksForTarget(db, actor, review);
  if (voice === "guardian_only") throw new DomainError("guardian_only");
  if (voice === "no") throw new DomainError("not_reviewed_party");
}

export async function notifyTarget(db: Db, review: Pick<ReviewRow, "type" | "targetId">, type: NotificationType, href: string): Promise<boolean> {
  if (review.type === "agency") return (await notifyAgency(db, review.targetId, { type, href })) > 0;
  const [model] = await db.select({ userId: modelProfiles.userId }).from(modelProfiles).where(eq(modelProfiles.id, review.targetId)).limit(1);
  if (model) await notify(db, { userId: model.userId, type, href, guardianHref: href });
  return Boolean(model);
}

/** Staff connected to either side must leave the case to someone else. */
export async function isInvolvedInReview(db: Db, actor: Actor, review: ReviewRow): Promise<boolean> {
  if (review.reviewerId === actor.userId || (review.reviewerAgencyId !== null && actor.agencyIds.includes(review.reviewerAgencyId))) return true;
  return (await speaksForTarget(db, actor, review)) !== "no" || isGuardianOf(db, actor.userId, review.reviewerId);
}
export async function refuseIfInvolved(db: Db, actor: Actor, review: ReviewRow): Promise<void> {
  if (await isInvolvedInReview(db, actor, review)) throw new DomainError("conflict_of_interest");
}

// --- Writing ----------------------------------------------------------------

const scoresFor = (type: ReviewType, scores: Record<string, number>) => {
  const dimensions: readonly string[] = type === "agency" ? AGENCY_DIMENSIONS : MODEL_DIMENSIONS;
  const complete = dimensions.every((dimension) => Number.isInteger(scores[dimension]) && scores[dimension]! >= 1 && scores[dimension]! <= 5);
  if (!complete || Object.keys(scores).some((key) => !dimensions.includes(key))) throw invalidField("scores", "scores_incomplete");
  return dimensions.map((dimension) => ({ dimension: dimension as (typeof AGENCY_DIMENSIONS)[number], score: scores[dimension]! }));
};

function checkText(type: ReviewType, title: string, body: string) {
  const text = `${title}\n${body}`;
  if (hasContactDetails(text)) throw invalidField("body", "contact_details");
  if (type === "model" && mentionsAppearance(text)) throw invalidField("body", "appearance_content");
  return contentFlags(text);
}

/** Signals for moderators: copied text, sudden bursts, possible retaliation, very new accounts. */
async function abuseFlags(db: Db, actor: Actor, type: ReviewType, targetId: string, body: string): Promise<string[]> {
  const flags: string[] = [];
  const recent = new Date(Date.now() - 48 * 3_600_000);
  const text = normalise(body);
  for (const kind of REVIEW_TYPES) {
    const rows = await db.select({ body: tableOf(kind).body }).from(tableOf(kind)).where(or(eq(tableOf(kind).reviewerId, actor.userId), eq(targetOf(kind), targetId))).limit(500);
    if (rows.some((row) => normalise(row.body) === text)) flags.push("copied");
  }
  const [burst] = await db.select({ n: count() }).from(tableOf(type)).where(and(eq(targetOf(type), targetId), gte(tableOf(type).submittedAt, recent)));
  if ((burst?.n ?? 0) >= 3) flags.push("burst");
  const [account] = await db.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, actor.userId));
  if (account && account.createdAt > new Date(Date.now() - 7 * 86_400_000)) flags.push("new_account");

  // Has the other side reviewed this member, or their agency, in the last 90 days?
  const since = new Date(Date.now() - 90 * 86_400_000);
  const theirUsers = type === "agency"
    ? (await db.select({ id: agencyRepresentatives.userId }).from(agencyRepresentatives).where(eq(agencyRepresentatives.agencyId, targetId))).map((row) => row.id)
    : (await db.select({ id: modelProfiles.userId }).from(modelProfiles).where(eq(modelProfiles.id, targetId))).map((row) => row.id);
  if (theirUsers.length > 0) {
    const [aboutMe] = actor.modelProfileId ? await db.select({ id: modelReviews.id }).from(modelReviews).where(and(inArray(modelReviews.reviewerId, theirUsers), eq(modelReviews.modelId, actor.modelProfileId), gte(modelReviews.submittedAt, since))).limit(1) : [];
    const [aboutMyAgency] = actor.agencyIds.length ? await db.select({ id: agencyReviews.id }).from(agencyReviews).where(and(inArray(agencyReviews.reviewerId, theirUsers), inArray(agencyReviews.agencyId, actor.agencyIds), gte(agencyReviews.submittedAt, since))).limit(1) : [];
    if (aboutMe ?? aboutMyAgency) flags.push("possible_retaliation");
  }
  return [...new Set(flags)];
}

const reviewText = { title: f.text(120, 5), body: f.text(4000, 60), scores: z.record(z.string(), z.number(), { error: f.code("scores_incomplete") }), truthful: f.agree };

async function submitReview(db: Database, actor: Actor, settings: Settings, input: { relationshipId: string; title: string; body: string; scores: Record<string, number> }) {
  const [relationship] = await db.select().from(professionalRelationships).where(and(eq(professionalRelationships.id, input.relationshipId), eq(professionalRelationships.userId, actor.userId), isNull(professionalRelationships.archivedAt))).limit(1);
  if (!relationship) throw new DomainError("relationship_required");
  const type: ReviewType = relationship.targetAgencyId ? "agency" : "model";
  const targetId = (relationship.targetAgencyId ?? relationship.targetModelId)!;
  let target: ReviewTarget;
  if (type === "agency") {
    const [row] = await db.select({ kind: agencyProfiles.kind, archivedAt: agencyProfiles.archivedAt }).from(agencyProfiles).where(eq(agencyProfiles.id, targetId)).limit(1);
    if (!row) throw new DomainError("not_found");
    if (row.archivedAt) throw new DomainError("wrong_state");
    target = { type, id: targetId, kind: row.kind };
  } else {
    const [row] = await db.select({ userId: modelProfiles.userId, archivedAt: modelProfiles.archivedAt }).from(modelProfiles).where(eq(modelProfiles.id, targetId)).limit(1);
    if (!row) throw new DomainError("not_found");
    if (row.archivedAt) throw new DomainError("wrong_state");
    target = { type, id: targetId, userId: row.userId };
  }
  const role = authorizeReview(actor, target, { ...relationship, role: relationship.role as MemberRole }, settings);
  const scores = scoresFor(type, input.scores);
  const flags = [...checkText(type, input.title, input.body), ...(await abuseFlags(db, actor, type, targetId, input.body))];
  const waits = await needsGuardian(db, actor, "reviews");

  const id = await db.transaction(async (tx) => {
    const table = tableOf(type);
    const [existing] = await tx.select({ id: table.id }).from(table).where(and(eq(table.relationshipId, relationship.id), ne(table.status, "withdrawn"), ne(table.status, "rejected"))).limit(1);
    if (existing) throw new DomainError("review_exists");
    const values = { reviewerId: actor.userId, reviewerRole: role, reviewerAgencyId: relationship.agencyId, relationshipId: relationship.id, title: input.title, body: input.body, flags, status: waits ? ("awaiting_guardian" as const) : ("submitted" as const) };
    const [row] = type === "agency" ? await tx.insert(agencyReviews).values({ ...values, agencyId: targetId }).returning({ id: agencyReviews.id }) : await tx.insert(modelReviews).values({ ...values, modelId: targetId }).returning({ id: modelReviews.id });
    await tx.insert(reviewScores).values(scores.map((score) => ({ ...reviewLink(type, row!.id), ...score })));
    await tx.insert(moderationEvents).values({ ...reviewLink(type, row!.id), actorId: actor.userId, action: "submit", toStatus: values.status });
    if (waits) await askGuardian(tx, actor, "agency_review", row!.id);
    await audit(tx, { actorId: actor.userId, action: "review.submit", entityType: `${type}_review`, entityId: row!.id, details: { flags } });
    return row!.id;
  });
  await notify(db, { userId: actor.userId, type: waits ? "guardian_approval_needed" : "review_submitted", href: "/app/reviews" });
  return { id, type };
}

/** Only after a dispute required it. The earlier text is kept in the history. */
async function amendReview(db: Database, actor: Actor, type: ReviewType, id: string, input: { title: string; body: string; scores: Record<string, number> }) {
  const scores = scoresFor(type, input.scores);
  const flags = checkText(type, input.title, input.body);
  const waits = await needsGuardian(db, actor, "reviews");
  await db.transaction(async (tx) => {
    const review = await lockReview(tx, type, id);
    if (review.reviewerId !== actor.userId) throw new DomainError("not_found");
    if (!(await amendmentRequired(tx, review))) throw new DomainError("wrong_state");
    const previousScores = await tx.select({ dimension: reviewScores.dimension, score: reviewScores.score }).from(reviewScores).where(eq(type === "agency" ? reviewScores.agencyReviewId : reviewScores.modelReviewId, id));
    await moveReview(tx, review, waits ? "awaiting_guardian" : "submitted", { actorId: actor.userId, action: "amend", previous: JSON.stringify({ title: review.title, body: review.body, scores: previousScores }) });
    await tx.update(tableOf(type)).set({ title: input.title, body: input.body, flags, version: review.version + 1, submittedAt: new Date() }).where(eq(tableOf(type).id, id));
    await tx.delete(reviewScores).where(eq(type === "agency" ? reviewScores.agencyReviewId : reviewScores.modelReviewId, id));
    await tx.insert(reviewScores).values(scores.map((score) => ({ ...reviewLink(type, id), ...score })));
    if (waits) await askGuardian(tx, actor, "agency_review", id);
  });
  if (waits) await notify(db, { userId: actor.userId, type: "guardian_approval_needed", href: "/app/reviews" });
}

/** A dispute raised before publication is decided first. */
export async function hasOpenDispute(db: Db, type: ReviewType, id: string): Promise<boolean> {
  const [row] = await db.select({ id: reviewDisputes.id }).from(reviewDisputes).where(and(eq(type === "agency" ? reviewDisputes.agencyReviewId : reviewDisputes.modelReviewId, id), ne(reviewDisputes.status, "decided"))).limit(1);
  return Boolean(row);
}

export async function amendmentRequired(db: Db, review: Pick<ReviewRow, "type" | "id" | "status">): Promise<boolean> {
  if (review.status !== "restricted") return false;
  const [dispute] = await db.select({ outcome: reviewDisputes.outcome }).from(reviewDisputes)
    .where(and(eq(review.type === "agency" ? reviewDisputes.agencyReviewId : reviewDisputes.modelReviewId, review.id), eq(reviewDisputes.status, "decided"))).orderBy(desc(reviewDisputes.decidedAt)).limit(1);
  return dispute?.outcome === "amended";
}

async function withdrawReview(db: Database, actor: Actor, type: ReviewType, id: string) {
  await db.transaction(async (tx) => {
    const review = await lockReview(tx, type, id);
    if (review.reviewerId !== actor.userId) throw new DomainError("not_found");
    if (!["awaiting_guardian", "submitted", "right_of_reply", "published"].includes(review.status)) throw new DomainError("wrong_state");
    await moveReview(tx, review, "withdrawn", { actorId: actor.userId, action: "withdraw" });
  });
}

// --- Moderation -------------------------------------------------------------

export const MODERATION_ACTIONS = ["approve", "reject", "publish", "restrict", "restore"] as const;

async function moderate(db: Database, staff: Actor, settings: Settings, type: ReviewType, id: string, input: { action: (typeof MODERATION_ACTIONS)[number]; message: string | null; internalNote: string | null }) {
  if ((input.action === "reject" || input.action === "restrict") && !input.message) throw invalidField("message", "required");
  const review = await db.transaction(async (tx) => {
    const current = await lockReview(tx, type, id);
    await refuseIfInvolved(tx, staff, current);
    const by = { actorId: staff.userId, asStaff: true, action: input.action, message: input.message, internalNote: input.internalNote };
    const expect = (...statuses: ReviewStatus[]) => {
      if (!statuses.includes(current.status)) throw new DomainError("wrong_state");
    };
    if (input.action === "approve") {
      expect("submitted");
      const [relationship] = await tx.select({ status: professionalRelationships.status }).from(professionalRelationships).where(eq(professionalRelationships.id, current.relationshipId));
      if (relationship?.status !== "verified") throw new DomainError("relationship_required");
      const days = settings["reviews.reply_window_days"];
      // An amended review was already open for reply once. An unclaimed agency has nobody to reply yet.
      const reachable = type === "model" || (await tx.select({ id: agencyRepresentatives.userId }).from(agencyRepresentatives).where(and(eq(agencyRepresentatives.agencyId, current.targetId), sql`${agencyRepresentatives.revokedAt} is null`)).limit(1)).length > 0;
      if (days > 0 && reachable && current.version === 1) await moveReview(tx, current, "right_of_reply", by, { replyDeadline: new Date(Date.now() + days * 86_400_000) });
      else await moveReview(tx, current, "published", by, { publishedAt: current.publishedAt ?? new Date() });
    } else if (input.action === "reject") {
      expect("submitted", "right_of_reply");
      await moveReview(tx, current, "rejected", by);
    } else if (input.action === "publish") {
      expect("right_of_reply");
      if ((current.replyDeadline && current.replyDeadline > new Date()) || (await hasOpenDispute(tx, type, id))) throw new DomainError("wrong_state");
      await moveReview(tx, current, "published", by, { publishedAt: new Date() });
    } else if (input.action === "restrict") {
      expect("published", "disputed");
      await moveReview(tx, current, "restricted", by);
    } else {
      expect("restricted");
      if (await amendmentRequired(tx, current)) throw new DomainError("wrong_state");
      await moveReview(tx, current, (await hasOpenDispute(tx, type, id)) ? "disputed" : "published", by);
    }
    return (await getReview(tx, type, id))!;
  });
  await announce(db, review);
}

async function announce(db: Db, review: ReviewRow) {
  if (review.status === "right_of_reply") await notifyTarget(db, review, "review_about_you", "/app/reviews?view=about");
  if (review.status === "published") {
    await notify(db, { userId: review.reviewerId, type: "review_published", href: "/app/reviews" });
    await notifyTarget(db, review, "review_about_you_published", "/app/reviews?view=about");
  }
  if (review.status === "rejected") await notify(db, { userId: review.reviewerId, type: "review_rejected", href: "/app/reviews" });
  if (review.status === "restricted") await notify(db, { userId: review.reviewerId, type: "review_restricted", href: "/app/reviews" });
}

/** Run daily: publishes reviews whose reply window has passed, unless a reply is still being checked. */
export async function publishDue(db: Database): Promise<number> {
  let published = 0;
  for (const type of REVIEW_TYPES) {
    const table = tableOf(type);
    const due = await db.select({ id: table.id }).from(table).where(and(eq(table.status, "right_of_reply"), lt(table.replyDeadline, new Date()))).limit(200);
    for (const { id } of due) {
      const review = await db.transaction(async (tx) => {
        const current = await lockReview(tx, type, id);
        const [pending] = await tx.select({ id: reviewResponses.id }).from(reviewResponses).where(and(eq(type === "agency" ? reviewResponses.agencyReviewId : reviewResponses.modelReviewId, id), eq(reviewResponses.status, "in_moderation"))).limit(1);
        if (current.status !== "right_of_reply" || pending || (await hasOpenDispute(tx, type, id))) return null;
        await moveReview(tx, current, "published", { actorId: null, action: "publish" }, { publishedAt: new Date() });
        return getReview(tx, type, id);
      });
      if (review) {
        await announce(db, review);
        published += 1;
      }
    }
  }
  return published;
}

// --- Right of reply ---------------------------------------------------------

async function respond(db: Database, actor: Actor, type: ReviewType, id: string, body: string) {
  // No membership check: a right of reply that costs money would not be a right.
  if (hasContactDetails(body)) throw invalidField("body", "contact_details");
  await db.transaction(async (tx) => {
    const review = await lockReview(tx, type, id);
    await requireTargetVoice(tx, actor, review);
    if (!["right_of_reply", "published", "disputed"].includes(review.status)) throw new DomainError("wrong_state");
    const [existing] = await tx.select({ id: reviewResponses.id }).from(reviewResponses).where(and(eq(type === "agency" ? reviewResponses.agencyReviewId : reviewResponses.modelReviewId, id), ne(reviewResponses.status, "rejected"))).limit(1);
    if (existing) throw new DomainError("reply_exists");
    const [row] = await tx.insert(reviewResponses).values({ ...reviewLink(type, id), authorId: actor.userId, body }).returning();
    await audit(tx, { actorId: actor.userId, action: "response.submit", entityType: "response", entityId: row!.id });
  });
}

async function decideResponse(db: Database, staff: Actor, responseId: string, input: { approve: boolean; reason: string | null }) {
  if (!input.approve && !input.reason) throw invalidField("reason", "required");
  const { review, authorId, publishedNow } = await db.transaction(async (tx) => {
    const [response] = await tx.select().from(reviewResponses).where(eq(reviewResponses.id, responseId)).for("update").limit(1);
    if (!response) throw new DomainError("not_found");
    if (response.status !== "in_moderation") throw new DomainError("wrong_state");
    const type: ReviewType = response.agencyReviewId ? "agency" : "model";
    const current = await lockReview(tx, type, (response.agencyReviewId ?? response.modelReviewId)!);
    await refuseIfInvolved(tx, staff, current);
    await tx.update(reviewResponses).set({ status: input.approve ? "published" : "rejected", reason: input.reason, decidedBy: staff.userId, decidedAt: new Date() }).where(eq(reviewResponses.id, responseId));
    await audit(tx, { actorId: staff.userId, asStaff: true, action: input.approve ? "response.publish" : "response.reject", entityType: "response", entityId: responseId, reason: input.reason });
    // The reply was used, so the review does not have to wait any longer. Both appear together.
    const publish = input.approve && current.status === "right_of_reply" && !(await hasOpenDispute(tx, type, current.id));
    if (publish) await moveReview(tx, current, "published", { actorId: staff.userId, asStaff: true, action: "publish" }, { publishedAt: new Date() });
    return { review: (await getReview(tx, type, current.id))!, authorId: response.authorId, publishedNow: publish };
  });
  await notify(db, { userId: authorId, type: input.approve ? "response_published" : "response_rejected", href: "/app/reviews?view=about" });
  if (publishedNow) await announce(db, review);
  else if (input.approve) await notify(db, { userId: review.reviewerId, type: "response_published", href: "/app/reviews" });
}

// --- Reading ----------------------------------------------------------------

export async function targetName(db: Db, review: Pick<ReviewRow, "type" | "targetId">): Promise<string> {
  const [row] = review.type === "agency" ? await db.select({ name: agencyProfiles.name }).from(agencyProfiles).where(eq(agencyProfiles.id, review.targetId)) : await db.select({ name: modelProfiles.professionalName }).from(modelProfiles).where(eq(modelProfiles.id, review.targetId));
  return row?.name ?? "";
}

export async function reviewExtras(db: Db, review: Pick<ReviewRow, "type" | "id">) {
  const by = <A, B>(agency: A, model: B): A | B => (review.type === "agency" ? agency : model);
  const [scores, responses, events, disputes] = await Promise.all([
    db.select({ dimension: reviewScores.dimension, score: reviewScores.score }).from(reviewScores).where(eq(by(reviewScores.agencyReviewId, reviewScores.modelReviewId), review.id)),
    db.select().from(reviewResponses).where(eq(by(reviewResponses.agencyReviewId, reviewResponses.modelReviewId), review.id)).orderBy(desc(reviewResponses.createdAt)),
    db.select().from(moderationEvents).where(eq(by(moderationEvents.agencyReviewId, moderationEvents.modelReviewId), review.id)).orderBy(asc(moderationEvents.createdAt)),
    db.select().from(reviewDisputes).where(eq(by(reviewDisputes.agencyReviewId, reviewDisputes.modelReviewId), review.id)).orderBy(desc(reviewDisputes.createdAt)),
  ]);
  const order: readonly string[] = review.type === "agency" ? AGENCY_DIMENSIONS : MODEL_DIMENSIONS;
  return { scores: scores.sort((a, b) => order.indexOf(a.dimension) - order.indexOf(b.dimension)), responses, events, disputes };
}

export async function myReviews(db: Db, userId: string): Promise<ReviewRow[]> {
  const lists = await Promise.all(REVIEW_TYPES.map((type) => db.select(selection(type)).from(tableOf(type)).where(eq(tableOf(type).reviewerId, userId)).orderBy(desc(tableOf(type).createdAt)).limit(100)));
  return (lists.flat() as ReviewRow[]).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** What the reviewed party sees: only from the moment a review has passed moderation. */
export async function reviewsAbout(db: Db, actor: Actor, wardModelIds: string[] = []): Promise<ReviewRow[]> {
  const visible: ReviewStatus[] = ["right_of_reply", "published", "disputed", "restricted", "removed"];
  const models = [...(actor.modelProfileId ? [actor.modelProfileId] : []), ...wardModelIds];
  const lists = await Promise.all([
    actor.agencyIds.length ? db.select(selection("agency")).from(agencyReviews).where(and(inArray(agencyReviews.agencyId, actor.agencyIds), inArray(agencyReviews.status, visible))).limit(200) : [],
    models.length ? db.select(selection("model")).from(modelReviews).where(and(inArray(modelReviews.modelId, models), inArray(modelReviews.status, visible))).limit(200) : [],
  ]);
  return (lists.flat() as ReviewRow[]).sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime());
}

export const REVIEWS_PER_PAGE = 20;
/** Text that a guardian has not approved yet is nobody else's to read. */
export const MODERATED_STATUSES = REVIEW_STATUSES.filter((status) => status !== "draft" && status !== "awaiting_guardian");
export async function moderationQueue(db: Db, type: ReviewType, status: ReviewStatus | undefined, page: number) {
  const where = status ? eq(tableOf(type).status, status) : inArray(tableOf(type).status, MODERATED_STATUSES);
  const [rows, [total]] = await Promise.all([
    db.select(selection(type)).from(tableOf(type)).where(where).orderBy(asc(tableOf(type).submittedAt)).limit(REVIEWS_PER_PAGE).offset((page - 1) * REVIEWS_PER_PAGE),
    db.select({ n: count() }).from(tableOf(type)).where(where),
  ]);
  return { rows: await Promise.all((rows as ReviewRow[]).map(async (row) => ({ ...row, target: await targetName(db, row) }))), total: total?.n ?? 0 };
}

export const pendingResponses = (db: Db) => db.select().from(reviewResponses).where(eq(reviewResponses.status, "in_moderation")).orderBy(asc(reviewResponses.createdAt)).limit(100);

const typeParam = (params: Record<string, string>): ReviewType => {
  if (params.type !== "agency" && params.type !== "model") throw new DomainError("not_found");
  return params.type;
};

export const reviewOperations = [
  op({
    method: "POST", path: "/reviews", tag: "Reviews", summary: "Submit a review for a verified relationship", auth: "user", output: dto.reviewDto, input: z.object({ relationshipId: f.uuid, ...reviewText }), limit: { max: 10, windowSeconds: 86_400 },
    handler: ({ db, actor, settings, input }) => submitReview(db, actor, settings, input),
  }),
  op({
    method: "POST", path: "/reviews/:type/:id/amend", tag: "Reviews", summary: "Amend your review after a dispute required it", auth: "user", output: dto.emptyDto, input: z.object(reviewText),
    handler: ({ db, actor, params, input }) => amendReview(db, actor, typeParam(params), params.id!, input),
  }),
  op({
    method: "POST", path: "/reviews/:type/:id/withdraw", tag: "Reviews", summary: "Withdraw your own review", auth: "user", output: dto.emptyDto, input: z.object({}),
    handler: ({ db, actor, params }) => withdrawReview(db, actor, typeParam(params), params.id!),
  }),
  op({
    method: "POST", path: "/reviews/:type/:id/response", tag: "Reviews", summary: "Reply to a review about you or your agency. Free of charge", auth: "user", output: dto.emptyDto, input: z.object({ body: f.text(3000, 20) }),
    handler: ({ db, actor, params, input }) => respond(db, actor, typeParam(params), params.id!, input.body),
  }),
  op({
    method: "POST", path: "/admin/reviews/:type/:id/moderate", tag: "Administration", summary: "Approve, reject, publish, hide or restore a review", auth: { staff: "moderation" }, output: dto.emptyDto,
    input: z.object({ action: z.enum(MODERATION_ACTIONS), message: f.optionalText(2000), internalNote: f.optionalText(2000) }),
    handler: ({ db, actor, settings, params, input }) => moderate(db, actor, settings, typeParam(params), params.id!, input),
  }),
  op({
    method: "POST", path: "/admin/responses/:id/decide", tag: "Administration", summary: "Publish or reject a reply", auth: { staff: "moderation" }, output: dto.emptyDto, input: z.object({ approve: z.boolean(), reason: f.optionalText(2000) }),
    handler: ({ db, actor, params, input }) => decideResponse(db, actor, params.id!, input),
  }),
];
