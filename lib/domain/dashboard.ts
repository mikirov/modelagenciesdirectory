import "server-only";
import { and, count, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyProfiles, applications, financialReports, guardianApprovals, guardianRelationships, memberships, modelProfiles } from "@/lib/db/schema";
import { can, type Actor } from "@/lib/permissions/check";
import { savedAgencyIds } from "./agencies";
import { myRelationships } from "./relationships";
import { amendmentRequired, myReviews, reviewExtras, reviewsAbout, speaksForTarget, targetName, type ReviewRow } from "./reviews";
import type { MemberRole } from "./constants";
import type { Settings } from "./settings";

export interface CurrencyTotal { currency: string; received: string; outstanding: string; reports: number }

/**
 * One line per currency, never added together. Postgres adds exact decimals and
 * they stay text from there on. Drafts, and reports that were not accepted, are left out.
 */
export async function reportTotals(db: Db, userId: string): Promise<CurrencyTotal[]> {
  return db.select({
    currency: financialReports.currency, reports: count(),
    received: sql<string>`sum(${financialReports.receivedAmount})::text`, outstanding: sql<string>`sum(${financialReports.outstandingAmount})::text`,
  }).from(financialReports).where(and(eq(financialReports.userId, userId), notInArray(financialReports.status, ["draft", "rejected"]))).groupBy(financialReports.currency).orderBy(financialReports.currency);
}

/** Reviews this person may answer before they are published. Covers their agencies, their own profile and, for a guardian, the young member's. */
export async function repliesWaiting(db: Db, actor: Actor, wardModelIds: string[] = []): Promise<ReviewRow[]> {
  const open = (await reviewsAbout(db, actor, wardModelIds)).filter((review) => review.status === "right_of_reply" && review.replyDeadline && review.replyDeadline > new Date());
  const waiting: ReviewRow[] = [];
  for (const review of open) {
    if ((await speaksForTarget(db, actor, review)) !== "yes") continue;
    const { responses } = await reviewExtras(db, review);
    if (responses.every((response) => response.status === "rejected")) waiting.push(review);
  }
  return waiting.sort((a, b) => a.replyDeadline!.getTime() - b.replyDeadline!.getTime());
}

export async function pendingApprovals(db: Db, guardianUserId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(guardianApprovals).innerJoin(guardianRelationships, eq(guardianRelationships.id, guardianApprovals.guardianRelationshipId))
    .where(and(eq(guardianRelationships.guardianUserId, guardianUserId), eq(guardianRelationships.status, "verified"), eq(guardianApprovals.status, "pending")));
  return row?.n ?? 0;
}

export type Step =
  | { key: "approvals"; href: string; count: number }
  | { key: "replies"; href: string; count: number; until: Date }
  | { key: "payment" | "applicationInfo" | "claim" | "agencyLogo" | "profileText" | "profileHidden" | "search" | "findModels" | "relationship" | "report"; href: string }
  | { key: "amend" | "evidence" | "review"; href: string; name: string };

const MOST_STEPS = 5;

/**
 * What to do next, most urgent first: what others wait for, then what has a
 * consequence, then first steps. Every step is limited to what the role may do,
 * so a freelance model is never pointed to writing reviews or reports.
 */
export async function nextSteps(db: Db, actor: Actor, settings: Settings, wardModelIds: string[] = []): Promise<Step[]> {
  const steps: Step[] = [];
  const writes = can(actor, "review_agency", settings) || can(actor, "review_model", settings);
  const [approvals, replies, forms, paid, relationships, reviews, saved, agencies, profile] = await Promise.all([
    pendingApprovals(db, actor.userId), repliesWaiting(db, actor, wardModelIds),
    db.select({ role: applications.role }).from(applications).where(and(eq(applications.userId, actor.userId), eq(applications.status, "info_requested"))),
    db.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.userId, actor.userId), eq(memberships.status, "past_due"))).limit(1),
    writes ? myRelationships(db, actor.userId) : [],
    writes ? myReviews(db, actor.userId) : [],
    savedAgencyIds(db, actor.userId),
    actor.agencyIds.length ? db.select({ logo: agencyProfiles.logoFileId }).from(agencyProfiles).where(inArray(agencyProfiles.id, actor.agencyIds)) : [],
    actor.modelProfileId ? db.select({ bio: modelProfiles.bio, visibility: modelProfiles.visibility }).from(modelProfiles).where(eq(modelProfiles.id, actor.modelProfileId)) : [],
  ]);

  if (approvals) steps.push({ key: "approvals", href: "/app/guardian", count: approvals });
  if (replies.length) steps.push({ key: "replies", href: "/app/reviews?view=about", count: replies.length, until: replies[0]!.replyDeadline! });
  if (paid.length) steps.push({ key: "payment", href: "/app/membership" });
  for (const form of forms) steps.push({ key: "applicationInfo", href: `/app/apply/${form.role}` });
  for (const review of reviews.filter((row) => row.status === "restricted")) {
    if (await amendmentRequired(db, review)) steps.push({ key: "amend", href: `/app/reviews/${review.type}/${review.id}/amend`, name: await targetName(db, review) });
  }
  for (const row of relationships.filter((item) => item.status === "info_requested")) steps.push({ key: "evidence", href: "/app/relationships", name: row.targetName });
  if (actor.agencyIds.length === 0 && can(actor, "claim_agency", settings)) steps.push({ key: "claim", href: "/app/organisation" });
  for (const row of relationships.filter((item) => item.status === "verified" && !item.hasReview).slice(0, 2)) steps.push({ key: "review", href: `/app/reviews/new?relationship=${row.id}`, name: row.targetName });

  if (agencies.some((agency) => agency.logo === null)) steps.push({ key: "agencyLogo", href: "/app/organisation" });
  if (profile[0] && !profile[0].bio) steps.push({ key: "profileText", href: "/app/profile" });
  // For members under 18 this is the guardian's decision.
  if (profile[0]?.visibility === "private" && !actor.isMinor) steps.push({ key: "profileHidden", href: "/app/profile" });
  if (saved.length === 0 && can(actor, "save_and_compare", settings)) steps.push({ key: "search", href: "/app/agencies" });
  if (writes && relationships.length === 0) steps.push(can(actor, "review_agency", settings) ? { key: "relationship", href: "/app/relationships" } : { key: "findModels", href: "/app/models" });
  if (can(actor, "submit_report", settings) && (await hasNoReports(db, actor.userId))) steps.push({ key: "report", href: "/app/reports" });
  return steps.slice(0, MOST_STEPS);
}

async function hasNoReports(db: Db, userId: string): Promise<boolean> {
  const [row] = await db.select({ id: financialReports.id }).from(financialReports).where(eq(financialReports.userId, userId)).limit(1);
  return !row;
}

/** The parts of the home page, by role, in the order that matters most to that role (specification section 9). */
export type Section = "steps" | "totals" | "reviews" | "relationships" | "agency" | "saved" | "recent" | "notices" | "membership" | "privacy";
export const LAYOUTS: Record<MemberRole, Section[]> = {
  freelance_model: ["steps", "saved", "recent", "notices", "membership", "privacy"],
  represented_model: ["steps", "totals", "reviews", "notices", "saved", "recent", "membership"],
  mother_agency: ["steps", "saved", "reviews", "agency", "notices", "recent", "membership"],
  local_agency: ["steps", "agency", "reviews", "notices", "saved", "membership"],
  photographer: ["steps", "reviews", "relationships", "notices", "membership"],
  brand_client: ["steps", "reviews", "relationships", "notices", "membership"],
};

/** Someone with several account types gets each part once, led by the first type that is active. */
export const layoutFor = (roles: MemberRole[]): Section[] => [...new Set(roles.flatMap((role) => LAYOUTS[role]))];
