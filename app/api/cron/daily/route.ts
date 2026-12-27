import type { DailyDto } from "@/lib/api/dto";
import { isScheduler } from "@/lib/cron";
import { getDb } from "@/lib/db";
import { runDaily } from "@/lib/domain/daily";

/** Leaves time for a long queue of reviews and memberships. */
export const maxDuration = 300;

/** Called once a day by the scheduler in vercel.json. Answers with counts only. */
export async function GET(request: Request) {
  if (!isScheduler(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const counts: DailyDto = await runDaily(getDb());
  // A failed step turns the run red in the scheduler's log, although the rest was done.
  return Response.json(counts, { status: counts.failed ? 500 : 200 });
}
