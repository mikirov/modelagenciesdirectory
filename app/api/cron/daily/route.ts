import { createHash, timingSafeEqual } from "node:crypto";
import type { DailyDto } from "@/lib/api/dto";
import { getDb } from "@/lib/db";
import { runDaily } from "@/lib/domain/daily";

/** Leaves time for a long queue of reviews and memberships. */
export const maxDuration = 300;

/** Hashing first gives both sides the same length, so the comparison reveals nothing about the secret. */
function isAllowed(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  // Also refuses the placeholder from .env.example.
  if (!secret || secret.length < 16) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}

/** Called once a day by the scheduler in vercel.json. Answers with counts only. */
export async function GET(request: Request) {
  if (!isAllowed(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const counts: DailyDto = await runDaily(getDb());
  // A failed step turns the run red in the scheduler's log, although the rest was done.
  return Response.json(counts, { status: counts.failed ? 500 : 200 });
}
