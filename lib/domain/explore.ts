import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, notInArray, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyProfiles, agencyReviews, brandClientProfiles, brandReviews, modelProfiles, modelReviews, photographerProfiles, photographerReviews, reviewResponses, reviewScores } from "@/lib/db/schema";
import { can, canStaff, type Actor } from "@/lib/permissions/check";
import type { Capability } from "@/lib/permissions/matrix";
import { hiddenFrom } from "./blocks";
import { listedBrand } from "./brands";
import { COUNTED_REVIEW_STATUSES, REVIEW_TARGET_TYPES, type ReviewTargetType } from "./constants";
import { countryName } from "./countries";
import { listedModel, modelReviewsVisible } from "./models";
import { listedPhotographer } from "./photographers";
import type { Settings } from "./settings";

export const EXPLORE_SAMPLE_SIZE = 3;
export const EXPLORE_PAGE_SIZE = 20;
const EXPLORE_CITIES = 8;

export type ExploreAccess = "full" | "sample" | "locked";

export function exploreAccess(actor: Actor, settings: Settings): ExploreAccess {
  if (can(actor, "read_agency_reviews", settings) || canStaff(actor, "moderation")) return "full";
  const approved = actor.roles.length > 0 && actor.emailVerified && !actor.suspended;
  const paused = actor.isMinor && !actor.guardianRelationshipId;
  return approved && !paused ? "sample" : "locked";
}

const READING: Record<ReviewTargetType, Capability> = { agency: "read_agency_reviews", model: "browse_models", photographer: "browse_photographers", brand: "browse_brands" };

export function exploreTypes(actor: Actor, settings: Settings): ReviewTargetType[] {
  const staff = canStaff(actor, "moderation");
  return REVIEW_TARGET_TYPES.filter((type) => staff || ((type !== "model" || modelReviewsVisible(settings)) && (exploreAccess(actor, settings) !== "full" || can(actor, READING[type], settings))));
}

export interface ExploreFilter { q?: string; type?: string; country?: string; city?: string }

interface Subject { id: string; type: ReviewTargetType; href: string; name: string; city: string; country: string }

export interface ExploreReview {
  id: string; subject: Subject; title: string; body: string; score: number | null; disputed: boolean; response: string | null;
}

export interface Explore {
  access: ExploreAccess;
  reviews: ExploreReview[];
  total: number;
  matching: number;
  lockedCount: number;
  seed: string;
  types: ReviewTargetType[];
  cities: Array<{ city: string; count: number }>;
  countryOptions: string[];
}

interface Hidden { agencyIds: string[]; userIds: string[] }

const SOURCES = {
  agency: {
    reviews: agencyReviews, score: reviewScores.agencyReviewId, response: reviewResponses.agencyReviewId,
    listing: (db: Db, hidden: Hidden) => db.select({ id: agencyReviews.id, subjectId: agencyProfiles.id, path: agencyProfiles.slug, name: agencyProfiles.name, city: agencyProfiles.city, country: agencyProfiles.country })
      .from(agencyReviews).innerJoin(agencyProfiles, eq(agencyProfiles.id, agencyReviews.agencyId))
      .where(and(counted(agencyReviews.status), eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt), notInArray(agencyProfiles.id, hidden.agencyIds))),
    href: (path: string) => `/agencies/${path}`,
  },
  model: {
    reviews: modelReviews, score: reviewScores.modelReviewId, response: reviewResponses.modelReviewId,
    listing: (db: Db, hidden: Hidden) => db.select({ id: modelReviews.id, subjectId: modelProfiles.id, path: modelProfiles.slug, name: modelProfiles.professionalName, city: sql<string | null>`case when ${modelProfiles.showCity} then ${modelProfiles.city} end`, country: modelProfiles.country })
      .from(modelReviews).innerJoin(modelProfiles, eq(modelProfiles.id, modelReviews.modelId))
      .where(and(counted(modelReviews.status), listedModel, notInArray(modelProfiles.userId, hidden.userIds))),
    href: (path: string) => `/app/models/${path}`,
  },
  photographer: {
    reviews: photographerReviews, score: reviewScores.photographerReviewId, response: reviewResponses.photographerReviewId,
    listing: (db: Db, hidden: Hidden) => db.select({ id: photographerReviews.id, subjectId: photographerProfiles.userId, path: photographerProfiles.userId, name: photographerProfiles.professionalName, city: photographerProfiles.city, country: photographerProfiles.country })
      .from(photographerReviews).innerJoin(photographerProfiles, eq(photographerProfiles.userId, photographerReviews.photographerId))
      .where(and(counted(photographerReviews.status), listedPhotographer, notInArray(photographerProfiles.userId, hidden.userIds))),
    href: (path: string) => `/app/photographers/${path}`,
  },
  brand: {
    reviews: brandReviews, score: reviewScores.brandReviewId, response: reviewResponses.brandReviewId,
    listing: (db: Db, hidden: Hidden) => db.select({ id: brandReviews.id, subjectId: brandClientProfiles.userId, path: brandClientProfiles.userId, name: brandClientProfiles.companyName, city: sql<string | null>`null`, country: brandClientProfiles.country })
      .from(brandReviews).innerJoin(brandClientProfiles, eq(brandClientProfiles.userId, brandReviews.brandId))
      .where(and(counted(brandReviews.status), listedBrand, notInArray(brandClientProfiles.userId, hidden.userIds))),
    href: (path: string) => `/app/brands/${path}`,
  },
} as const;

function counted(status: (typeof agencyReviews)["status"] | (typeof modelReviews)["status"] | (typeof photographerReviews)["status"] | (typeof brandReviews)["status"]): SQL {
  return inArray(status, [...COUNTED_REVIEW_STATUSES]);
}

export async function explore(db: Db, actor: Actor, settings: Settings, filter: ExploreFilter = {}, options: { seed?: string; limit?: number } = {}): Promise<Explore> {
  const access = exploreAccess(actor, settings);
  const types = exploreTypes(actor, settings);
  const hidden = await hiddenFrom(db, actor);
  const listed = (await Promise.all(types.map(async (type) => (await SOURCES[type].listing(db, hidden)).map(({ id, subjectId, path, name, city, country }) => ({
    id, subject: { id: subjectId, type, href: SOURCES[type].href(path), name, city: city ?? "", country },
  }))))).flat();

  // The sample ignores filters and is fixed per person, so that searching or reloading cannot reveal more.
  const seed = access === "full" ? options.seed || randomUUID().slice(0, 8) : actor.userId;
  const rank = (value: string) => createHash("sha256").update(`${seed}:${value}`).digest("hex");
  const ranked = listed.filter((entry) => access !== "full" || matches(entry.subject, filter))
    .map((entry) => ({ entry, key: rank(entry.id) })).sort((a, b) => a.key.localeCompare(b.key)).map(({ entry }) => entry);
  const visible = access === "full" ? ranked.slice(0, options.limit ?? EXPLORE_PAGE_SIZE) : access === "sample" ? ranked.slice(0, EXPLORE_SAMPLE_SIZE) : [];

  return {
    access,
    reviews: await withText(db, visible),
    total: listed.length,
    matching: ranked.length,
    lockedCount: access === "full" ? 0 : listed.length - visible.length,
    seed,
    types,
    cities: busiestCities(listed.map((entry) => entry.subject)),
    countryOptions: [...new Set(listed.map((entry) => entry.subject.country))].sort((a, b) => countryName(a).localeCompare(countryName(b))),
  };
}

function matches(subject: Subject, { q, type, country, city }: ExploreFilter) {
  const wanted = q?.trim().toLowerCase();
  return (!type || subject.type === type) && (!country || subject.country === country) && (!city || subject.city === city) &&
    (!wanted || [subject.name, subject.city, countryName(subject.country)].some((text) => text.toLowerCase().includes(wanted)));
}

function busiestCities(subjects: Subject[]) {
  const counts = new Map<string, number>();
  for (const { city } of new Map(subjects.map((subject) => [subject.id, subject])).values()) if (city) counts.set(city, (counts.get(city) ?? 0) + 1);
  return [...counts].map(([city, count]) => ({ city, count })).sort((a, b) => b.count - a.count || a.city.localeCompare(b.city)).slice(0, EXPLORE_CITIES);
}

async function withText(db: Db, entries: Array<{ id: string; subject: Subject }>): Promise<ExploreReview[]> {
  const texts = new Map<string, Omit<ExploreReview, "id" | "subject">>();
  await Promise.all(REVIEW_TARGET_TYPES.map(async (type) => {
    const ids = entries.filter((entry) => entry.subject.type === type).map((entry) => entry.id);
    if (ids.length === 0) return;
    const source = SOURCES[type];
    const [rows, scores, responses] = await Promise.all([
      db.select({ id: source.reviews.id, title: source.reviews.title, body: source.reviews.body, status: source.reviews.status }).from(source.reviews).where(inArray(source.reviews.id, ids)),
      db.select({ reviewId: source.score, average: sql<number>`avg(${reviewScores.score})::float8` }).from(reviewScores).where(inArray(source.score, ids)).groupBy(source.score),
      db.select({ reviewId: source.response, body: reviewResponses.body }).from(reviewResponses).where(and(inArray(source.response, ids), eq(reviewResponses.status, "published"))),
    ]);
    for (const row of rows) texts.set(row.id, {
      title: row.title, body: row.body, disputed: row.status === "disputed",
      score: scores.find((score) => score.reviewId === row.id)?.average ?? null,
      response: responses.find((response) => response.reviewId === row.id)?.body ?? null,
    });
  }));
  return entries.map((entry) => ({ ...entry, ...texts.get(entry.id)! }));
}

/** For visitors who are not signed in. Only a number leaves the server: no names, places, scores or text. */
export async function lockedReviewCount(db: Db, settings: Settings): Promise<number> {
  const types = REVIEW_TARGET_TYPES.filter((type) => type !== "model" || modelReviewsVisible(settings));
  const listings = await Promise.all(types.map((type) => SOURCES[type].listing(db, { agencyIds: [], userIds: [] })));
  return listings.reduce((sum, rows) => sum + rows.length, 0);
}
