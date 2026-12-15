import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { AGENCY_DIMENSIONS } from "@/lib/domain/constants";
import { call, db, makeAgency, makeModel, makeUser, outcome, reset, upload } from "./setup";

type Search = { rows: Array<Record<string, unknown> & { id: string; name: string; reputation: { count: number; average: number | null } }>; total: number };
const search = (query: Record<string, string> = {}) => call<Search>(null, "GET", "/agencies", query);

async function addReviews(agencyId: string, scores: number[], status: "published" | "submitted" | "rejected" | "removed" | "restricted" | "disputed" = "published") {
  for (const score of scores) {
    const reviewer = await makeUser({ roles: ["represented_model"] });
    const [relationship] = await db.insert(schema.professionalRelationships).values({ userId: reviewer, role: "represented_model", targetAgencyId: agencyId, kind: "placement", startedOn: "2026-01-01", description: "Synthetic", status: "verified" }).returning();
    const [review] = await db.insert(schema.agencyReviews).values({ reviewerId: reviewer, reviewerRole: "represented_model", agencyId, relationshipId: relationship!.id, title: "Synthetic", body: "Synthetic", status, publishedAt: new Date() }).returning();
    await db.insert(schema.reviewScores).values(AGENCY_DIMENSIONS.map((dimension) => ({ agencyReviewId: review!.id, dimension, score })));
  }
}

beforeEach(reset);

describe("agency directory", () => {
  test("never returns private fields or unlisted agencies", async () => {
    const agency = await makeAgency("local");
    await db.insert(schema.agencyPrivate).values({ agencyId: agency.id, legalName: "SECRET-LEGAL", registrationNumber: "SECRET-REG", contactEmail: "secret@example.test" });
    const hidden = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, hidden.id));
    const result = await search();
    expect(result.total).toBe(1);
    expect(JSON.stringify(result)).not.toMatch(/SECRET|secret@/);
    expect(await outcome(call(null, "GET", `/agencies/${hidden.slug}`))).toBe("not_found");
  });

  test("only published and disputed reviews count", async () => {
    const agency = await makeAgency("local");
    await addReviews(agency.id, [4, 4]);
    await addReviews(agency.id, [4], "disputed");
    for (const status of ["submitted", "rejected", "removed", "restricted"] as const) await addReviews(agency.id, [1], status);
    const [row] = (await search()).rows;
    expect(row!.reputation).toMatchObject({ count: 3, average: 4 });
  });

  test("sorting by reputation puts agencies without enough reviews last, and paying changes nothing", async () => {
    const [low, few, high] = [await makeAgency("local"), await makeAgency("local"), await makeAgency("local")];
    await addReviews(low.id, [2, 2, 2]);
    await addReviews(few.id, [5]);
    await addReviews(high.id, [5, 4, 5]);
    const order = async (sort: string) => (await search({ sort })).rows.map((row) => row.id);
    const before = [await order("reputation"), await order("name")];
    expect(before[0]).toEqual([high.id, low.id, few.id]);
    const owner = await makeUser({ roles: ["local_agency"], paid: true });
    await db.insert(schema.agencyRepresentatives).values({ agencyId: low.id, userId: owner });
    expect([await order("reputation"), await order("name")]).toEqual(before);
  });

  test("booking arrangements are hidden until checked, and changing them starts a new check", async () => {
    const owner = await makeUser({ roles: ["local_agency"] });
    const agency = await makeAgency("local", owner);
    const update = (overrides = {}) => call(owner, "PATCH", `/agencies/${agency.id}`, { description: "Synthetic agency description.", markets: ["runway"], website: "https://agency.example.test", offersOnStay: true, ...overrides });
    await update();
    expect((await search()).rows[0]!.offersOnStay).toBeNull();
    expect((await search({ booking: "on_stay" })).total).toBe(0);
    await db.update(schema.agencyProfiles).set({ bookingModelVerifiedAt: new Date() });
    expect((await search({ booking: "on_stay" })).total).toBe(1);
    await update({ description: "A changed synthetic description." });
    expect((await search({ booking: "on_stay" })).total).toBe(1);
    await update({ offersDirectBooking: true });
    expect((await search({ booking: "on_stay" })).total).toBe(0);
  });

  test("only a verified representative can change a profile", async () => {
    const agency = await makeAgency("local", await makeUser({ roles: ["local_agency"] }));
    const body = { description: "Synthetic agency description.", markets: ["runway"], website: "https://agency.example.test" };
    expect(await outcome(call(await makeUser({ roles: ["local_agency"] }), "PATCH", `/agencies/${agency.id}`, body))).toBe("not_found");
    expect(await outcome(call(await makeUser({ roles: ["represented_model"] }), "PATCH", `/agencies/${agency.id}`, body))).toBe("role_not_allowed");
  });

  test("claiming needs approval but no payment, and is decided once by claims staff", async () => {
    const owner = await makeUser({ roles: ["local_agency"], paid: false });
    const agency = await makeAgency("local");
    const claim = { position: "Director", statement: "I am the registered director of this agency.", files: [await upload(owner, "claim")] };
    const { id } = await call<{ id: string }>(owner, "POST", `/agencies/${agency.id}/claims`, claim);
    expect(await outcome(call(owner, "POST", `/agencies/${agency.id}/claims`, claim))).toBe("already_exists");
    expect(await outcome(call(await makeUser({ staff: ["content_moderator"] }), "POST", `/admin/claims/${id}/decide`, { approve: true }))).toBe("staff_only");
    const staff = await makeUser({ staff: ["verification_reviewer"] });
    expect(await outcome(call(staff, "POST", `/admin/claims/${id}/decide`, { approve: false }))).toBe("invalid:reason=required");
    await call(staff, "POST", `/admin/claims/${id}/decide`, { approve: true });
    expect(await outcome(call(staff, "POST", `/admin/claims/${id}/decide`, { approve: true }))).toBe("wrong_state");
    const mother = await makeUser({ roles: ["mother_agency"] });
    expect(await outcome(call(mother, "POST", `/agencies/${(await makeAgency("local")).id}/claims`, { ...claim, files: [await upload(mother, "claim")] }))).toBe("role_not_allowed");
  });

  test("search text with wildcards is treated as plain text", async () => {
    await makeAgency("local");
    expect((await search({ q: "%" })).total).toBe(0);
    expect((await search({ q: "sample" })).total).toBe(1);
  });
});

describe("model profiles", () => {
  test("hidden profiles and private details stay hidden", async () => {
    const { searchModels, modelBySlug } = await import("@/lib/domain/models");
    const { actorFor } = await import("./setup");
    const { loadSettings } = await import("@/lib/domain/settings");
    const settings = await loadSettings(db);
    const visible = await makeModel(await makeUser({ roles: ["represented_model"] }), "1999-09-09");
    const hidden = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ visibility: "private" }).where(eq(schema.modelProfiles.id, hidden.id));
    const agency = await actorFor(await makeUser({ roles: ["local_agency"] }));
    const result = await searchModels(db, agency, settings, { page: 1 });
    expect(result.rows.map((row) => row.id)).toEqual([visible.id]);
    expect(result.rows[0]!.city).toBeNull();
    expect(JSON.stringify(result)).not.toMatch(/1999-09-09|user_/);
    expect(await modelBySlug(db, agency, settings, hidden.slug)).toBeNull();
    const freelance = await actorFor(await makeUser({ roles: ["freelance_model"] }));
    expect(await outcome(searchModels(db, freelance, settings, { page: 1 }))).toBe("role_not_allowed");
  });
});
