import "server-only";
import { and, eq, isNotNull, lt } from "drizzle-orm";
import type { Database } from "@/lib/db";
import { authRateLimits, guardianRelationships, rateLimits, sessions, verifications } from "@/lib/db/schema";
import { reconcileOverdue } from "./billing";
import { cleanErasedFiles } from "./erasure";
import { endFreeAccess } from "./free-passes";
import { releaseAdults } from "./guardians";
import { prepareAuditFile, recheckRefunds, recoverSales } from "./sales";
import { reconcileStorePurchases } from "./store-billing";
import { publishDue } from "./reviews";

const DAY = 86_400_000;

/** Names say what was done. Values are always counts, never records. */
const STEPS: Record<string, (db: Database) => Promise<number>> = {
  reviewsPublished: publishDue,
  freeAccessEnded: endFreeAccess,
  membershipsChecked: reconcileOverdue,
  storePurchasesChecked: reconcileStorePurchases,
  saleDocumentsChecked: recoverSales,
  saleRefundsChecked: recheckRefunds,
  auditFilesPrepared: (db) => prepareAuditFile(db),
  rateLimitsDeleted: async (db) => (await db.delete(rateLimits).where(lt(rateLimits.resetAt, new Date())).returning({ key: rateLimits.key })).length,
  // A phone's push token goes with its session.
  sessionsDeleted: async (db) => (await db.delete(sessions).where(lt(sessions.expiresAt, new Date())).returning({ id: sessions.id })).length,
  signInLimitsDeleted: async (db) => (await db.delete(authRateLimits).where(lt(authRateLimits.lastRequest, Date.now() - DAY)).returning({ id: authRateLimits.id })).length,
  verificationsDeleted: async (db) => (await db.delete(verifications).where(lt(verifications.expiresAt, new Date())).returning({ id: verifications.id })).length,
  // The invitation stays, so the applicant can send a new one. The old link stops working for good.
  invitationsExpired: async (db) =>
    (await db.update(guardianRelationships).set({ inviteTokenHash: null })
      .where(and(eq(guardianRelationships.status, "invited"), isNotNull(guardianRelationships.inviteTokenHash), lt(guardianRelationships.inviteExpiresAt, new Date()))).returning({ id: guardianRelationships.id })).length,
  guardiansEnded: releaseAdults,
  erasedFilesDeleted: cleanErasedFiles,
};

/** Each step stands alone: one that fails is counted and logged, and the others still run. */
export async function runDaily(db: Database, steps = STEPS): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  let failed = 0;
  for (const [name, step] of Object.entries(steps)) {
    try {
      counts[name] = await step(db);
    } catch (error) {
      failed += 1;
      // The message of a database error can quote a row, so only its kind is logged.
      console.error(`[daily] ${name} failed:`, error instanceof Error ? error.name : "unknown error");
    }
  }
  return { ...counts, failed };
}
