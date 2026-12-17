/**
 * Seeds the staging database with Velishe Model Management and the models
 * published on its own site, then runs one review, one reply and one dispute
 * through the real API operations.
 *
 * DATABASE_URL=... bun run scripts/seed-velishe-staging.ts --allow-remote
 *
 * Set SEED_PASSWORD to give the seeded people a password they can sign in with.
 * Dates of birth are not invented, so the age checks treat these accounts as adults.
 */
import { randomUUID } from "node:crypto";
import { mock } from "bun:test";
import { and, eq, ne, sql } from "drizzle-orm";
import { describeTarget } from "./load-env";

mock.module("server-only", () => ({}));

const stop = (message: string): never => {
  console.error(message);
  process.exit(1);
};
const databaseUrl = process.env.DATABASE_URL ?? stop("DATABASE_URL is not set.");
console.log(`seed-velishe: targeting ${describeTarget()}`);
const host = new URL(databaseUrl).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host) && !process.argv.includes("--allow-remote")) {
  stop("This is not a local database. Add --allow-remote only if it is your staging database.");
}
process.env.SMTP_HOST = "";

const { getDb, closeDb, schema } = await import("@/lib/db");
const { AGENCY_DIMENSIONS, ROLE_PRODUCT } = await import("@/lib/domain/constants");
const { loadSettings } = await import("@/lib/domain/settings");
const { loadActor } = await import("@/lib/permissions/load-actor");
const { hashPassword } = await import("better-auth/crypto");

const db = getDb();
const [preflight] = await db.execute<{ table: string | null }>(sql`select to_regclass('public.agency_profiles')::text as table`);
if (!preflight?.table) await closeDb().then(() => stop("The schema is missing. Run `bun run db:migrate` against this database first."));
const password = process.env.SEED_PASSWORD;
const passwordHash = password ? await hashPassword(password) : null;

const AGENCY = {
  slug: "velishe-model-management",
  name: "Velishe Model Management",
  kind: "mother" as const,
  country: "BG",
  city: "Sofia",
  website: "https://www.velishemodelmanagement.com/",
  instagram: "https://www.instagram.com/velishe.mgmt/",
  description: "Velishe Model Management is a boutique modelling agency founded in 2025 and based in Sofia, Bulgaria. It represents women and men for editorial, commercial, runway, beauty and digital work, and places talent with clients in Bulgaria and abroad.",
  markets: ["fashion", "editorial", "commercial", "runway", "beauty", "ecommerce", "advertising"],
};

const ROSTER: Array<[slug: string, name: string, board: "mainboard" | "development"]> = [
  ["raya", "Raya", "mainboard"], ["christiana", "Christiana Velichkova", "mainboard"], ["kaloyan", "Kaloyan", "mainboard"],
  ["hainan", "Hainan", "mainboard"], ["ksenia", "Ksenia", "mainboard"], ["alan-c", "Alan C.", "mainboard"],
  ["darina", "Darina", "mainboard"], ["eli", "Eli", "mainboard"], ["radi", "Radi", "mainboard"],
  ["parsa", "Parsa", "mainboard"], ["ainura", "Ainura", "mainboard"], ["victoria", "Victoria", "mainboard"],
  ["mia", "Mia", "mainboard"], ["simona", "Simona", "mainboard"], ["alexandra", "Alexandra", "mainboard"],
  ["alina", "Alina", "mainboard"], ["alexey", "Alexey", "mainboard"], ["anna", "Anna", "mainboard"],
  ["mon", "Mon", "mainboard"], ["kseniya", "Niya", "mainboard"], ["simona-s", "Simona S.", "mainboard"],
  ["sofia", "Sofia", "mainboard"], ["s-ilieva", "S. Ilieva", "mainboard"],
  ["lozana", "Lozana", "development"], ["huss", "Huss", "development"], ["elena", "Elena", "development"],
  ["denis", "Denis", "development"], ["gabriela", "Gabriela", "development"], ["iskren-hris", "Iskren & Hris", "development"],
  ["mateusz", "Mateusz", "development"],
];

async function person(email: string, name: string, options: { roles?: Array<keyof typeof ROLE_PRODUCT>; staff?: Array<"content_moderator" | "verification_reviewer" | "case_reviewer"> } = {}) {
  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  let id = existing?.id;
  if (!id) {
    id = `seed_${randomUUID()}`;
    await db.insert(schema.users).values({ id, name, email, emailVerified: true, twoFactorEnabled: Boolean(options.staff?.length) });
    if (passwordHash) await db.insert(schema.accounts).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: passwordHash });
  }
  for (const role of options.roles ?? []) {
    await db.insert(schema.userRoles).values({ userId: id, role, grantedBy: "seed-staging" }).onConflictDoNothing();
    await db.insert(schema.memberships).values({ userId: id, product: ROLE_PRODUCT[role], status: "active" }).onConflictDoNothing();
  }
  for (const role of options.staff ?? []) {
    await db.insert(schema.staffRoles).values({ userId: id, role, grantedBy: "seed-staging" }).onConflictDoNothing();
  }
  return id;
}

async function agencyId() {
  const [existing] = await db.select({ id: schema.agencyProfiles.id }).from(schema.agencyProfiles).where(eq(schema.agencyProfiles.slug, AGENCY.slug)).limit(1);
  if (existing) {
    await db.update(schema.agencyProfiles).set({ ...AGENCY, listed: true, claimable: false, claimedAt: new Date(), businessVerifiedAt: new Date(), founderAffiliated: true, updatedAt: new Date() }).where(eq(schema.agencyProfiles.id, existing.id));
    return existing.id;
  }
  const [row] = await db.insert(schema.agencyProfiles).values({ ...AGENCY, listed: true, claimable: false, claimedAt: new Date(), businessVerifiedAt: new Date(), founderAffiliated: true, synthetic: false }).returning({ id: schema.agencyProfiles.id });
  return row!.id;
}

const agency = await agencyId();
await db.insert(schema.agencyPrivate).values({
  agencyId: agency, legalName: "Velishe Model Management EOOD", registrationNumber: "208665737",
  contactEmail: "models@velishemodelmanagement.com", contactPhone: "+359 88 5835499",
}).onConflictDoNothing();

const owner = await person("owner@staging.example.test", "Christiana Velichkova", { roles: ["mother_agency"] });
await db.insert(schema.agencyRepresentatives).values({ agencyId: agency, userId: owner, position: "Founder and CEO" }).onConflictDoNothing();

const moderator = await person("moderator@staging.example.test", "Staging Moderator", { staff: ["content_moderator", "verification_reviewer", "case_reviewer"] });

const models = new Map<string, { userId: string; profileId: string; name: string; board: string }>();
for (const [slug, name, board] of ROSTER) {
  const seededEmail = `model-${slug}@staging.example.test`;
  const [existing] = await db.select({
    id: schema.modelProfiles.id, userId: schema.modelProfiles.userId, claimable: schema.modelProfiles.claimable, ownerEmail: schema.users.email,
  }).from(schema.modelProfiles).innerJoin(schema.users, eq(schema.users.id, schema.modelProfiles.userId))
    .where(eq(schema.modelProfiles.slug, slug)).limit(1);
  if (existing && existing.ownerEmail !== seededEmail) {
    models.set(slug, { userId: existing.userId, profileId: existing.id, name, board });
    continue;
  }
  const userId = await person(seededEmail, name, { roles: ["represented_model"] });
  let profileId: string;
  if (existing) {
    profileId = existing.id;
    if (!existing.claimable) {
      await db.update(schema.modelProfiles).set({ claimable: true, updatedAt: new Date() }).where(eq(schema.modelProfiles.id, existing.id));
    }
  } else {
    const [created] = await db.insert(schema.modelProfiles).values({
      userId, slug, professionalName: name, country: "BG", city: "Sofia", motherAgencyId: agency, visibility: "members", synthetic: false,
      claimable: true,
      bio: `${name} is represented by Velishe Model Management on the ${board} board.`,
      experience: board === "mainboard" ? "Mainboard" : "Development",
    }).returning({ id: schema.modelProfiles.id });
    profileId = created!.id;
  }
  models.set(slug, { userId, profileId, name, board });
}

for (const { userId, board } of models.values()) {
  const [existing] = await db.select({ id: schema.professionalRelationships.id }).from(schema.professionalRelationships)
    .where(and(eq(schema.professionalRelationships.userId, userId), eq(schema.professionalRelationships.targetAgencyId, agency), eq(schema.professionalRelationships.status, "verified"))).limit(1);
  if (!existing) {
    await db.insert(schema.professionalRelationships).values({
      userId, role: "represented_model", targetAgencyId: agency, kind: "representation", startedOn: "2025-02-01",
      description: `Representation by ${AGENCY.name}, seeded from the agency's published ${board} board.`,
      status: "verified", decidedBy: moderator, decidedAt: new Date(),
    });
  }
}

const reviewer = models.get("raya")!;
const [relationship] = await db.select({ id: schema.professionalRelationships.id }).from(schema.professionalRelationships)
  .where(and(eq(schema.professionalRelationships.userId, reviewer.userId), eq(schema.professionalRelationships.targetAgencyId, agency), eq(schema.professionalRelationships.status, "verified"))).limit(1);

const { match, execute } = await import("@/lib/api/dispatch");
const { routes } = await import("@/lib/api/registry");

async function call<T = Record<string, unknown>>(userId: string, method: "GET" | "POST", path: string, body: unknown = {}): Promise<T> {
  const found = match(routes, method, path.split("/").filter(Boolean));
  if (!found) throw new Error(`No operation ${method} ${path}`);
  const current = await loadSettings(db);
  return (await execute(found.operation, {
    db, settings: current, actor: await loadActor(db, userId, current, { secondFactorVerified: true }), raw: body, params: found.params,
    request: new Request("http://localhost/api/v1", { headers: { "x-forwarded-for": "127.0.0.1" } }),
  })) as T;
}

const scores = Object.fromEntries(AGENCY_DIMENSIONS.map((dimension) => [dimension, 4])) as Record<string, number>;
scores.overall_experience = 5;
scores.communication = 5;

const [existingReview] = await db.select({ id: schema.agencyReviews.id, status: schema.agencyReviews.status }).from(schema.agencyReviews)
  .where(and(eq(schema.agencyReviews.reviewerId, reviewer.userId), ne(schema.agencyReviews.status, "withdrawn"), ne(schema.agencyReviews.status, "rejected"))).limit(1);

let reviewId = existingReview?.id;
if (!reviewId) {
  const created = await call<{ id: string }>(reviewer.userId, "POST", "/reviews", {
    relationshipId: relationship!.id,
    title: "A year represented by Velishe in Sofia",
    body: "I joined the mainboard in 2025 and worked with the team through castings, two editorials and a commercial booking abroad. The commission and deductions were explained before I signed, and every statement matched the bookings. Replies were prompt and the agency was clear about which costs came out of my fee.",
    scores,
    truthful: true,
  });
  reviewId = created.id;
}

const reviewStatus = async () => (await db.select({ status: schema.agencyReviews.status }).from(schema.agencyReviews).where(eq(schema.agencyReviews.id, reviewId!)).limit(1))[0]!.status;
const state = { review: await reviewStatus(), response: null as string | null, dispute: null as string | null };

if (state.review === "submitted") {
  await call(moderator, "POST", `/admin/reviews/agency/${reviewId}/moderate`, { action: "approve", message: "Checked against the relationship record.", internalNote: "Staging seed" });
  state.review = await reviewStatus();
}

let [response] = await db.select({ id: schema.reviewResponses.id, status: schema.reviewResponses.status }).from(schema.reviewResponses).where(eq(schema.reviewResponses.agencyReviewId, reviewId!)).limit(1);
if (!response) {
  await call(owner, "POST", `/reviews/agency/${reviewId}/response`, {
    body: "Thank you for documenting your experience with us. We are glad the bookings, commission and statements were clear, and we will keep explaining every deduction before a contract is signed.",
  });
  [response] = await db.select({ id: schema.reviewResponses.id, status: schema.reviewResponses.status }).from(schema.reviewResponses).where(eq(schema.reviewResponses.agencyReviewId, reviewId!)).limit(1);
}
state.response = response!.status;
if (state.response === "in_moderation") {
  await call(moderator, "POST", `/admin/responses/${response!.id}/decide`, { approve: true });
  state.response = (await db.select({ status: schema.reviewResponses.status }).from(schema.reviewResponses).where(eq(schema.reviewResponses.id, response!.id)).limit(1))[0]!.status;
  state.review = await reviewStatus();
}

let [dispute] = await db.select({ id: schema.reviewDisputes.id, status: schema.reviewDisputes.status }).from(schema.reviewDisputes).where(eq(schema.reviewDisputes.agencyReviewId, reviewId!)).limit(1);
if (!dispute) {
  await call(owner, "POST", `/reviews/agency/${reviewId}/disputes`, {
    reason: "factually_wrong",
    statement: "The review is inaccurate about the payment schedule. Commission was settled on the agreed dates for every booking, statements were issued each month, and no deduction was applied without prior notice.",
    files: [],
  });
  [dispute] = await db.select({ id: schema.reviewDisputes.id, status: schema.reviewDisputes.status }).from(schema.reviewDisputes).where(eq(schema.reviewDisputes.agencyReviewId, reviewId!)).limit(1);
}
state.dispute = dispute!.status;
state.review = await reviewStatus();

console.log(JSON.stringify({
  agency: { id: agency, slug: AGENCY.slug },
  models: models.size,
  owner, moderator, reviewer: reviewer.userId,
  review: { id: reviewId, status: state.review },
  response: { id: response!.id, status: state.response },
  dispute: { id: dispute!.id, status: state.dispute },
}, null, 2));

await closeDb();
