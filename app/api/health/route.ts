import type { HealthDto } from "@/lib/api/dto";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

/** For uptime monitoring. Says only whether the database answers. */
export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ status: "ok" } satisfies HealthDto);
  } catch {
    return Response.json({ status: "unavailable" } satisfies HealthDto, { status: 503 });
  }
}
