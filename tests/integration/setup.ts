import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { ROLE_PRODUCT, type MemberRole, type StaffRole } from "@/lib/domain/constants";
import { loadSettings } from "@/lib/domain/settings";
import { loadActor } from "@/lib/permissions/load-actor";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://mad:mad@localhost:5432/mad_test";
if (!/test/.test(new URL(process.env.DATABASE_URL).pathname)) throw new Error("Integration tests only run on a database with “test” in its name.");
process.env.FILE_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.BETTER_AUTH_SECRET ??= "integration-tests-only-secret-value";
process.env.STRIPE_SECRET_KEY = "sk_test_synthetic";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_synthetic";
process.env.SMTP_HOST = "";

export const db = getDb();

export async function reset() {
  const tables = await db.execute<{ name: string }>(sql`select tablename as name from pg_tables where schemaname = 'public'`);
  await db.execute(sql.raw(`truncate ${tables.map((t) => `"${t.name}"`).join(", ")} cascade`));
}

let counter = 0;
export async function makeUser(options: { roles?: MemberRole[]; paid?: boolean; staff?: StaffRole[]; name?: string } = {}) {
  counter += 1;
  const id = `user_${counter}_${randomUUID().slice(0, 8)}`;
  await db.insert(schema.users).values({
    id, name: options.name ?? `Synthetic ${counter}`, email: `${id}@example.test`, emailVerified: true, twoFactorEnabled: Boolean(options.staff),
  });
  for (const role of options.roles ?? []) {
    await db.insert(schema.userRoles).values({ userId: id, role, grantedBy: "test" });
    if (options.paid !== false) await db.insert(schema.memberships).values({ userId: id, product: ROLE_PRODUCT[role], status: "active" });
  }
  for (const role of options.staff ?? []) await db.insert(schema.staffRoles).values({ userId: id, role, grantedBy: "test" });
  return id;
}

export async function makeAgency(kind: "mother" | "local", representativeId?: string) {
  counter += 1;
  const [agency] = await db.insert(schema.agencyProfiles).values({
    slug: `sample-agency-${counter}`, name: `Sample Agency ${counter}`, kind, country: "IT", city: "Milan", listed: true, synthetic: true,
  }).returning();
  if (representativeId) await db.insert(schema.agencyRepresentatives).values({ agencyId: agency!.id, userId: representativeId });
  return agency!;
}

export async function makeModel(userId: string, dateOfBirth = "1999-05-05") {
  counter += 1;
  const [model] = await db.insert(schema.modelProfiles).values({
    userId, slug: `sample-model-${counter}`, professionalName: `Sample Model ${counter}`, country: "FR", city: "Paris", visibility: "members", synthetic: true,
  }).returning();
  await db.insert(schema.modelPrivate).values({ modelProfileId: model!.id, dateOfBirth });
  return model!;
}

export async function actorFor(userId: string) {
  return (await loadActor(db, userId, await loadSettings(db)))!;
}

export const setSetting = (key: string, value: unknown) =>
  db.insert(schema.platformSettings).values({ key, value: value as object, updatedBy: "test" })
    .onConflictDoUpdate({ target: schema.platformSettings.key, set: { value: value as object } });
