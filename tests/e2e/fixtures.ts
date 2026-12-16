import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { writeFileSync } from "node:fs";
import { E2E_DATABASE_URL } from "../../playwright.config";
import type { StaffRole } from "../../lib/domain/constants";
import { onStaging, readJson, SETTINGS_BACKUP, stagingDatabaseUrl } from "../staging/target";

export const sql = postgres(onStaging ? stagingDatabaseUrl() : E2E_DATABASE_URL, { max: 2 });

/** The first administrator is created outside the website, as in production. */
export async function grantStaff(email: string, role: StaffRole) {
  await sql`insert into staff_roles (user_id, role, granted_by) select id, ${role}, 'browser test' from users where email = ${email}`;
}

export async function setSetting(key: string, value: unknown) {
  if (onStaging) await rememberSetting(key);
  await sql`insert into platform_settings (key, value, updated_by) values (${key}, ${sql.json(value as never)}, 'browser test') on conflict (key) do update set value = excluded.value`;
}

/** On the shared staging database, the first value seen is kept so global teardown can put it back. */
async function rememberSetting(key: string) {
  const backup = readJson<Record<string, { value: unknown } | null>>(SETTINGS_BACKUP, {});
  if (key in backup) return;
  const [row] = await sql<{ value: unknown }[]>`select value from platform_settings where key = ${key}`;
  writeFileSync(SETTINGS_BACKUP, JSON.stringify({ ...backup, [key]: row ? { value: row.value } : null }));
}

export async function sampleAgency(kind: "local" | "mother" = "local", name = `${onStaging ? "Staging E2E Agency" : "Sample Agency"} ${randomUUID().slice(0, 6)}`) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const [row] = await sql`insert into agency_profiles (slug, name, kind, country, city, description, markets, listed, synthetic)
    values (${slug}, ${name}, ${kind}, 'IT', 'Milan', 'Synthetic listing used by automated tests.', '{runway,editorial}', true, true) returning id, slug, name`;
  return row as { id: string; slug: string; name: string };
}

export const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nsynthetic test document") });
