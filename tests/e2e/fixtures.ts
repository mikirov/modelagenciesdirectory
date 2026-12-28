import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { writeFileSync } from "node:fs";
import { E2E_DATABASE_URL } from "../../playwright.config";
import { ROLE_PRODUCT, type MemberRole, type StaffRole } from "../../lib/domain/constants";
import { onStaging, readJson, SETTINGS_BACKUP, stagingDatabaseUrl } from "../staging/target";

export const sql = postgres(onStaging ? stagingDatabaseUrl() : E2E_DATABASE_URL, { max: 2 });

/** The first administrator is created outside the website, as in production. */
export async function grantStaff(email: string, role: StaffRole) {
  await sql`insert into staff_roles (user_id, role, granted_by) select id, ${role}, 'browser test' from users where email = ${email}`;
}

export async function grantRole(email: string, role: MemberRole, options: { paid?: boolean } = {}) {
  await sql`insert into user_roles (user_id, role, granted_by) select id, ${role}, 'browser test' from users where email = ${email}`;
  if (options.paid === false) return;
  await sql`insert into memberships (user_id, product, status) select id, ${ROLE_PRODUCT[role]}, 'active' from users where email = ${email}`;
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

export async function sampleAgency(kind: "mother" = "mother", name = `${onStaging ? "Staging E2E Agency" : "Sample Agency"} ${randomUUID().slice(0, 6)}`) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const [row] = await sql`insert into agency_profiles (slug, name, kind, country, city, description, markets, listed, synthetic)
    values (${slug}, ${name}, ${kind}, 'IT', 'Milan', 'Synthetic listing used by automated tests.', '{runway,editorial}', true, true) returning id, slug, name`;
  return row as { id: string; slug: string; name: string };
}

export async function sampleModelProfile(
  ownerEmail: string,
  options: { city?: string; showCity?: boolean; visibility?: "private" | "members"; dateOfBirth?: string; withRole?: boolean } = {},
) {
  const name = `Synthetic Model ${randomUUID().slice(0, 6)}`;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const [row] = await sql`insert into model_profiles (user_id, slug, professional_name, country, city, show_city, visibility, synthetic)
    select id, ${slug}, ${name}, 'FR', ${options.city ?? "Paris"}, ${options.showCity ?? false}, ${options.visibility ?? "members"}, true
    from users where email = ${ownerEmail} returning id, slug, professional_name as name`;
  const model = row as { id: string; slug: string; name: string };
  await sql`insert into model_private (model_profile_id, date_of_birth) values (${model.id}, ${options.dateOfBirth ?? "1990-01-01"})`;
  if (options.withRole ?? true) {
    await sql`insert into user_roles (user_id, role, granted_by) select id, 'freelance_model', 'browser test' from users u
      where email = ${ownerEmail} and not exists (select 1 from user_roles r where r.user_id = u.id and r.revoked_at is null)`;
  }
  return model;
}

export async function samplePhotographerProfile(ownerEmail: string, options: { visibility?: "private" | "members" } = {}) {
  const name = `Synthetic Photographer ${randomUUID().slice(0, 6)}`;
  const [row] = await sql`insert into photographer_profiles (user_id, professional_name, country, city, portfolio_url, visibility)
    select id, ${name}, 'FR', 'Paris', 'https://portfolio.example.test', ${options.visibility ?? "members"}
    from users where email = ${ownerEmail} returning user_id as "userId", professional_name as name`;
  return row as { userId: string; name: string };
}

export async function sampleBrandProfile(
  ownerEmail: string,
  options: { companyName?: string; country?: string; website?: string; representativeName?: string; position?: string } = {},
) {
  const companyName = options.companyName ?? `Synthetic Brand ${randomUUID().slice(0, 6)}`;
  const [row] = await sql`insert into brand_client_profiles (user_id, company_name, country, website, representative_name, position)
    select id, ${companyName}, ${options.country ?? "FR"}, ${options.website ?? "https://brand.example.test"}, ${options.representativeName ?? "Synthetic Representative"}, ${options.position ?? "Director"}
    from users where email = ${ownerEmail} returning user_id as "userId", company_name as name`;
  return row as { userId: string; name: string };
}

export async function sampleCampaign(modelId: string, status: "verified" | "pending") {
  await sql`insert into campaign_records (model_id, title, category, year, status)
    values (${modelId}, ${`Synthetic campaign ${randomUUID().slice(0, 6)}`}, 'editorial', 2025, ${status})`;
}

export async function sampleRelationship(reviewerEmail: string, modelId: string, status: "verified" | "pending") {
  await sql`insert into professional_relationships (user_id, role, target_model_id, kind, started_on, description, status)
    select id, 'photographer', ${modelId}, 'photoshoot', '2026-01-01', 'Synthetic relationship used by automated tests.', ${status}
    from users where email = ${reviewerEmail}`;
}

export const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nsynthetic test document") });
