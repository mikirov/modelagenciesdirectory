import { rmSync } from "node:fs";
import postgres from "postgres";
import { BYPASS_STATE, readJson, SETTINGS_BACKUP, stagingDatabaseUrl } from "./target";

/** Settings the tests changed on the shared staging database go back to what they were. */
export default async function globalTeardown() {
  const backup = readJson<Record<string, { value: unknown } | null>>(SETTINGS_BACKUP, {});
  const sql = postgres(stagingDatabaseUrl(), { max: 1 });
  for (const [key, original] of Object.entries(backup)) {
    if (original === null) await sql`delete from platform_settings where key = ${key}`;
    else await sql`update platform_settings set value = ${sql.json(original.value as never)}, updated_by = 'staging test restore' where key = ${key}`;
  }
  await sql.end();
  rmSync(BYPASS_STATE, { force: true });
  rmSync(SETTINGS_BACKUP, { force: true });
}
