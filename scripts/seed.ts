/**
 * Fills an empty database with invented examples, to look around and to test.
 * Every record is marked as an example, and the website shows that mark.
 *
 * bun run db:seed                   local database
 * bun run db:seed --allow-remote    staging
 *
 * Never for the live site: it stops when it finds a real listing.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../lib/db/schema";
import { AGENCY_DIMENSIONS, ROLE_PRODUCT, type MemberRole, type StaffRole } from "../lib/domain/constants";
import { describeTarget } from "./load-env";

const stop = (message: string): never => { console.error(message); process.exit(1); };
if (!process.env.DATABASE_URL) stop("DATABASE_URL is not set.");
const host = new URL(process.env.DATABASE_URL!).hostname;
console.log(`seed: targeting ${describeTarget()}`);
if (!["localhost", "127.0.0.1", "::1"].includes(host) && !process.argv.includes("--allow-remote")) stop("This is not a local database. Add --allow-remote only if it is your staging database.");

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const db = drizzle(sql, { schema });

const [real] = await db.select({ id: schema.agencyProfiles.id }).from(schema.agencyProfiles).where(eq(schema.agencyProfiles.synthetic, false)).limit(1);
const [done] = await db.select({ id: schema.agencyProfiles.id }).from(schema.agencyProfiles).where(eq(schema.agencyProfiles.synthetic, true)).limit(1);
if (real) { await sql.end(); stop("This database holds real listings, so nothing was added."); }
if (done) { await sql.end(); stop("The examples are already there."); }

// A new password each time, so no shared default ever opens an account.
const password = randomBytes(9).toString("base64url");
const hash = await hashPassword(password);
const now = new Date();
const days = (count: number) => new Date(now.getTime() - count * 86_400_000);

let reviews = 0;
await db.transaction(async (tx) => {
  async function person(key: string, name: string, options: { role?: MemberRole; staff?: StaffRole } = {}) {
    const id = randomUUID();
    await tx.insert(schema.users).values({ id, name, email: `${key}@example.test`, emailVerified: true });
    await tx.insert(schema.accounts).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash });
    if (options.role) {
      await tx.insert(schema.userRoles).values({ userId: id, role: options.role, grantedBy: "seed" });
      await tx.insert(schema.memberships).values({ userId: id, product: ROLE_PRODUCT[options.role], status: "active" });
    }
    if (options.staff) await tx.insert(schema.staffRoles).values({ userId: id, role: options.staff, grantedBy: "seed" });
    return id;
  }

  await person("admin", "Example Administrator", { staff: "super_admin" });
  const mother = await person("mother", "Example Booker", { role: "mother_agency" });
  const local = await person("local", "Example Agency Owner", { role: "local_agency" });
  await person("freelance", "Example Freelancer", { role: "freelance_model" });
  await person("photographer", "Example Photographer", { role: "photographer" });
  await person("brand", "Example Brand Manager", { role: "brand_client" });

  const models: string[] = [];
  for (let index = 1; index <= 6; index += 1) {
    const id = await person(index === 1 ? "model" : `model${index}`, `Example Model ${index}`, { role: "represented_model" });
    models.push(id);
    const [profile] = await tx.insert(schema.modelProfiles).values({
      userId: id, slug: `example-model-${index}`, professionalName: `Example Model ${index}`, country: ["FR", "IT", "GB", "BG", "ES", "DE"][index - 1]!, city: null,
      bio: "An invented profile, here to show how the directory looks.", visibility: "members", synthetic: true,
    }).returning();
    await tx.insert(schema.modelPrivate).values({ modelProfileId: profile!.id, dateOfBirth: "1999-05-05" });
  }

  const places: Array<[city: string, country: string, kind: "mother" | "local", scores: number[]]> = [
    ["Milan", "IT", "local", [5, 4, 5, 4]], ["Milan", "IT", "local", [3, 4, 2, 3]], ["Milan", "IT", "mother", []], ["Rome", "IT", "local", [4]],
    ["Paris", "FR", "local", [4, 5, 4, 4, 5]], ["Paris", "FR", "mother", [5, 5, 4]], ["London", "GB", "local", [4, 3, 4]], ["Sofia", "BG", "mother", [5, 4, 4]],
    ["Barcelona", "ES", "local", []], ["Hamburg", "DE", "local", [2, 3, 3]], ["Tokyo", "JP", "local", [4, 4, 5]], ["New York", "US", "local", []],
  ];
  for (const [index, [city, country, kind, scores]] of places.entries()) {
    const claimed = index % 3 !== 2;
    const [agency] = await tx.insert(schema.agencyProfiles).values({
      slug: `example-agency-${index + 1}`, name: `Example Agency ${index + 1}`, kind, country, city, listed: true, synthetic: true,
      description: `An invented agency in ${city}, here to show how a listing looks. It does not exist.`, markets: index % 2 ? ["fashion", "ecommerce", "commercial"] : ["fashion", "runway", "editorial"],
      claimedAt: claimed ? days(60) : null, businessVerifiedAt: claimed && index % 2 === 0 ? days(50) : null,
      offersOnStay: kind === "local", offersDirectBooking: true, bookingModelVerifiedAt: claimed ? days(50) : null,
    }).returning();
    if (index === 2) await tx.insert(schema.agencyRepresentatives).values({ agencyId: agency!.id, userId: mother, position: "Booker" });
    if (index === 0) await tx.insert(schema.agencyRepresentatives).values({ agencyId: agency!.id, userId: local, position: "Director" });
    for (const [position, base] of scores.entries()) {
      const reviewer = models[position]!;
      const [relationship] = await tx.insert(schema.professionalRelationships).values({
        userId: reviewer, role: "represented_model", targetAgencyId: agency!.id, kind: "placement", startedOn: "2026-02-01", endedOn: "2026-05-01", description: "An invented placement.", status: "verified", decidedAt: days(40),
      }).returning();
      const [review] = await tx.insert(schema.agencyReviews).values({
        reviewerId: reviewer, reviewerRole: "represented_model", agencyId: agency!.id, relationshipId: relationship!.id, status: "published", submittedAt: days(30 + position), publishedAt: days(20 + position),
        title: ["Clear statements every month", "Good communication, slow payment", "Well organised stay", "Many castings, crowded flat", "Would go back"][position]!,
        body: "An invented review that shows how a published review looks. The people and the stay described here do not exist. The agency explained its commission before the placement, and the statement listed each deduction.",
      }).returning();
      reviews += 1;
      await tx.insert(schema.reviewScores).values(AGENCY_DIMENSIONS.map((dimension, at) => ({ agencyReviewId: review!.id, dimension, score: Math.min(5, Math.max(1, base + (at % 3 === 1 ? -1 : at % 4 === 3 ? 1 : 0))) })));
    }
  }
});
await sql.end();

console.log(`
Done: 12 agencies, 6 models and ${reviews} reviews, all marked as examples.

Sign in with any of these and the password  ${password}
  model@example.test  freelance@example.test  mother@example.test  local@example.test
  photographer@example.test  brand@example.test
  admin@example.test  (turn on two-factor sign-in, then open /admin)

The password is not stored anywhere else.`);
