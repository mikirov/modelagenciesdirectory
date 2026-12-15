import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

/** For uptime monitoring. Says only whether the database answers. */
export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
