import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { AGENCY_DIMENSIONS, BRAND_DIMENSIONS, MODEL_DIMENSIONS, PHOTOGRAPHER_DIMENSIONS } from "@/lib/domain/constants";
import { block } from "@/lib/domain/blocks";
import { explore, EXPLORE_PAGE_SIZE, EXPLORE_SAMPLE_SIZE, lockedReviewCount } from "@/lib/domain/explore";
import { loadSettings } from "@/lib/domain/settings";
import { actorFor, db, makeAgency, makeBrand, makeModel, makePhotographer, makeUser, reset } from "./setup";

type Status = "published" | "disputed" | "submitted" | "removed" | "restricted";
type Target = { agency: string } | { model: string } | { photographer: string } | { brand: string };

async function addReviews(target: Target | string, count: number, status: Status = "published") {
  const about = typeof target === "string" ? { agency: target } : target;
  for (let index = 0; index < count; index += 1) {
    const reviewer = await makeUser({ roles: ["represented_model"] });
    const [relationship] = await db.insert(schema.professionalRelationships).values({
      userId: reviewer, role: "represented_model", kind: "placement", startedOn: "2026-01-01", description: "Synthetic", status: "verified",
      targetAgencyId: "agency" in about ? about.agency : null, targetModelId: "model" in about ? about.model : null,
      targetPhotographerId: "photographer" in about ? about.photographer : null, targetBrandId: "brand" in about ? about.brand : null,
    }).returning();
    const review = { reviewerId: reviewer, reviewerRole: "represented_model" as const, relationshipId: relationship!.id, title: `Title ${status}`, body: "Synthetic body", status, publishedAt: new Date() };
    if ("agency" in about) {
      const [row] = await db.insert(schema.agencyReviews).values({ ...review, agencyId: about.agency }).returning();
      await db.insert(schema.reviewScores).values(AGENCY_DIMENSIONS.map((dimension) => ({ agencyReviewId: row!.id, dimension, score: 4 })));
    } else if ("model" in about) {
      const [row] = await db.insert(schema.modelReviews).values({ ...review, modelId: about.model }).returning();
      await db.insert(schema.reviewScores).values(MODEL_DIMENSIONS.map((dimension) => ({ modelReviewId: row!.id, dimension, score: 4 })));
    } else if ("photographer" in about) {
      const [row] = await db.insert(schema.photographerReviews).values({ ...review, photographerId: about.photographer }).returning();
      await db.insert(schema.reviewScores).values(PHOTOGRAPHER_DIMENSIONS.map((dimension) => ({ photographerReviewId: row!.id, dimension, score: 4 })));
    } else {
      const [row] = await db.insert(schema.brandReviews).values({ ...review, brandId: about.brand }).returning();
      await db.insert(schema.reviewScores).values(BRAND_DIMENSIONS.map((dimension) => ({ brandReviewId: row!.id, dimension, score: 4 })));
    }
  }
}

const visit = async (userId: string, filter: Parameters<typeof explore>[3] = {}, seed?: string) => explore(db, await actorFor(userId), await loadSettings(db), filter, { seed });
const names = (found: Awaited<ReturnType<typeof explore>>) => found.reviews.map((review) => review.subject.name).sort();
const ids = (found: Awaited<ReturnType<typeof explore>>) => found.reviews.map((review) => review.id);

async function oneOfEach() {
  const agency = (await makeAgency())!;
  const model = await makeModel(await makeUser({ roles: ["freelance_model"] }));
  const photographer = await makePhotographer();
  const brand = await makeBrand();
  for (const about of [{ agency: agency.id }, { model: model.id }, { photographer }, { brand }]) await addReviews(about, 1);
  return { agency, model, photographer, brand };
}

beforeEach(reset);

describe("explore", () => {
  test("a subscribed member reads reviews of agencies, models, photographers and brands together", async () => {
    const { agency, model, photographer, brand } = await oneOfEach();
    const found = await visit(await makeUser({ roles: ["freelance_model"] }));
    expect(found).toMatchObject({ access: "full", total: 4, matching: 4, lockedCount: 0 });
    expect(names(found)).toEqual([agency.name, model.professionalName, "Sample Brand", "Sample Photographer"].sort());
    expect(found.reviews.map((review) => review.subject.href).sort()).toEqual([`/agencies/${agency.slug}`, `/app/brands/${brand}`, `/app/models/${model.slug}`, `/app/photographers/${photographer}`].sort());
    expect(found.reviews[0]).toMatchObject({ title: "Title published", body: "Synthetic body", score: 4, disputed: false, response: null });
  });

  test("the order follows the seed, and a longer page keeps the reviews already shown", async () => {
    const agency = (await makeAgency())!;
    await addReviews(agency.id, EXPLORE_PAGE_SIZE + 5);
    const member = await makeUser({ roles: ["photographer"] });
    const first = await visit(member, {}, "a");
    expect(first.reviews.length).toBe(EXPLORE_PAGE_SIZE);
    const all = await explore(db, await actorFor(member), await loadSettings(db), {}, { seed: "a", limit: 100 });
    expect(all.reviews.length).toBe(EXPLORE_PAGE_SIZE + 5);
    expect(ids(all).slice(0, EXPLORE_PAGE_SIZE)).toEqual(ids(first));
    expect(ids(await visit(member, {}, "b"))).not.toEqual(ids(first));
  });

  test("type, search, country and city narrow the list", async () => {
    const { agency, model } = await oneOfEach();
    const member = await makeUser({ roles: ["freelance_model"] });
    expect(names(await visit(member, { type: "model" }))).toEqual([model.professionalName]);
    for (const filter of [{ q: "sample agency" }, { q: "milan" }, { country: "IT" }, { city: "Milan" }]) expect(names(await visit(member, filter))).toEqual([agency.name]);
    expect((await visit(member)).countryOptions).toEqual(["FR", "IT"]);
  });

  test("a member without a subscription gets the same few reviews whatever is searched", async () => {
    await oneOfEach();
    for (let index = 0; index < 4; index += 1) await addReviews((await makeAgency())!.id, 2);
    const member = await makeUser({ roles: ["represented_model"], paid: false });
    const found = await visit(member);
    expect(found).toMatchObject({ access: "sample", total: 12, lockedCount: 12 - EXPLORE_SAMPLE_SIZE });
    expect(found.reviews.length).toBe(EXPLORE_SAMPLE_SIZE);
    for (const filter of [{}, { type: "brand" }, { q: "Sample Brand" }, { country: "IT" }]) expect(ids(await visit(member, filter, "other"))).toEqual(ids(found));
  });

  test("model reviews stay away when only their subject may read them", async () => {
    await oneOfEach();
    const member = await makeUser({ roles: ["freelance_model"] });
    const settings = { ...(await loadSettings(db)), "visibility.model_reviews": "subject_only" as const };
    const found = await explore(db, await actorFor(member), settings);
    expect(found.types).toEqual(["agency", "photographer", "brand"]);
    expect(found.total).toBe(3);
  });

  test("someone who is not approved gets the count and no reviews", async () => {
    await addReviews((await makeAgency())!.id, 2);
    expect(await visit(await makeUser())).toMatchObject({ access: "locked", reviews: [], total: 2, lockedCount: 2 });
  });

  test("moderators see everything, billing staff do not", async () => {
    await oneOfEach();
    expect((await visit(await makeUser({ staff: ["super_admin"] }))).reviews.length).toBe(4);
    expect((await visit(await makeUser({ staff: ["billing_admin"] }))).reviews.length).toBe(0);
  });

  test("leaves out unpublished reviews and hidden, unlisted, archived or blocked profiles", async () => {
    const { agency, model, photographer, brand } = await oneOfEach();
    for (const status of ["submitted", "removed", "restricted"] as const) await addReviews(agency.id, 1, status);
    const [unlisted, blocked] = [(await makeAgency())!, (await makeAgency())!];
    for (const other of [unlisted, blocked]) await addReviews(other.id, 1);
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, unlisted.id));
    await db.update(schema.modelProfiles).set({ visibility: "private" }).where(eq(schema.modelProfiles.id, model.id));
    await db.update(schema.photographerProfiles).set({ visibility: "private" }).where(eq(schema.photographerProfiles.userId, photographer));
    await db.update(schema.brandClientProfiles).set({ archivedAt: new Date() }).where(eq(schema.brandClientProfiles.userId, brand));
    const member = await makeUser({ roles: ["photographer"] });
    await block(db, await actorFor(member), { type: "agency", id: blocked.id, report: false });
    const found = await visit(member);
    expect(names(found)).toEqual([agency.name]);
    expect(found.total).toBe(1);
  });

  test("visitors are only told how many reviews there are, leaving out agencies awaiting approval", async () => {
    await oneOfEach();
    const waiting = (await makeAgency())!;
    await addReviews(waiting.id, 2);
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, waiting.id));
    expect(await lockedReviewCount(db, await loadSettings(db))).toBe(4);
  });
});
