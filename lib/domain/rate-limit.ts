import "server-only";
import { and, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";
import { DomainError } from "./errors";

/** Fixed window kept in Postgres, so the limit holds across every server instance. */
export async function limitRate(db: Db, key: string, max: number, windowSeconds: number): Promise<void> {
  const resetAt = new Date(Date.now() + windowSeconds * 1000);
  const [row] = await db
    .insert(rateLimits)
    .values({ key, count: 1, resetAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetAt} <= now() then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${rateLimits.resetAt} <= now() then excluded.reset_at else ${rateLimits.resetAt} end`,
      },
    })
    .returning({ count: rateLimits.count });
  if (row && row.count > max) throw new DomainError("rate_limited");
}

/** Takes back one count, for limits that only count failures. */
export async function giveBack(db: Db, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await db.update(rateLimits).set({ count: sql`${rateLimits.count} - 1` }).where(and(inArray(rateLimits.key, keys), gt(rateLimits.count, 0)));
}
