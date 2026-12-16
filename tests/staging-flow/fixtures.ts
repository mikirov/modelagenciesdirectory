import postgres from "postgres";
import type { StaffRole } from "../../lib/domain/constants";

const databaseUrl = process.env.STAGING_FLOW_DATABASE_URL;
if (!databaseUrl) throw new Error("STAGING_FLOW_DATABASE_URL is not set. These tests only run against a disposable clone of staging.");
const database = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ""));
if (!/(test|e2e)/i.test(database)) throw new Error(`Refusing to touch the database "${database}": its name must contain "test" or "e2e".`);

export const sql = postgres(databaseUrl, { max: 2 });

export interface SeededAgency { id: string; slug: string; name: string; kind: string }

export async function velisheAgency(): Promise<SeededAgency> {
  const [row] = await sql<SeededAgency[]>`select id, slug, name, kind from agency_profiles where slug = 'velishe-model-management'`;
  if (!row) throw new Error("The clone does not hold the seeded Velishe agency. Restore a clone of the seeded staging database.");
  return row;
}

export const setSetting = (key: string, value: unknown) =>
  sql`insert into platform_settings (key, value, updated_by) values (${key}, ${sql.json(value as never)}, 'staging flow test') on conflict (key) do update set value = excluded.value`;

export async function readSetting(key: string): Promise<unknown | null> {
  const [row] = await sql<{ value: unknown }[]>`select value from platform_settings where key = ${key}`;
  return row?.value ?? null;
}

export const grantStaff = (email: string, role: StaffRole) =>
  sql`insert into staff_roles (user_id, role, granted_by) select id, ${role}, 'staging flow test' from users where email = ${email}`;

export const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nsynthetic staging document") });
