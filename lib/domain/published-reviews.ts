import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyReviews, modelReviews, professionalRelationships, reviewResponses, reviewScores } from "@/lib/db/schema";
import { COUNTED_REVIEW_STATUSES, type MemberRole, type RelationshipKind } from "./constants";

/** A published review as readers see it. The reviewer is described, never named. */
export interface PublishedReview {
  id: string; title: string; body: string; status: string; version: number; publishedAt: Date | null; reviewerRole: MemberRole; kind: RelationshipKind;
  startedOn: string; endedOn: string | null; scores: Array<{ dimension: string; score: number }>; response: string | null;
}

export async function publishedReviews(db: Db, type: "agency" | "model", targetId: string, limit = 50): Promise<PublishedReview[]> {
  const table = type === "agency" ? agencyReviews : modelReviews;
  const target = type === "agency" ? agencyReviews.agencyId : modelReviews.modelId;
  const scoreLink = type === "agency" ? reviewScores.agencyReviewId : reviewScores.modelReviewId;
  const responseLink = type === "agency" ? reviewResponses.agencyReviewId : reviewResponses.modelReviewId;
  const rows = await db.select({
    id: table.id, title: table.title, body: table.body, status: table.status, version: table.version, publishedAt: table.publishedAt, reviewerRole: table.reviewerRole,
    kind: professionalRelationships.kind, startedOn: professionalRelationships.startedOn, endedOn: professionalRelationships.endedOn,
  }).from(table).innerJoin(professionalRelationships, eq(professionalRelationships.id, table.relationshipId))
    .where(and(eq(target, targetId), inArray(table.status, [...COUNTED_REVIEW_STATUSES]))).orderBy(desc(table.publishedAt)).limit(limit);
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [scores, responses] = await Promise.all([
    db.select({ reviewId: scoreLink, dimension: reviewScores.dimension, score: reviewScores.score }).from(reviewScores).where(inArray(scoreLink, ids)),
    db.select({ reviewId: responseLink, body: reviewResponses.body }).from(reviewResponses).where(and(inArray(responseLink, ids), eq(reviewResponses.status, "published"))),
  ]);
  return rows.map((row) => ({
    ...row,
    reviewerRole: row.reviewerRole as PublishedReview["reviewerRole"],
    scores: scores.filter((score) => score.reviewId === row.id).map(({ dimension, score }) => ({ dimension, score })),
    response: responses.find((response) => response.reviewId === row.id)?.body ?? null,
  }));
}
