import "server-only";
import { and, count, eq, inArray, isNull, min, ne, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Db } from "@/lib/db";
import {
  abuseReports, agencyClaims, agencyReviews, applications, brandReviews, campaignRecords, dataRequests, financialReports, guardianRelationships, modelReviews, photographerReviews, professionalRelationships, profileClaims, reviewAppeals, reviewDisputes, reviewResponses, supportCases, verificationRecords,
} from "@/lib/db/schema";

export interface Waiting {
  count: number;
  oldest: Date | null;
}
export type Queue = "applications" | "verification" | "claims" | "relationships" | "reviews" | "cases" | "reports" | "abuse" | "support" | "privacy";

async function tally(db: Db, table: PgTable, since: PgColumn, where: SQL | undefined): Promise<Waiting> {
  const [row] = await db.select({ n: count(), oldest: min(since) }).from(table).where(where);
  return { count: row?.n ?? 0, oldest: (row?.oldest as Date | null | undefined) ?? null };
}

const QUEUES: Record<Queue, (db: Db) => Array<Promise<Waiting>>> = {
  applications: (db) => [tally(db, applications, applications.submittedAt, eq(applications.status, "submitted"))],
  // The same condition as the guardian checks page: a guardian who has not consented cannot be checked yet.
  verification: (db) => [tally(db, verificationRecords, verificationRecords.createdAt, and(
    eq(verificationRecords.kind, "guardian"), eq(verificationRecords.status, "pending"),
    inArray(verificationRecords.guardianRelationshipId, db.select({ id: guardianRelationships.id }).from(guardianRelationships).where(eq(guardianRelationships.status, "consented"))),
  ))],
  claims: (db) => [
    tally(db, agencyClaims, agencyClaims.createdAt, eq(agencyClaims.status, "pending")),
    tally(db, profileClaims, profileClaims.createdAt, eq(profileClaims.status, "pending")),
  ],
  relationships: (db) => [
    tally(db, professionalRelationships, professionalRelationships.createdAt, and(eq(professionalRelationships.status, "pending"), isNull(professionalRelationships.archivedAt))), tally(db, campaignRecords, campaignRecords.createdAt, eq(campaignRecords.status, "pending")),
  ],
  reviews: (db) => [
    tally(db, agencyReviews, agencyReviews.submittedAt, eq(agencyReviews.status, "submitted")), tally(db, modelReviews, modelReviews.submittedAt, eq(modelReviews.status, "submitted")),
    tally(db, photographerReviews, photographerReviews.submittedAt, eq(photographerReviews.status, "submitted")), tally(db, brandReviews, brandReviews.submittedAt, eq(brandReviews.status, "submitted")),
    tally(db, reviewResponses, reviewResponses.createdAt, eq(reviewResponses.status, "in_moderation")),
  ],
  cases: (db) => [tally(db, reviewDisputes, reviewDisputes.createdAt, ne(reviewDisputes.status, "decided")), tally(db, reviewAppeals, reviewAppeals.createdAt, ne(reviewAppeals.status, "decided"))],
  reports: (db) => [tally(db, financialReports, financialReports.submittedAt, inArray(financialReports.status, ["submitted", "amended", "disputed"]))],
  abuse: (db) => [tally(db, abuseReports, abuseReports.createdAt, ne(abuseReports.status, "closed"))],
  support: (db) => [tally(db, supportCases, supportCases.createdAt, ne(supportCases.status, "closed"))],
  privacy: (db) => [tally(db, dataRequests, dataRequests.createdAt, ne(dataRequests.status, "closed"))],
};

/** Counts only the queues asked for, so nobody learns how much waits in an area they cannot open. */
export async function waitingWork<K extends Queue>(db: Db, queues: K[]): Promise<Array<Waiting & { queue: K }>> {
  return Promise.all(queues.map(async (queue) => {
    const parts = await Promise.all(QUEUES[queue](db));
    const dates = parts.flatMap((part) => (part.oldest ? [part.oldest] : []));
    return { queue, count: parts.reduce((sum, part) => sum + part.count, 0), oldest: dates.length ? new Date(Math.min(...dates.map((date) => date.getTime()))) : null };
  }));
}
