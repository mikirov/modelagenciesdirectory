import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { AGENCY_DIMENSIONS } from "@/lib/domain/constants";
import { block } from "@/lib/domain/blocks";
import { explore, EXPLORE_SAMPLE_SIZE } from "@/lib/domain/explore";
import { loadSettings } from "@/lib/domain/settings";
import { actorFor, db, makeAgency, makeUser, reset } from "./setup";

type Status = "published" | "disputed" | "submitted" | "removed" | "restricted";

async function addReviews(agencyId: string, count: number, status: Status = "published") {
  for (let index = 0; index < count; index += 1) {
    const reviewer = await makeUser({ roles: ["represented_model"] });
    const [relationship] = await db.insert(schema.professionalRelationships).values({ userId: reviewer, role: "represented_model", targetAgencyId: agencyId, kind: "placement", startedOn: "2026-01-01", description: "Synthetic", status: "verified" }).returning();
    const [review] = await db.insert(schema.agencyReviews).values({ reviewerId: reviewer, reviewerRole: "represented_model", agencyId, relationshipId: relationship!.id, title: `Title ${status}`, body: "Synthetic body", status, publishedAt: new Date() }).returning();
    await db.insert(schema.reviewScores).values(AGENCY_DIMENSIONS.map((dimension) => ({ agencyReviewId: review!.id, dimension, score: 4 })));
  }
}
const visit = async (userId: string, filter: Parameters<typeof explore>[3] = {}, seed?: string) => explore(db, await actorFor(userId), await loadSettings(db), filter, seed);
const cards = (found: Awaited<ReturnType<typeof explore>>) => found.countries.flatMap((group) => group.agencies);
const names = (found: Awaited<ReturnType<typeof explore>>) => cards(found).map((agency) => agency.slug);
const several = async (count: number) => {
  const agencies = [];
  for (let index = 0; index < count; index += 1) agencies.push((await makeAgency())!);
  return agencies;
};

beforeEach(reset);

describe("explore", () => {
  test("a subscribed member sees every agency, in an order set by the seed, each with a score and one review", async () => {
    const agencies = await several(12);
    for (const agency of agencies) await addReviews(agency.id, 3);
    const member = await makeUser({ roles: ["freelance_model"] });
    const first = await visit(member, {}, "a");
    expect(first).toMatchObject({ access: "full", total: 12, shown: 12, lockedCount: 0 });
    expect(new Set(names(first)).size).toBe(12);
    expect(names(await visit(member, {}, "a"))).toEqual(names(first));
    expect(names(await visit(member, {}, "b"))).not.toEqual(names(first));
    expect(cards(first)[0]).toMatchObject({ reviewCount: 3, average: 4, review: { title: "Title published", body: "Synthetic body", disputed: false, response: null } });
  });

  test("search, country and city narrow the list", async () => {
    const [milan, paris] = await several(2);
    await db.update(schema.agencyProfiles).set({ city: "Paris", country: "FR", name: "North Star" }).where(eq(schema.agencyProfiles.id, paris!.id));
    const member = await makeUser({ roles: ["freelance_model"] });
    for (const filter of [{ q: "north" }, { q: "france" }, { country: "FR" }, { city: "Paris" }]) expect(names(await visit(member, filter))).toEqual([paris!.slug]);
    expect(names(await visit(member, { country: "IT" }))).toEqual([milan!.slug]);
    expect((await visit(member)).countryOptions).toEqual(["FR", "IT"]);
  });

  test("a member without a subscription gets the same few agencies whatever is searched", async () => {
    const agencies = await several(12);
    for (const agency of agencies) await addReviews(agency.id, 2);
    const member = await makeUser({ roles: ["represented_model"], paid: false });
    const found = await visit(member);
    expect(found).toMatchObject({ access: "sample", total: 12, shown: EXPLORE_SAMPLE_SIZE, lockedCount: 12 - EXPLORE_SAMPLE_SIZE });
    const reviewIds = JSON.stringify(cards(found));
    for (const filter of [{}, { q: agencies[0]!.name }, { q: agencies[5]!.name }, { country: "IT" }]) expect(JSON.stringify(cards(await visit(member, filter, "other")))).toBe(reviewIds);
  });

  test("someone who is not approved gets the count and no agencies", async () => {
    await addReviews((await makeAgency())!.id, 2);
    expect(await visit(await makeUser())).toMatchObject({ access: "locked", countries: [], total: 1, lockedCount: 1 });
  });

  test("moderators see everything, billing staff do not", async () => {
    await several(5);
    expect((await visit(await makeUser({ staff: ["super_admin"] }))).shown).toBe(5);
    expect((await visit(await makeUser({ staff: ["billing_admin"] }))).shown).toBe(0);
  });

  test("leaves out unpublished reviews, unlisted, archived and blocked agencies", async () => {
    const [shown, unlisted, archived, blocked] = await several(4);
    for (const agency of [shown, unlisted, archived, blocked]) await addReviews(agency!.id, 1);
    for (const status of ["submitted", "removed", "restricted"] as const) await addReviews(shown!.id, 1, status);
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, unlisted!.id));
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, archived!.id));
    const member = await makeUser({ roles: ["photographer"] });
    await block(db, await actorFor(member), { type: "agency", id: blocked!.id, report: false });
    const found = await visit(member);
    expect(names(found)).toEqual([shown!.slug]);
    expect(cards(found)[0]).toMatchObject({ reviewCount: 1, review: { title: "Title published" } });
  });
});
