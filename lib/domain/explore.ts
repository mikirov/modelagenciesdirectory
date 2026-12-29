import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyProfiles, agencyReviews, reviewResponses } from "@/lib/db/schema";
import { can, canStaff, type Actor } from "@/lib/permissions/check";
import { hiddenFrom } from "./blocks";
import { COUNTED_REVIEW_STATUSES } from "./constants";
import { countryName } from "./countries";
import { reputationOf } from "./reputation";
import type { Settings } from "./settings";

export const EXPLORE_SAMPLE_SIZE = 3;
const EXPLORE_CITIES = 8;

export type ExploreAccess = "full" | "sample" | "locked";

export function exploreAccess(actor: Actor, settings: Settings): ExploreAccess {
  if (can(actor, "read_agency_reviews", settings) || canStaff(actor, "moderation")) return "full";
  const approved = actor.roles.length > 0 && actor.emailVerified && !actor.suspended;
  const paused = actor.isMinor && !actor.guardianRelationshipId;
  return approved && !paused ? "sample" : "locked";
}

export interface ExploreFilter { q?: string; country?: string; city?: string }

export interface ExploreAgency {
  id: string; slug: string; name: string; city: string; country: string;
  reviewCount: number; average: number | null;
  review: { title: string; body: string; disputed: boolean; response: string | null } | null;
}

export interface Explore {
  access: ExploreAccess;
  countries: Array<{ country: string; agencies: ExploreAgency[] }>;
  total: number;
  shown: number;
  lockedCount: number;
  cities: Array<{ city: string; count: number }>;
  countryOptions: string[];
}

export async function explore(db: Db, actor: Actor, settings: Settings, filter: ExploreFilter = {}, visitSeed: string = randomUUID()): Promise<Explore> {
  const access = exploreAccess(actor, settings);
  const { agencyIds: hidden } = await hiddenFrom(db, actor);
  const listed = await db.select({ id: agencyProfiles.id, slug: agencyProfiles.slug, name: agencyProfiles.name, city: agencyProfiles.city, country: agencyProfiles.country })
    .from(agencyProfiles).where(and(eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt), notInArray(agencyProfiles.id, hidden)));
  const reputation = await reputationOf(db, "agency", listed.map((agency) => agency.id), settings["reputation.minimum_reviews"]);

  // The sample ignores filters and is fixed per person, so that searching or reloading cannot reveal more.
  const seed = access === "full" ? visitSeed : actor.userId;
  const rank = (value: string) => createHash("sha256").update(`${seed}:${value}`).digest("hex");
  const ranked = listed
    .filter(access === "full" ? matching(filter) : () => true)
    .map((agency) => ({ ...agency, reviewCount: reputation.get(agency.id)?.count ?? 0, average: reputation.get(agency.id)?.average ?? null }))
    .map((agency) => ({ agency, key: `${agency.reviewCount > 0 ? 0 : 1}${rank(agency.id)}` }))
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((entry) => entry.agency);
  const visible = access === "full" ? ranked : access === "sample" ? ranked.slice(0, EXPLORE_SAMPLE_SIZE) : [];

  const reviews = await oneReviewEach(db, visible.filter((agency) => agency.reviewCount > 0).map((agency) => agency.id), seed);
  const countries = new Map<string, ExploreAgency[]>();
  for (const agency of visible) countries.set(agency.country, [...(countries.get(agency.country) ?? []), { ...agency, review: reviews.get(agency.id) ?? null }]);

  return {
    access,
    countries: [...countries].map(([country, agencies]) => ({ country, agencies })),
    total: ranked.length,
    shown: visible.length,
    lockedCount: ranked.length - visible.length,
    cities: busiestCities(listed.map((agency) => agency.city)),
    countryOptions: [...new Set(listed.map((agency) => agency.country))].sort((a, b) => countryName(a).localeCompare(countryName(b))),
  };
}

function matching({ q, country, city }: ExploreFilter) {
  const wanted = q?.trim().toLowerCase();
  return (agency: { name: string; city: string; country: string }) =>
    (!country || agency.country === country) &&
    (!city || agency.city === city) &&
    (!wanted || [agency.name, agency.city, countryName(agency.country)].some((text) => text.toLowerCase().includes(wanted)));
}

function busiestCities(cities: string[]) {
  const counts = new Map<string, number>();
  for (const city of cities) if (city) counts.set(city, (counts.get(city) ?? 0) + 1);
  return [...counts].map(([city, count]) => ({ city, count })).sort((a, b) => b.count - a.count || a.city.localeCompare(b.city)).slice(0, EXPLORE_CITIES);
}

async function oneReviewEach(db: Db, agencyIds: string[], seed: string) {
  if (agencyIds.length === 0) return new Map<string, NonNullable<ExploreAgency["review"]>>();
  const rows = await db.selectDistinctOn([agencyReviews.agencyId], { id: agencyReviews.id, agencyId: agencyReviews.agencyId, title: agencyReviews.title, body: agencyReviews.body, status: agencyReviews.status })
    .from(agencyReviews).where(and(inArray(agencyReviews.agencyId, agencyIds), inArray(agencyReviews.status, [...COUNTED_REVIEW_STATUSES])))
    .orderBy(agencyReviews.agencyId, sql`md5(${agencyReviews.id}::text || ${seed}::text)`);
  const responses = await db.select({ reviewId: reviewResponses.agencyReviewId, body: reviewResponses.body }).from(reviewResponses)
    .where(and(inArray(reviewResponses.agencyReviewId, rows.map((row) => row.id)), eq(reviewResponses.status, "published")));
  return new Map(rows.map((row) => [row.agencyId, {
    title: row.title, body: row.body, disputed: row.status === "disputed",
    response: responses.find((response) => response.reviewId === row.id)?.body ?? null,
  }]));
}
