import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { AGENCY_YES_NO_QUESTIONS, ROLE_PRODUCT, type MemberRole, type StaffRole } from "@/lib/domain/constants";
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

export async function makeAgency(kind: "mother" = "mother", representativeId?: string) {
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

export async function makePhotographer(options: { name?: string } = {}) {
  const userId = await makeUser({ roles: ["photographer"], name: options.name });
  await db.insert(schema.photographerProfiles).values({ userId, professionalName: options.name ?? "Sample Photographer", country: "FR", city: "Paris", portfolioUrl: "https://portfolio.example.test" });
  return userId;
}

export async function makeBrand(options: { name?: string } = {}) {
  const userId = await makeUser({ roles: ["brand_client"], name: options.name });
  await db.insert(schema.brandClientProfiles).values({
    userId, companyName: options.name ?? "Sample Brand", country: "FR", website: "https://brand.example.test", representativeName: options.name ?? "Sample Representative", position: "Director",
  });
  return userId;
}

/** An agency review needs an answer to every yes or no question. */
export const agencyAnswers = Object.fromEntries(AGENCY_YES_NO_QUESTIONS.map((question) => [question, true]));

interface SimulatedSession {
  secondFactorVerified?: boolean;
}

async function accountCanBeStrong(userId: string): Promise<boolean> {
  const [user] = await db.select({ twoFactorEnabled: schema.users.twoFactorEnabled }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (user?.twoFactorEnabled) return true;
  const [passkey] = await db.select({ id: schema.passkeys.id }).from(schema.passkeys).where(eq(schema.passkeys.userId, userId)).limit(1);
  return Boolean(passkey);
}

async function loadSimulatedActor(userId: string, session: SimulatedSession = {}) {
  const settings = await loadSettings(db);
  const secondFactorVerified = session.secondFactorVerified ?? await accountCanBeStrong(userId);
  return loadActor(db, userId, settings, { secondFactorVerified });
}

export async function actorFor(userId: string, session: SimulatedSession = {}) {
  return (await loadSimulatedActor(userId, session))!;
}

export const setSetting = (key: string, value: unknown) =>
  db.insert(schema.platformSettings).values({ key, value: value as object, updatedBy: "test" })
    .onConflictDoUpdate({ target: schema.platformSettings.key, set: { value: value as object } });

/** Runs an API operation as a given person, through the same access checks as a real request. */
export async function call<T = Record<string, unknown>>(
  userId: string | null, method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body: unknown = {}, session: SimulatedSession = {},
): Promise<T> {
  const { execute, match } = await import("@/lib/api/dispatch");
  const { routes } = await import("@/lib/api/registry");
  const found = match(routes, method, path.split("/").filter(Boolean));
  if (!found) throw new Error(`No operation ${method} ${path}`);
  const settings = await loadSettings(db);
  return (await execute(found.operation, {
    db, settings, actor: userId ? await loadSimulatedActor(userId, session) : null, raw: body, params: found.params,
    request: new Request("http://localhost/api/v1", { headers: { "x-forwarded-for": "127.0.0.1" } }),
  })) as T;
}

/** The refusal code, or "ok". */
export async function outcome(run: Promise<unknown>): Promise<string> {
  try {
    await run;
    return "ok";
  } catch (error) {
    const { code, fields } = error as { code?: string; fields?: Record<string, string> };
    if (!code) throw error;
    return fields ? `${code}:${Object.entries(fields).map(([name, value]) => `${name}=${value}`).join(",")}` : code;
  }
}

/** A small valid PDF upload, encrypted like any other. */
export async function upload(userId: string, purpose: Parameters<typeof import("@/lib/domain/files").storeFile>[2]): Promise<string> {
  const { storeFile } = await import("@/lib/domain/files");
  return (await storeFile(db, userId, purpose, "synthetic.pdf", Buffer.from("%PDF-1.4\nsynthetic test document"))).id;
}

/** A valid 1×1 PNG, cleaned like any image upload. */
export async function uploadImage(userId: string, purpose: Parameters<typeof import("@/lib/domain/files").storeFile>[2]): Promise<string> {
  const { storeFile } = await import("@/lib/domain/files");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  return (await storeFile(db, userId, purpose, "synthetic.png", png)).id;
}
