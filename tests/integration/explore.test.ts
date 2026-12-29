import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { AGENCY_DIMENSIONS } from "@/lib/domain/constants";
import { block } from "@/lib/domain/blocks";
import { explore, EXPLORE_PAGE_SIZE, EXPLORE_SAMPLE_SIZE } from "@/lib/domain/explore";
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
const visit = async (userId: string, wanted: Parameters<typeof explore>[3] = {}) => explore(db, await actorFor(userId), await loadSettings(db), wanted);
const ids = (found: Awaited<ReturnType<typeof explore>>) => found.reviews.map((review) => review.id);

beforeEach(reset);

describe("explore", () => {
  test("a subscribed member can page through every review once, in an order set by the seed", async () => {
    const agency = await makeAgency();
    await addReviews(agency.id, EXPLORE_PAGE_SIZE + 5);
    const member = await makeUser({ roles: ["freelance_model"] });
    const first = await visit(member, { seed: "0000000a" });
    const second = await visit(member, { seed: "0000000a", page: 2 });
    expect(first).toMatchObject({ access: "full", total: EXPLORE_PAGE_SIZE + 5, lockedCount: 0, pageCount: 2 });
    expect(new Set([...ids(first), ...ids(second)]).size).toBe(EXPLORE_PAGE_SIZE + 5);
    expect(ids(await visit(member, { seed: "0000000a" }))).toEqual(ids(first));
    expect(ids(await visit(member, { seed: "0000000b" }))).not.toEqual(ids(first));
    expect(first.reviews[0]!.scores).toHaveLength(AGENCY_DIMENSIONS.length);
    expect(first.reviews[0]!.agency.slug).toBe(agency.slug);
  });

  test("a member without a subscription gets the same few reviews whatever the address says", async () => {
    await addReviews((await makeAgency()).id, 12);
    const member = await makeUser({ roles: ["represented_model"], paid: false });
    const found = await visit(member);
    expect(found).toMatchObject({ access: "sample", total: 12, lockedCount: 12 - EXPLORE_SAMPLE_SIZE, pageCount: 1 });
    expect(found.reviews).toHaveLength(EXPLORE_SAMPLE_SIZE);
    for (const wanted of [{ seed: "0000000b" }, { page: 2 }, { seed: "ffffffff", page: 4 }]) expect(ids(await visit(member, wanted))).toEqual(ids(found));
  });

  test("someone who is not approved gets the count and no reviews", async () => {
    await addReviews((await makeAgency()).id, 4);
    expect(await visit(await makeUser())).toMatchObject({ access: "locked", reviews: [], total: 4, lockedCount: 4 });
  });

  test("moderators read everything, billing staff do not", async () => {
    await addReviews((await makeAgency()).id, 4);
    expect((await visit(await makeUser({ staff: ["super_admin"] }))).reviews).toHaveLength(4);
    expect((await visit(await makeUser({ staff: ["billing_admin"] }))).reviews).toHaveLength(0);
  });

  test("leaves out unpublished reviews, unlisted, archived and blocked agencies", async () => {
    const [shown, unlisted, archived, blocked] = [await makeAgency(), await makeAgency(), await makeAgency(), await makeAgency()];
    for (const agency of [shown, unlisted, archived, blocked]) await addReviews(agency!.id, 1);
    await addReviews(shown!.id, 1, "disputed");
    for (const status of ["submitted", "removed", "restricted"] as const) await addReviews(shown!.id, 1, status);
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, unlisted!.id));
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, archived!.id));
    const member = await makeUser({ roles: ["photographer"] });
    await block(db, await actorFor(member), { type: "agency", id: blocked!.id, report: false });
    const found = await visit(member);
    expect(found.total).toBe(2);
    expect(new Set(found.reviews.map((review) => review.agency.slug))).toEqual(new Set([shown!.slug]));
    expect(found.agencies.map((agency) => agency.slug)).toEqual([shown!.slug]);
  });
});
