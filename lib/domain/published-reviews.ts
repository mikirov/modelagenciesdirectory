import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyProfiles, agencyReviewAnswers, agencyReviews, brandReviews, modelReviews, photographerReviews, professionalRelationships, reviewResponses, reviewScores } from "@/lib/db/schema";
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
  return withDetails(db, type, rows);
}

export interface AgencyReview extends PublishedReview {
  agency: { slug: string; name: string; city: string; country: string };
}

/** Published reviews of all listed agencies, in an order that depends only on the seed. */
export async function shuffledAgencyReviews(db: Db, options: { seed: string; limit: number; offset: number; hiddenAgencyIds: string[] }): Promise<{ rows: AgencyReview[]; total: number }> {
  const where = and(
    inArray(agencyReviews.status, [...COUNTED_REVIEW_STATUSES]), eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt),
    notInArray(agencyProfiles.id, options.hiddenAgencyIds),
  );
  const [rows, [total]] = await Promise.all([
    options.limit === 0 ? [] : db.select({
      id: agencyReviews.id, title: agencyReviews.title, body: agencyReviews.body, status: agencyReviews.status, version: agencyReviews.version,
      publishedAt: agencyReviews.publishedAt, reviewerRole: agencyReviews.reviewerRole,
      kind: professionalRelationships.kind, startedOn: professionalRelationships.startedOn, endedOn: professionalRelationships.endedOn,
      agency: { slug: agencyProfiles.slug, name: agencyProfiles.name, city: agencyProfiles.city, country: agencyProfiles.country },
    }).from(agencyReviews)
      .innerJoin(professionalRelationships, eq(professionalRelationships.id, agencyReviews.relationshipId))
      .innerJoin(agencyProfiles, eq(agencyProfiles.id, agencyReviews.agencyId))
      .where(where).orderBy(sql`md5(${agencyReviews.id}::text || ${options.seed}::text)`, asc(agencyReviews.id)).limit(options.limit).offset(options.offset),
    db.select({ n: count() }).from(agencyReviews).innerJoin(agencyProfiles, eq(agencyProfiles.id, agencyReviews.agencyId)).where(where),
  ]);
  return { rows: await withDetails(db, "agency", rows), total: total?.n ?? 0 };
}

async function withDetails<T extends Omit<PublishedReview, "scores" | "answers" | "response" | "reviewerRole"> & { reviewerRole: string }>(db: Db, type: ReviewTargetType, rows: T[]) {
  if (rows.length === 0) return [];
  const config = TABLES[type];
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
