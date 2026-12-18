import "server-only";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyReviews, brandReviews, modelReviews, photographerReviews, reviewScores } from "@/lib/db/schema";
import { AGENCY_DIMENSIONS, BRAND_DIMENSIONS, COUNTED_REVIEW_STATUSES, DIMENSIONS_BY_TARGET, MODEL_DIMENSIONS, PHOTOGRAPHER_DIMENSIONS, type ReviewTargetType } from "./constants";

/**
 * Public averages. Rules (explained to members on the trust page):
 * - only published reviews count, including ones under dispute until decided;
 * - every review weighs the same, whoever wrote it and whoever pays;
 * - averages appear only from a minimum number of reviews.
 * This module deliberately has no access to billing data. A test enforces it.
 */
export interface Reputation {
  count: number;
  average: number | null;
  categories: Array<{ dimension: string; average: number | null }>;
}

export const emptyReputation = (type: ReviewTargetType): Reputation => ({
  count: 0, average: null, categories: DIMENSIONS_BY_TARGET[type].map((dimension) => ({ dimension, average: null })),
});

export function summarise(type: ReviewTargetType, reviewCount: number, rows: Array<{ dimension: string; average: number }>, minimum: number): Reputation {
  const shown = reviewCount >= minimum;
  const base = emptyReputation(type);
  const categories = base.categories.map(({ dimension }) => ({ dimension, average: shown ? (rows.find((row) => row.dimension === dimension)?.average ?? null) : null }));
  const values = categories.flatMap((category) => (category.average === null ? [] : [category.average]));
  return { count: reviewCount, average: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null, categories };
}

const TABLES = {
  agency: { reviews: agencyReviews, target: agencyReviews.agencyId, score: reviewScores.agencyReviewId, dimensions: AGENCY_DIMENSIONS },
  model: { reviews: modelReviews, target: modelReviews.modelId, score: reviewScores.modelReviewId, dimensions: MODEL_DIMENSIONS },
  photographer: { reviews: photographerReviews, target: photographerReviews.photographerId, score: reviewScores.photographerReviewId, dimensions: PHOTOGRAPHER_DIMENSIONS },
  brand: { reviews: brandReviews, target: brandReviews.brandId, score: reviewScores.brandReviewId, dimensions: BRAND_DIMENSIONS },
} as const;

export async function reputationOf(db: Db, type: ReviewTargetType, ids: string[], minimum: number): Promise<Map<string, Reputation>> {
  if (ids.length === 0) return new Map();
  const config = TABLES[type];
  const where = and(inArray(config.target, ids), inArray(config.reviews.status, [...COUNTED_REVIEW_STATUSES]));
  const [counts, scores] = await Promise.all([
    db.select({ id: config.target, n: count() }).from(config.reviews).where(where).groupBy(config.target),
    db.select({ id: config.target, dimension: reviewScores.dimension, average: sql<number>`avg(${reviewScores.score})::float8` })
      .from(config.reviews).innerJoin(reviewScores, eq(config.score, config.reviews.id)).where(where).groupBy(config.target, reviewScores.dimension),
  ]);
  return new Map(ids.map((id) => [id, summarise(type, counts.find((row) => row.id === id)?.n ?? 0, scores.filter((row) => row.id === id), minimum)]));
}
