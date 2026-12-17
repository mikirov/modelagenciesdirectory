import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { agencyBySlug, agencyFilterSchema, searchAgencies } from "@/lib/domain/agencies";
import { AGENCY_DIMENSIONS, MODEL_DIMENSIONS } from "@/lib/domain/constants";
import { modelReviewsVisible, searchModels, searchModelsForStaff } from "@/lib/domain/models";
import { loadSettings } from "@/lib/domain/settings";
import { actorFor, call, db, makeAgency, makeModel, makeUser, outcome, reset, setSetting, upload, uploadImage } from "./setup";

type Summary = { id: string; slug: string; name: string; country: string; logoFileId: string | null };
type Search = { rows: Summary[]; total: number };
const search = (query: Record<string, string> = {}) => call<Search>(null, "GET", "/agencies", query);
const richSearch = async (query: Record<string, string> = {}) => searchAgencies(db, agencyFilterSchema.parse(query), await loadSettings(db));

async function addReviews(agencyId: string, scores: number[], status: "published" | "submitted" | "rejected" | "removed" | "restricted" | "disputed" = "published") {
  for (const score of scores) {
    const reviewer = await makeUser({ roles: ["represented_model"] });
    const [relationship] = await db.insert(schema.professionalRelationships).values({ userId: reviewer, role: "represented_model", targetAgencyId: agencyId, kind: "placement", startedOn: "2026-01-01", description: "Synthetic", status: "verified" }).returning();
    const [review] = await db.insert(schema.agencyReviews).values({ reviewerId: reviewer, reviewerRole: "represented_model", agencyId, relationshipId: relationship!.id, title: "Synthetic", body: "Synthetic", status, publishedAt: new Date() }).returning();
    await db.insert(schema.reviewScores).values(AGENCY_DIMENSIONS.map((dimension) => ({ agencyReviewId: review!.id, dimension, score })));
  }
}

async function addCampaign(modelId: string, status: "verified" | "pending") {
  await db.insert(schema.campaignRecords).values({ modelId, title: "Synthetic campaign", category: "editorial", year: 2026, status });
}

async function addModelReviews(modelId: string, scores: number[], status: "published" | "submitted" = "published") {
  for (const score of scores) {
    const reviewer = await makeUser({ roles: ["photographer"] });
    const [relationship] = await db.insert(schema.professionalRelationships).values({
      userId: reviewer, role: "photographer", targetModelId: modelId, kind: "photoshoot", startedOn: "2026-01-01", description: "Synthetic", status: "verified",
    }).returning();
    const [review] = await db.insert(schema.modelReviews).values({
      reviewerId: reviewer, reviewerRole: "photographer", modelId, relationshipId: relationship!.id, title: "Synthetic", body: "Synthetic", status, publishedAt: new Date(),
    }).returning();
    await db.insert(schema.reviewScores).values(MODEL_DIMENSIONS.map((dimension) => ({ modelReviewId: review!.id, dimension, score })));
  }
}

beforeEach(reset);

describe("agency directory", () => {
  test("public API returns only summary fields, supports name, country and page, and hides unlisted agencies", async () => {
    const logo = await uploadImage(await makeUser(), "agency_logo");
    const listed = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({
      name: "Public Agency", kind: "mother", country: "IT", city: "SECRET-CITY", description: "SECRET-DESCRIPTION", markets: ["runway"],
      website: "https://secret.example.test", instagram: "https://instagram.example.test/secret", logoFileId: logo,
      claimedAt: new Date(), businessVerifiedAt: new Date(), founderAffiliated: true,
      offersOnStay: true, offersDirectBooking: true, bookingModelVerifiedAt: new Date(),
    }).where(eq(schema.agencyProfiles.id, listed.id));
    await db.insert(schema.agencyPrivate).values({ agencyId: listed.id, legalName: "SECRET-LEGAL", registrationNumber: "SECRET-REG", contactEmail: "secret@example.test" });
    const other = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ name: "Other Agency", country: "FR" }).where(eq(schema.agencyProfiles.id, other.id));
    const hidden = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, hidden.id));

    const all = await search();
    expect(all.total).toBe(2);
    expect(all.rows.map((row) => row.id).sort()).toEqual([listed.id, other.id].sort());
    const row = all.rows.find((item) => item.id === listed.id)!;
    expect(Object.keys(row).sort()).toEqual(["country", "id", "logoFileId", "name", "slug"]);
    expect(row).toEqual({ id: listed.id, slug: listed.slug, name: "Public Agency", country: "IT", logoFileId: logo });
    expect(JSON.stringify(all)).not.toMatch(/SECRET|secret@/);
    expect(JSON.stringify(all)).not.toMatch(/"(description|city|kind|markets|website|instagram|reputation|founderAffiliated|offersOnStay|offersDirectBooking|claimed|businessVerified|synthetic|updatedAt)"/);

    const detail = await call<Summary>(null, "GET", `/agencies/${listed.slug}`);
    expect(Object.keys(detail).sort()).toEqual(["country", "id", "logoFileId", "name", "slug"]);
    expect(detail).toEqual(row);
    expect(JSON.stringify(detail)).not.toMatch(/SECRET|secret@/);

    expect((await search({ q: "public" })).rows.map((item) => item.id)).toEqual([listed.id]);
    expect((await search({ q: "agency" })).rows.map((item) => item.id).sort()).toEqual([listed.id, other.id].sort());
    expect((await search({ country: "FR" })).rows.map((item) => item.id)).toEqual([other.id]);
    expect((await search({ q: "public", country: "FR" })).total).toBe(0);
    expect((await search({ page: "1" })).rows).toHaveLength(2);
    expect(await search({ page: "2" })).toEqual({ rows: [], total: 2 });

    expect(await outcome(call(null, "GET", `/agencies/${hidden.slug}`))).toBe("not_found");
    expect(await outcome(call(null, "GET", "/agencies/no-such-agency"))).toBe("not_found");
  });

  test("only published and disputed reviews count", async () => {
    const agency = await makeAgency("local");
    await addReviews(agency.id, [4, 4]);
    await addReviews(agency.id, [4], "disputed");
    for (const status of ["submitted", "rejected", "removed", "restricted"] as const) await addReviews(agency.id, [1], status);
    const [row] = (await richSearch()).rows;
    expect(row!.reputation).toMatchObject({ count: 3, average: 4 });
  });

  test("sorting by reputation puts agencies without enough reviews last, and paying changes nothing", async () => {
    const [low, few, high] = [await makeAgency("local"), await makeAgency("local"), await makeAgency("local")];
    await addReviews(low.id, [2, 2, 2]);
    await addReviews(few.id, [5]);
    await addReviews(high.id, [5, 4, 5]);
    const order = async (sort: string) => (await richSearch({ sort })).rows.map((row) => row.id);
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
    const settings = await loadSettings(db);
    await update();
    expect((await agencyBySlug(db, agency.slug, settings))!.offersOnStay).toBeNull();
    expect((await richSearch()).rows[0]!.offersOnStay).toBeNull();
    expect((await richSearch({ booking: "on_stay" })).total).toBe(0);
    await db.update(schema.agencyProfiles).set({ bookingModelVerifiedAt: new Date() });
    expect((await agencyBySlug(db, agency.slug, settings))!.offersOnStay).toBe(true);
    expect((await richSearch({ booking: "on_stay" })).total).toBe(1);
    await update({ description: "A changed synthetic description." });
    expect((await richSearch({ booking: "on_stay" })).total).toBe(1);
    await update({ offersDirectBooking: true });
    expect((await richSearch({ booking: "on_stay" })).total).toBe(0);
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

  test("a pending claim cannot be approved for an archived listing", async () => {
    const owner = await makeUser({ roles: ["local_agency"], paid: false });
    const agency = await makeAgency("local");
    const claim = { position: "Director", statement: "I am the registered director of this agency.", files: [await upload(owner, "claim")] };
    const { id } = await call<{ id: string }>(owner, "POST", `/agencies/${agency.id}/claims`, claim);
    const staff = await makeUser({ staff: ["verification_reviewer"] });
    await call(staff, "POST", `/admin/agencies/${agency.id}/archive`, { reason: "Archive the claimed listing after the claim was submitted." });
    expect(await outcome(call(staff, "POST", `/admin/claims/${id}/decide`, { approve: true }))).toBe("wrong_state");
    const [storedClaim] = await db.select().from(schema.agencyClaims).where(eq(schema.agencyClaims.id, id));
    expect(storedClaim).toMatchObject({ status: "pending", decidedBy: null, decidedAt: null });
    const [storedAgency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id));
    expect(storedAgency!.claimedAt).toBeNull();
    expect(storedAgency!.businessVerifiedAt).toBeNull();
    expect(await db.select().from(schema.agencyRepresentatives).where(eq(schema.agencyRepresentatives.agencyId, agency.id))).toEqual([]);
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
    expect((await searchModels(db, freelance, settings, { page: 1 })).rows.map((row) => row.id)).toEqual([visible.id]);
    expect(await modelBySlug(db, freelance, settings, visible.slug)).not.toBeNull();
  });

  test("the city filter never matches a model who hides their city", async () => {
    const settings = await loadSettings(db);
    const viewer = await actorFor(await makeUser({ roles: ["local_agency"] }));
    const hidden = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const shown = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ showCity: true }).where(eq(schema.modelProfiles.id, shown.id));
    const { rows } = await searchModels(db, viewer, settings, { city: "Paris", page: 1 });
    expect(rows.map((row) => row.id)).toEqual([shown.id]);
    expect(hidden.showCity).toBe(false);
  });

  test("verified work ignores pending campaigns", async () => {
    const settings = await loadSettings(db);
    const viewer = await actorFor(await makeUser({ roles: ["local_agency"] }));
    const verified = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const pending = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await addCampaign(verified.id, "verified");
    await addCampaign(pending.id, "pending");
    const { rows } = await searchModels(db, viewer, settings, { verifiedWork: "1", page: 1 });
    expect(rows.map((row) => row.id)).toEqual([verified.id]);
    expect(rows[0]!.verifiedWork).toBe(true);
  });

  test("reviewed and reputation are gated by the review-visibility setting", async () => {
    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const _other = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await addModelReviews(model.id, [5, 5, 5]);
    const viewer = await actorFor(await makeUser({ roles: ["local_agency"] }));
    await setSetting("visibility.model_reviews", "subject_only");
    const closed = await loadSettings(db);
    expect(modelReviewsVisible(closed)).toBe(false);
    const ignored = await searchModels(db, viewer, closed, { reviewed: "1", page: 1 });
    expect(ignored.total).toBe(2);
    const byName = (await searchModels(db, viewer, closed, { sort: "name", page: 1 })).rows.map((row) => row.id);
    const byReputation = (await searchModels(db, viewer, closed, { sort: "reputation", page: 1 })).rows.map((row) => row.id);
    expect(byReputation).toEqual(byName);
    await setSetting("visibility.model_reviews", "eligible_members");
    const open = await loadSettings(db);
    const filtered = await searchModels(db, viewer, open, { reviewed: "1", page: 1 });
    expect(filtered.rows.map((row) => row.id)).toEqual([model.id]);
  });

  test("staff search includes private and suspended models and filters visibility", async () => {
    const settings = await loadSettings(db);
    const listed = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const privateOne = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ visibility: "private" }).where(eq(schema.modelProfiles.id, privateOne.id));
    const suspendedOwner = await makeUser({ roles: ["represented_model"] });
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedOwner));
    await makeModel(suspendedOwner);
    const all = await searchModelsForStaff(db, settings, { page: 1 });
    expect(all.total).toBe(3);
    const onlyPrivate = await searchModelsForStaff(db, settings, { visibility: "private", page: 1 });
    expect(onlyPrivate.rows.map((row) => row.id)).toEqual([privateOne.id]);
    expect(all.rows.some((row) => row.id === listed.id && row.suspended === false)).toBe(true);
  });

  test("staff search matches a model by the owner's email", async () => {
    const settings = await loadSettings(db);
    const owner = await makeUser({ roles: ["represented_model"] });
    const model = await makeModel(owner);
    await makeModel(await makeUser({ roles: ["represented_model"] }));
    const [account] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, owner));
    const found = await searchModelsForStaff(db, settings, { q: account!.email, page: 1 });
    expect(found.rows.map((row) => row.id)).toEqual([model.id]);
    expect(found.total).toBe(1);
  });

  test("staff review filters and reputation ignore the member review-visibility setting", async () => {
    const reviewed = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ professionalName: "Zeta Model" }).where(eq(schema.modelProfiles.id, reviewed.id));
    const plain = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ professionalName: "Alpha Model" }).where(eq(schema.modelProfiles.id, plain.id));
    await addModelReviews(reviewed.id, [5, 5, 5]);
    await setSetting("visibility.model_reviews", "subject_only");
    const hidden = await loadSettings(db);
    const filtered = await searchModelsForStaff(db, hidden, { reviewed: "1", page: 1 });
    expect(filtered.rows.map((row) => row.id)).toEqual([reviewed.id]);
    const byReputation = await searchModelsForStaff(db, hidden, { sort: "reputation", page: 1 });
    expect(byReputation.rows.map((row) => row.id)).toEqual([reviewed.id, plain.id]);
    expect(byReputation.rows[0]!.reviewCount).toBe(3);
  });

  test("worked with me matches only the viewer's verified photographer relationships", async () => {
    const settings = await loadSettings(db);
    const photographerUser = await makeUser({ roles: ["photographer"] });
    const viewer = await actorFor(photographerUser);
    const worked = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const pending = await makeModel(await makeUser({ roles: ["represented_model"] }));
    for (const [modelId, status] of [[worked.id, "verified"], [pending.id, "pending"]] as const) {
      await db.insert(schema.professionalRelationships).values({
        userId: photographerUser, role: "photographer", targetModelId: modelId, kind: "photoshoot", startedOn: "2026-01-01", description: "Synthetic", status,
      });
    }
    const { rows } = await searchModels(db, viewer, settings, { workedWithMe: "1", page: 1 });
    expect(rows.map((row) => row.id)).toEqual([worked.id]);
  });
});
