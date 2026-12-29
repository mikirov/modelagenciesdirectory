/**
 * Adds invented, clearly labelled reviews of invented agencies, models, photographers and brands,
 * so the Explore page has something to show on staging. Nobody can sign in as these people.
 *
 * bun run scripts/seed-example-reviews.ts --allow-remote            staging
 * bun run scripts/seed-example-reviews.ts --allow-remote --remove   take them away again
 */
import { inArray, like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { databaseSsl } from "../lib/db/ssl";
import * as schema from "../lib/db/schema";
import { DIMENSIONS_BY_TARGET, type MemberRole, type ReviewTargetType } from "../lib/domain/constants";
import { describeTarget } from "./load-env";

const stop = (message: string): never => { console.error(message); process.exit(1); };
if (!process.env.DATABASE_URL) stop("DATABASE_URL is not set.");
console.log(`seed-example-reviews: targeting ${describeTarget()}`);
const local = ["localhost", "127.0.0.1", "::1"].includes(new URL(process.env.DATABASE_URL!).hostname);
if (!local && !(process.argv.includes("--allow-remote") && process.env.SITE_URL?.includes("//staging."))) {
  stop("Only for a local database, or staging with --allow-remote and the staging SITE_URL.");
}

const sql = postgres(process.env.DATABASE_URL!, { ...databaseSsl(process.env.DATABASE_URL!), max: 1 });
const db = drizzle(sql, { schema });

const PREFIX = "example-review-";
const ID = (name: string) => `${PREFIX}${name}`;
const TEXTS = [
  ["Clear terms from the start", "The terms were written down before the job began, and nothing was added afterwards."],
  ["Paid a little late", "The work was well organised. Payment arrived two weeks after the agreed date, with an explanation."],
  ["Would work together again", "Call sheets came early, breaks were respected and questions were answered the same day."],
  ["Communication could be better", "Plans changed twice without much notice, although expenses were covered in full."],
  ["A calm, professional week", "Everyone knew their part, the hours were as agreed and the statement listed every deduction."],
] as const;
const SUBJECTS: Array<{ type: ReviewTargetType; key: string; name: string; city: string; country: string; scores: number[] }> = [
  { type: "agency", key: "agency-milan", name: "Example Agency Navigli", city: "Milan", country: "IT", scores: [5, 4, 4] },
  { type: "agency", key: "agency-paris", name: "Example Agency Marais", city: "Paris", country: "FR", scores: [3, 4] },
  { type: "agency", key: "agency-london", name: "Example Agency Soho", city: "London", country: "GB", scores: [2, 3] },
  { type: "model", key: "model-sofia", name: "Example Model Ada", city: "Sofia", country: "BG", scores: [5, 4] },
  { type: "model", key: "model-berlin", name: "Example Model Noor", city: "Berlin", country: "DE", scores: [4, 3] },
  { type: "photographer", key: "photographer-madrid", name: "Example Photographer Iris", city: "Madrid", country: "ES", scores: [5, 5] },
  { type: "photographer", key: "photographer-paris", name: "Example Photographer Sol", city: "Paris", country: "FR", scores: [3, 4] },
  { type: "brand", key: "brand-milan", name: "Example Brand Lino", city: "Milan", country: "IT", scores: [4, 4] },
  { type: "brand", key: "brand-london", name: "Example Brand Fern", city: "London", country: "GB", scores: [2, 4] },
];

async function remove() {
  const users = await db.select({ id: schema.users.id }).from(schema.users).where(like(schema.users.id, `${PREFIX}%`));
  const ids = users.map((user) => user.id);
  if (ids.length === 0) return 0;
  await db.transaction(async (tx) => {
    for (const table of [schema.agencyReviews, schema.modelReviews, schema.photographerReviews, schema.brandReviews]) await tx.delete(table).where(inArray(table.reviewerId, ids));
    await tx.delete(schema.professionalRelationships).where(inArray(schema.professionalRelationships.userId, ids));
    const models = await tx.select({ id: schema.modelProfiles.id }).from(schema.modelProfiles).where(inArray(schema.modelProfiles.userId, ids));
    if (models.length) await tx.delete(schema.modelPrivate).where(inArray(schema.modelPrivate.modelProfileId, models.map((model) => model.id)));
    await tx.delete(schema.modelProfiles).where(inArray(schema.modelProfiles.userId, ids));
    await tx.delete(schema.photographerProfiles).where(inArray(schema.photographerProfiles.userId, ids));
    await tx.delete(schema.brandClientProfiles).where(inArray(schema.brandClientProfiles.userId, ids));
    await tx.delete(schema.agencyProfiles).where(like(schema.agencyProfiles.slug, `${PREFIX}%`));
    await tx.delete(schema.userRoles).where(inArray(schema.userRoles.userId, ids));
    await tx.delete(schema.users).where(inArray(schema.users.id, ids));
  });
  return ids.length;
}

async function add() {
  let count = 0;
  await db.transaction(async (tx) => {
    async function person(key: string, name: string, role: MemberRole) {
      const id = ID(key);
      await tx.insert(schema.users).values({ id, name, email: `${id}@example.test`, emailVerified: true });
      await tx.insert(schema.userRoles).values({ userId: id, role, grantedBy: "seed" });
      return id;
    }
    for (const { type, key, name, city, country, scores } of SUBJECTS) {
      let target: { targetAgencyId?: string; targetModelId?: string; targetPhotographerId?: string; targetBrandId?: string };
      if (type === "agency") {
        const [agency] = await tx.insert(schema.agencyProfiles).values({ slug: ID(key), name, kind: "mother", country, city, listed: true, synthetic: true, description: "An invented agency, here to show how reviews look. It does not exist." }).returning();
        target = { targetAgencyId: agency!.id };
      } else if (type === "model") {
        const userId = await person(key, name, "freelance_model");
        const [model] = await tx.insert(schema.modelProfiles).values({ userId, slug: ID(key), professionalName: name, country, city, showCity: true, visibility: "members", synthetic: true, bio: "An invented profile. This person does not exist." }).returning();
        await tx.insert(schema.modelPrivate).values({ modelProfileId: model!.id, dateOfBirth: "1998-01-01" });
        target = { targetModelId: model!.id };
      } else if (type === "photographer") {
        const userId = await person(key, name, "photographer");
        await tx.insert(schema.photographerProfiles).values({ userId, professionalName: name, country, city, visibility: "members", portfolioUrl: "https://example.test" });
        target = { targetPhotographerId: userId };
      } else {
        const userId = await person(key, name, "brand_client");
        await tx.insert(schema.brandClientProfiles).values({ userId, companyName: name, country, visibility: "members", website: "https://example.test", representativeName: "Example Representative", position: "Producer" });
        target = { targetBrandId: userId };
      }
      for (const [index, score] of scores.entries()) {
        const reviewer = await person(`${key}-reviewer-${index + 1}`, "Example Reviewer", "represented_model");
        const [relationship] = await tx.insert(schema.professionalRelationships).values({ userId: reviewer, role: "represented_model", ...target, kind: "placement", startedOn: "2026-02-01", endedOn: "2026-05-01", description: "An invented working relationship.", status: "verified", decidedAt: new Date() }).returning();
        const [title, body] = TEXTS[count % TEXTS.length]!;
        const review = { reviewerId: reviewer, reviewerRole: "represented_model" as const, relationshipId: relationship!.id, title, body: `Example review, invented for testing. ${body}`, status: "published" as const, publishedAt: new Date() };
        const rows = DIMENSIONS_BY_TARGET[type].map((dimension) => ({ dimension: dimension as (typeof schema.reviewScores.$inferInsert)["dimension"], score }));
        if (type === "agency") {
          const [row] = await tx.insert(schema.agencyReviews).values({ ...review, agencyId: target.targetAgencyId! }).returning();
          await tx.insert(schema.reviewScores).values(rows.map((value) => ({ ...value, agencyReviewId: row!.id })));
        } else if (type === "model") {
          const [row] = await tx.insert(schema.modelReviews).values({ ...review, modelId: target.targetModelId! }).returning();
          await tx.insert(schema.reviewScores).values(rows.map((value) => ({ ...value, modelReviewId: row!.id })));
        } else if (type === "photographer") {
          const [row] = await tx.insert(schema.photographerReviews).values({ ...review, photographerId: target.targetPhotographerId! }).returning();
          await tx.insert(schema.reviewScores).values(rows.map((value) => ({ ...value, photographerReviewId: row!.id })));
        } else {
          const [row] = await tx.insert(schema.brandReviews).values({ ...review, brandId: target.targetBrandId! }).returning();
          await tx.insert(schema.reviewScores).values(rows.map((value) => ({ ...value, brandReviewId: row!.id })));
        }
        count += 1;
      }
    }
  });
  return count;
}

if (process.argv.includes("--remove")) console.log(`Removed the example reviews and ${await remove()} example accounts.`);
else {
  await remove();
  console.log(`Added ${await add()} example reviews of ${SUBJECTS.length} invented profiles.`);
}
await sql.end();
