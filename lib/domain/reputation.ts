import "server-only";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyReviews, modelReviews, reviewScores } from "@/lib/db/schema";
import { AGENCY_DIMENSIONS, COUNTED_REVIEW_STATUSES, MODEL_DIMENSIONS } from "./constants";

/**
 * Public averages. Rules (explained to members on the trust page):
 * - only published reviews count, including ones under dispute until decided;
 * - every review weighs the same, whoever wrote it and whoever pays;
 * - averages appear only from a minimum number of reviews.
 * This module deliberately has no access to billing data. A test enforces it.
 */
export interface Reputation {
  count: number;
  /** null below the minimum number of reviews. */
  average: number | null;
  categories: Array<{ dimension: string; average: number | null }>;
}

export const emptyReputation = (type: "agency" | "model"): Reputation => ({
  count: 0, average: null, categories: (type === "agency" ? AGENCY_DIMENSIONS : MODEL_DIMENSIONS).map((dimension) => ({ dimension, average: null })),
});

/** Pure, so the arithmetic can be tested on its own. */
export function summarise(type: "agency" | "model", reviewCount: number, rows: Array<{ dimension: string; average: number }>, minimum: number): Reputation {
  const shown = reviewCount >= minimum;
  const base = emptyReputation(type);
  const categories = base.categories.map(({ dimension }) => ({ dimension, average: shown ? (rows.find((row) => row.dimension === dimension)?.average ?? null) : null }));
  const values = categories.flatMap((category) => (category.average === null ? [] : [category.average]));
  return { count: reviewCount, average: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null, categories };
}

export async function reputationOf(db: Db, type: "agency" | "model", ids: string[], minimum: number): Promise<Map<string, Reputation>> {
  if (ids.length === 0) return new Map();
  const reviews = type === "agency" ? agencyReviews : modelReviews;
  const target = type === "agency" ? agencyReviews.agencyId : modelReviews.modelId;
  const link = type === "agency" ? reviewScores.agencyReviewId : reviewScores.modelReviewId;
  const where = and(inArray(target, ids), inArray(reviews.status, [...COUNTED_REVIEW_STATUSES]));
  const [counts, scores] = await Promise.all([
    db.select({ id: target, n: count() }).from(reviews).where(where).groupBy(target),
    db.select({ id: target, dimension: reviewScores.dimension, average: sql<number>`avg(${reviewScores.score})::float8` })
      .from(reviews).innerJoin(reviewScores, eq(link, reviews.id)).where(where).groupBy(target, reviewScores.dimension),
  ]);
  return new Map(ids.map((id) => [id, summarise(type, counts.find((row) => row.id === id)?.n ?? 0, scores.filter((row) => row.id === id), minimum)]));
}
