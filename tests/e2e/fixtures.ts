import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { E2E_DATABASE_URL } from "../../playwright.config";
import type { StaffRole } from "../../lib/domain/constants";

export const sql = postgres(E2E_DATABASE_URL, { max: 2 });

/** The first administrator is created outside the website, as in production. */
export async function grantStaff(email: string, role: StaffRole) {
  await sql`insert into staff_roles (user_id, role, granted_by) select id, ${role}, 'browser test' from users where email = ${email}`;
}

export const setSetting = (key: string, value: unknown) =>
  sql`insert into platform_settings (key, value, updated_by) values (${key}, ${sql.json(value as never)}, 'browser test') on conflict (key) do update set value = excluded.value`;

export async function sampleAgency(kind: "local" | "mother" = "local", name = `Sample Agency ${randomUUID().slice(0, 6)}`) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const [row] = await sql`insert into agency_profiles (slug, name, kind, country, city, description, markets, listed, synthetic)
    values (${slug}, ${name}, ${kind}, 'IT', 'Milan', 'Synthetic listing used by automated tests.', '{runway,editorial}', true, true) returning id, slug, name`;
  return row as { id: string; slug: string; name: string };
}

export const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nsynthetic test document") });
