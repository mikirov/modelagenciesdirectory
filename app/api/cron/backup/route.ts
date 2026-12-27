import postgres from "postgres";
import { alertTeam, errorKind } from "@/lib/alerts";
import { runBackup } from "@/lib/backup/run";
import { backupStore } from "@/lib/backup/store";
import { isScheduler } from "@/lib/cron";
import { databaseSsl } from "@/lib/db/ssl";
import { requireEnv } from "@/lib/env";

export const maxDuration = 300;

/** Called once a night by the scheduler in vercel.json. */
export async function GET(request: Request) {
  if (!isScheduler(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!process.env.BACKUP_ENCRYPTION_KEY) return Response.json({ skipped: "not_configured" });
  const url = requireEnv("DATABASE_URL");
  const sql = postgres(url, { ...databaseSsl(url), max: 1, connect_timeout: 20 });
  try {
    return Response.json(await runBackup(sql, backupStore()));
  } catch (error) {
    await alertTeam("nightly backup", errorKind(error));
    console.error("[backup] failed:", errorKind(error));
    return Response.json({ error: "failed" }, { status: 500 });
  } finally {
    await sql.end({ timeout: 5 });
  }
}
