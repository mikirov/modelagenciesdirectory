import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyReviewAnswers, agencyReviews, brandReviews, modelReviews, photographerReviews, professionalRelationships, reviewResponses, reviewScores } from "@/lib/db/schema";
import { COUNTED_REVIEW_STATUSES, type MemberRole, type RelationshipKind, type ReviewTargetType } from "./constants";

/** A published review as readers see it. The reviewer is described, never named. */
export interface PublishedReview {
  id: string; title: string; body: string; status: string; version: number; publishedAt: Date | null; reviewerRole: MemberRole; kind: RelationshipKind;
  startedOn: string; endedOn: string | null; scores: Array<{ dimension: string; score: number }>; answers: Array<{ question: string; answer: boolean }>; response: string | null;
}

const TABLES = {
  agency: { table: agencyReviews, target: agencyReviews.agencyId, score: reviewScores.agencyReviewId, response: reviewResponses.agencyReviewId },
  model: { table: modelReviews, target: modelReviews.modelId, score: reviewScores.modelReviewId, response: reviewResponses.modelReviewId },
  photographer: { table: photographerReviews, target: photographerReviews.photographerId, score: reviewScores.photographerReviewId, response: reviewResponses.photographerReviewId },
  brand: { table: brandReviews, target: brandReviews.brandId, score: reviewScores.brandReviewId, response: reviewResponses.brandReviewId },
} as const;

export async function publishedReviews(db: Db, type: ReviewTargetType, targetId: string, limit = 50): Promise<PublishedReview[]> {
  const config = TABLES[type];
  const rows = await db.select({
    id: config.table.id, title: config.table.title, body: config.table.body, status: config.table.status, version: config.table.version,
    publishedAt: config.table.publishedAt, reviewerRole: config.table.reviewerRole,
    kind: professionalRelationships.kind, startedOn: professionalRelationships.startedOn, endedOn: professionalRelationships.endedOn,
  }).from(config.table).innerJoin(professionalRelationships, eq(professionalRelationships.id, config.table.relationshipId))
    .where(and(eq(config.target, targetId), inArray(config.table.status, [...COUNTED_REVIEW_STATUSES]))).orderBy(desc(config.table.publishedAt)).limit(limit);
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [scores, responses, answers] = await Promise.all([
    db.select({ reviewId: config.score, dimension: reviewScores.dimension, score: reviewScores.score }).from(reviewScores).where(inArray(config.score, ids)),
    db.select({ reviewId: config.response, body: reviewResponses.body }).from(reviewResponses).where(and(inArray(config.response, ids), eq(reviewResponses.status, "published"))),
    type === "agency" ? db.select({ reviewId: agencyReviewAnswers.agencyReviewId, question: agencyReviewAnswers.question, answer: agencyReviewAnswers.answer }).from(agencyReviewAnswers).where(inArray(agencyReviewAnswers.agencyReviewId, ids)) : Promise.resolve([]),
  ]);
  return rows.map((row) => ({
    ...row,
    reviewerRole: row.reviewerRole as PublishedReview["reviewerRole"],
    scores: scores.filter((score) => score.reviewId === row.id).map(({ dimension, score }) => ({ dimension, score })),
    answers: (answers as Array<{ reviewId: string; question: string; answer: boolean }>).filter((answer) => answer.reviewId === row.id).map(({ question, answer }) => ({ question, answer })),
    response: responses.find((response) => response.reviewId === row.id)?.body ?? null,
  }));
}
