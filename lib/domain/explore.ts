import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyProfiles } from "@/lib/db/schema";
import { can, canStaff, type Actor } from "@/lib/permissions/check";
import { hiddenFrom } from "./blocks";
import { shuffledAgencyReviews, type AgencyReview } from "./published-reviews";
import type { Settings } from "./settings";

export const EXPLORE_PAGE_SIZE = 10;
export const EXPLORE_SAMPLE_SIZE = 3;
const EXPLORE_AGENCIES = 6;

export type ExploreAccess = "full" | "sample" | "locked";

export function exploreAccess(actor: Actor, settings: Settings): ExploreAccess {
  if (can(actor, "read_agency_reviews", settings) || canStaff(actor, "moderation")) return "full";
  const approved = actor.roles.length > 0 && actor.emailVerified && !actor.suspended;
  const paused = actor.isMinor && !actor.guardianRelationshipId;
  return approved && !paused ? "sample" : "locked";
}

export interface Explore {
  access: ExploreAccess;
  reviews: AgencyReview[];
  total: number;
  lockedCount: number;
  page: number;
  pageCount: number;
  seed: string;
  agencies: Array<{ slug: string; name: string; city: string; country: string }>;
}

export async function explore(db: Db, actor: Actor, settings: Settings, wanted: { seed?: string; page?: number } = {}): Promise<Explore> {
  const access = exploreAccess(actor, settings);
  const { agencyIds: hiddenAgencyIds } = await hiddenFrom(db, actor);
  const visitSeed = wanted.seed && /^[0-9a-f]{8}$/.test(wanted.seed) ? wanted.seed : randomUUID().slice(0, 8);
  const page = access === "full" ? (wanted.page ?? 1) : 1;
  const limit = { full: EXPLORE_PAGE_SIZE, sample: EXPLORE_SAMPLE_SIZE, locked: 0 }[access];
  // The sample is fixed per person. With a new order on each visit, reloading would reveal every review.
  const reviewSeed = access === "full" ? visitSeed : actor.userId;
  const [{ rows, total }, agencies] = await Promise.all([
    shuffledAgencyReviews(db, { seed: reviewSeed, limit, offset: (page - 1) * limit, hiddenAgencyIds }),
    db.select({ slug: agencyProfiles.slug, name: agencyProfiles.name, city: agencyProfiles.city, country: agencyProfiles.country }).from(agencyProfiles)
      .where(and(eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt), notInArray(agencyProfiles.id, hiddenAgencyIds)))
      .orderBy(sql`md5(${agencyProfiles.id}::text || ${visitSeed}::text)`, asc(agencyProfiles.id)).limit(EXPLORE_AGENCIES),
  ]);
  return {
    access, reviews: rows, total, page, seed: visitSeed, agencies,
    lockedCount: access === "full" ? 0 : total - rows.length,
    pageCount: access === "full" ? Math.max(1, Math.ceil(total / EXPLORE_PAGE_SIZE)) : 1,
  };
}
