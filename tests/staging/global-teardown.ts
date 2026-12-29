import { rmSync } from "node:fs";
import postgres from "postgres";
import Stripe from "stripe";
import { databaseSsl } from "../../lib/db/ssl";
import { removeTestAccounts } from "../../scripts/staging-data";
import { BYPASS_STATE, readJson, runPrefix, SETTINGS_BACKUP, stagingDatabaseUrl } from "./target";

/** Settings the tests changed on the shared staging database go back to what they were. */
export default async function globalTeardown() {
  const backup = readJson<Record<string, { value: unknown } | null>>(SETTINGS_BACKUP, {});
  const sql = postgres(stagingDatabaseUrl(), { ...databaseSsl(stagingDatabaseUrl()), max: 1 });
  for (const [key, original] of Object.entries(backup)) {
    if (original === null) await sql`delete from platform_settings where key = ${key}`;
    else await sql`update platform_settings set value = ${sql.json(original.value as never)}, updated_by = 'staging test restore' where key = ${key}`;
  }
  if (!process.env.STAGING_RUN) throw new Error("STAGING_RUN is not set, so no accounts were removed.");
  const removed = await removeTestAccounts(sql, new Stripe(process.env.STRIPE_SECRET_KEY!), `${runPrefix()}%`);
  console.log(`Removed ${removed.accounts} test accounts, ${removed.agencies} test listings and ${removed.customers} sandbox customers. Kept ${removed.kept}.`);
  await sql.end();
  rmSync(BYPASS_STATE, { force: true });
  rmSync(SETTINGS_BACKUP, { force: true });
}
