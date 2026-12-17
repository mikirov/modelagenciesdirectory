import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { agencyBySlug, agenciesByIds, agencyFilterSchema, listedAgencyCount, listedCountries, searchAgencies } from "@/lib/domain/agencies";
import { brandByUserId, listedBrandCountries, searchBrands } from "@/lib/domain/brands";
import { AGENCY_DIMENSIONS, MODEL_DIMENSIONS } from "@/lib/domain/constants";
import { today } from "@/lib/domain/dates";
import { openImage } from "@/lib/domain/files";
import { listedModelCountries, modelBySlug, searchModels, searchModelsForStaff } from "@/lib/domain/models";
import { listedPlaces } from "@/lib/domain/places";
import { listedPhotographerCountries, photographerByUserId, searchPhotographers, searchPhotographersForStaff } from "@/lib/domain/photographers";
import { publicDirectoryCountries, publicSummary, searchPublicDirectory } from "@/lib/domain/public-directory";
import { publishedReviews } from "@/lib/domain/published-reviews";
import { myRelationships, relationshipForStaff, relationshipQueue, reviewTarget } from "@/lib/domain/relationships";
import { reputationOf } from "@/lib/domain/reputation";
import { loadSettings } from "@/lib/domain/settings";
import { hashToken } from "@/lib/files/crypto";
import { actorFor, call, db, makeAgency, makeModel, makeUser, outcome, reset, setSetting, upload, uploadImage } from "./setup";

const drizzleDir = new URL("../../drizzle/", import.meta.url);
const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, drizzleDir), "utf8"));
const bornYearsAgo = (years: number) => `${Number(today().slice(0, 4)) - years}${today().slice(4)}`.replace("-02-29", "-02-28");
const modelInput = (overrides: Record<string, unknown> = {}) => ({
  role: "freelance_model", professionalName: "Synthetic Model", dateOfBirth: "1998-04-04", country: "BG", city: "Sofia",
  portfolioUrl: "https://portfolio.example.test", experience: "Synthetic experience for an automated test.", ...overrides,
});

let reviewer: string, verifier: string;
beforeEach(async () => {
  await reset();
  reviewer = await makeUser({ staff: ["membership_reviewer"] });
  verifier = await makeUser({ staff: ["verification_reviewer"] });
});

async function verifyAll(applicationId: string) {
  for (const check of await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.applicationId, applicationId))) {
    await call(verifier, "POST", `/admin/verifications/${check.id}/decide`, { status: "verified" });
  }
}

describe("profile lifecycle schema", () => {
  test("profile tables default visibility, archive state and claimable flag", async () => {
    const modelUser = await makeUser();
    const [model] = await db.insert(schema.modelProfiles).values({
      userId: modelUser, slug: "default-visibility-model", professionalName: "Default Model", country: "FR",
    }).returning();
    expect(model).toMatchObject({ visibility: "members", archivedAt: null, claimable: false });

    const brandUser = await makeUser();
    const [brand] = await db.insert(schema.brandClientProfiles).values({
      userId: brandUser, companyName: "Default Brand", country: "FR", representativeName: "Representative", position: "Director",
    }).returning();
    expect(brand).toMatchObject({ visibility: "members", archivedAt: null, claimable: false });

    const photographerUser = await makeUser();
    const archivedAt = new Date("2026-06-01T10:00:00.000Z");
    const [photographer] = await db.insert(schema.photographerProfiles).values({
      userId: photographerUser, professionalName: "Default Photographer", country: "FR", portfolioUrl: "https://portfolio.example.test",
      archivedAt, claimable: true,
    }).returning();
    expect(photographer).toMatchObject({ archivedAt, claimable: true });

    const agency = await makeAgency("local");
    const [storedAgency] = await db.update(schema.agencyProfiles)
      .set({ archivedAt, claimable: true }).where(eq(schema.agencyProfiles.id, agency.id)).returning();
    expect(storedAgency).toMatchObject({ archivedAt, claimable: true });
  });

  test("professional relationships accept and default archivedAt", async () => {
    const modelUser = await makeUser();
    const model = await db.insert(schema.modelProfiles).values({
      userId: modelUser, slug: "relationship-model", professionalName: "Relationship Model", country: "FR",
    }).returning().then(([row]) => row!);
    const agency = await makeAgency("local");
    const base = {
      userId: modelUser, role: "represented_model" as const, targetAgencyId: agency.id, kind: "representation" as const,
      startedOn: "2026-01-01", description: "Synthetic relationship",
    };
    const [active] = await db.insert(schema.professionalRelationships).values(base).returning();
    expect(active!.archivedAt).toBeNull();
    const archivedAt = new Date("2026-06-02T10:00:00.000Z");
    const [archived] = await db.insert(schema.professionalRelationships).values({
      ...base, role: "photographer", targetAgencyId: null, targetModelId: model.id, kind: "photoshoot", archivedAt,
    }).returning();
    expect(archived!.archivedAt).toEqual(archivedAt);
  });

  test("migration 0006 snapshot only adds or alters the intended columns and defaults", () => {
    const journal = readJson("meta/_journal.json") as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find((item) => item.idx === 6);
    expect(entry?.tag).toMatch(/^0006_/);
    const sqlName = `${entry!.tag}.sql`;
    const sql = readFileSync(new URL(sqlName, drizzleDir), "utf8");
    expect(sql).toContain(`ALTER TABLE "model_profiles" ALTER COLUMN "visibility" SET DEFAULT 'members';`);

    const previous = readJson("meta/0005_snapshot.json") as Snapshot;
    const current = readJson(`meta/0006_snapshot.json`) as Snapshot;
    expect(current.prevId).toBe(previous.id);

    const archivedAtColumn = { name: "archived_at", type: "timestamp with time zone", primaryKey: false, notNull: false };
    const claimableColumn = { name: "claimable", type: "boolean", primaryKey: false, notNull: true, default: false };
    const expected: Record<string, { add: Record<string, Record<string, unknown>>; defaults?: Record<string, unknown> }> = {
      agency_profiles: { add: { archived_at: archivedAtColumn, claimable: claimableColumn } },
      model_profiles: { add: { archived_at: archivedAtColumn, claimable: claimableColumn }, defaults: { visibility: "'members'" } },
      photographer_profiles: { add: { archived_at: archivedAtColumn, claimable: claimableColumn } },
      brand_client_profiles: {
        add: {
          archived_at: archivedAtColumn,
          claimable: claimableColumn,
          visibility: { name: "visibility", type: "profile_visibility", typeSchema: "public", primaryKey: false, notNull: true, default: "'members'" },
        },
      },
      professional_relationships: { add: { archived_at: archivedAtColumn } },
    };

    expect(Object.keys(current.tables).sort()).toEqual(Object.keys(previous.tables).sort());
    expect(current.enums).toEqual(previous.enums);
    for (const [key, before] of Object.entries(previous.tables)) {
      const after = current.tables[key]!;
      const change = expected[before.name];
      if (!change) {
        expect(after).toEqual(before);
        continue;
      }
      const { columns: beforeColumns, ...beforeRest } = before;
      const { columns: afterColumns, ...afterRest } = after;
      expect(afterRest).toEqual(beforeRest);
      const expectedNames = [...Object.keys(beforeColumns), ...Object.keys(change.add)];
      expect(Object.keys(afterColumns).sort()).toEqual(expectedNames.sort());
      for (const [name, column] of Object.entries(beforeColumns)) {
        const wantedDefault = change.defaults?.[name];
        expect(afterColumns[name]).toEqual(wantedDefault === undefined ? column : { ...column, default: wantedDefault });
      }
      for (const [name, column] of Object.entries(change.add)) expect(afterColumns[name]).toEqual(column);
    }
  });
});

describe("model approval visibility", () => {
  test("an approved adult model becomes visible to members", async () => {
    const user = await makeUser();
    const { id } = await call<{ id: string }>(user, "POST", "/applications", modelInput());
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    await call(reviewer, "POST", `/admin/applications/${id}/approve`);
    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
    expect(profile).toMatchObject({ visibility: "members", archivedAt: null, claimable: false });
  });

  test("an approved minor model stays private", async () => {
    await setSetting("minors.registration_open", true);
    await setSetting("minors.minimum_age", 14);
    const user = await makeUser();
    const guardianEmail = "guardian@example.test";
    const { id } = await call<{ id: string }>(user, "POST", "/applications", modelInput({
      role: "represented_model", dateOfBirth: bornYearsAgo(16), guardianName: "Synthetic Guardian", guardianEmail,
      guardianRelationship: "Mother", motherAgencyName: "Sample", motherAgencyCountry: "BG", representedSince: "2025-01-01",
      identityFiles: [await upload(user, "identity")], proofFiles: [await upload(user, "professional_proof")],
    }));
    await db.update(schema.guardianRelationships).set({ inviteTokenHash: hashToken("known-token") })
      .where(eq(schema.guardianRelationships.minorUserId, user));
    const guardian = await makeUser();
    await db.update(schema.users).set({ email: guardianEmail }).where(eq(schema.users.id, guardian));
    await call(guardian, "POST", "/guardian/invitations/known-token/consent", {
      authority: true, consents: ["account", "data_processing"], files: [await upload(guardian, "guardian")],
    });

    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    const [guardianCheck] = await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.kind, "guardian"));
    await call(verifier, "POST", `/admin/verifications/${guardianCheck!.id}/decide`, { status: "verified" });
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${id}/approve`))).toBe("ok");

    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
    expect(profile).toMatchObject({ visibility: "private", archivedAt: null, claimable: false });
  });
});

let profileCounter = 0;

async function makePhotographerProfile(owner: string, options: { visibility?: "private" | "members"; archivedAt?: Date | null; image?: string; country?: string; name?: string } = {}) {
  profileCounter += 1;
  const [profile] = await db.insert(schema.photographerProfiles).values({
    userId: owner, professionalName: options.name ?? `Lifecycle Photographer ${profileCounter}`, country: options.country ?? "BG", city: "Sofia",
    portfolioUrl: "https://portfolio.example.test", visibility: options.visibility ?? "members", archivedAt: options.archivedAt ?? null,
    profileImageFileId: options.image ?? null,
  }).returning();
  return profile!;
}

async function makeBrandProfile(owner: string, options: { visibility?: "private" | "members"; archivedAt?: Date | null; image?: string; country?: string; name?: string } = {}) {
  profileCounter += 1;
  const [profile] = await db.insert(schema.brandClientProfiles).values({
    userId: owner, companyName: options.name ?? `Lifecycle Brand ${profileCounter}`, country: options.country ?? "DE",
    website: "https://brand.example.test", representativeName: "Synthetic Representative", position: "Director",
    visibility: options.visibility ?? "members", archivedAt: options.archivedAt ?? null, profileImageFileId: options.image ?? null,
  }).returning();
  return profile!;
}

async function addAgencyReview(agencyId: string, score = 5, title = "Synthetic agency review") {
  const reviewerId = await makeUser({ roles: ["represented_model"] });
  const [relationship] = await db.insert(schema.professionalRelationships).values({
    userId: reviewerId, role: "represented_model", targetAgencyId: agencyId, kind: "placement",
    startedOn: "2026-01-01", description: "Synthetic relationship for an automated test.", status: "verified",
  }).returning();
  const [review] = await db.insert(schema.agencyReviews).values({
    reviewerId, reviewerRole: "represented_model", agencyId, relationshipId: relationship!.id,
    title, body: "Synthetic review body written for an automated test.", status: "published", publishedAt: new Date(),
  }).returning();
  await db.insert(schema.reviewScores).values(AGENCY_DIMENSIONS.map((dimension) => ({ agencyReviewId: review!.id, dimension, score })));
  return { relationship: relationship!, review: review! };
}

async function addModelReview(modelId: string, score = 5, title = "Synthetic model review") {
  const reviewerId = await makeUser({ roles: ["photographer"] });
  const [relationship] = await db.insert(schema.professionalRelationships).values({
    userId: reviewerId, role: "photographer", targetModelId: modelId, kind: "photoshoot",
    startedOn: "2026-01-01", description: "Synthetic relationship for an automated test.", status: "verified",
  }).returning();
  const [review] = await db.insert(schema.modelReviews).values({
    reviewerId, reviewerRole: "photographer", modelId, relationshipId: relationship!.id,
    title, body: "Synthetic review body written for an automated test.", status: "published", publishedAt: new Date(),
  }).returning();
  await db.insert(schema.reviewScores).values(MODEL_DIMENSIONS.map((dimension) => ({ modelReviewId: review!.id, dimension, score })));
  return { relationship: relationship!, review: review! };
}

async function staffBrands(filter: Record<string, unknown> = { page: 1 }) {
  const brands = await import("@/lib/domain/brands") as unknown as {
    searchBrandsForStaff?: (database: typeof db, options: Record<string, unknown>) => Promise<{ rows: Array<Record<string, unknown>>; total: number }>;
  };
  if (!brands.searchBrandsForStaff) throw new Error("searchBrandsForStaff is missing");
  return brands.searchBrandsForStaff(db, filter);
}

describe("profile archive and visibility semantics", () => {
  test("archived profiles leave public and member listings, counts and countries while direct lookups keep archive state", async () => {
    const settings = await loadSettings(db);
    const archivedAt = new Date("2026-06-01T10:00:00.000Z");
    const agency = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ archivedAt, country: "IT" }).where(eq(schema.agencyProfiles.id, agency.id));
    const modelOwner = await makeUser({ roles: ["represented_model"] });
    const model = await makeModel(modelOwner, "1990-01-01");
    await db.update(schema.modelProfiles).set({ archivedAt, country: "FR" }).where(eq(schema.modelProfiles.id, model.id));
    const photographerOwner = await makeUser({ roles: ["photographer"] });
    await makePhotographerProfile(photographerOwner, { archivedAt, country: "PT" });
    const brandOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrandProfile(brandOwner, { archivedAt, country: "NL" });
    const actor = await actorFor(await makeUser({ roles: ["local_agency"] }));

    for (const type of ["agency", "model", "photographer", "brand"] as const) {
      expect((await searchPublicDirectory(db, type, { page: 1 })).total, type).toBe(0);
      expect(await publicDirectoryCountries(db, type), type).toEqual([]);
    }
    expect((await searchAgencies(db, agencyFilterSchema.parse({ page: 1 }), settings)).total).toBe(0);
    expect(await listedCountries(db)).toEqual([]);
    expect(await listedAgencyCount(db)).toBe(0);
    expect(await listedPlaces(db)).toEqual([]);
    expect(await agenciesByIds(db, [agency.id], settings)).toEqual([]);
    expect((await searchModels(db, actor, settings, { page: 1 })).total).toBe(0);
    expect(await listedModelCountries(db)).toEqual([]);
    expect((await searchPhotographers(db, actor, settings, { page: 1 })).total).toBe(0);
    expect(await listedPhotographerCountries(db)).toEqual([]);
    expect((await searchBrands(db, actor, settings, { page: 1 })).total).toBe(0);
    expect(await listedBrandCountries(db)).toEqual([]);

    expect(await publicSummary(db, "agency", agency.slug)).toMatchObject({ archived: true });
    expect(await publicSummary(db, "model", model.slug)).toMatchObject({ archived: true });
    expect(await publicSummary(db, "photographer", photographerOwner)).toMatchObject({ archived: true });
    expect(await publicSummary(db, "brand", brandOwner)).toMatchObject({ archived: true });
    expect((await agencyBySlug(db, agency.slug, settings))?.archived).toBe(true);
    expect((await modelBySlug(db, actor, settings, model.slug))?.archived).toBe(true);
    expect((await photographerByUserId(db, actor, settings, photographerOwner))?.archived).toBe(true);
    expect((await brandByUserId(db, actor, settings, brandOwner))?.archived).toBe(true);

    await db.update(schema.agencyProfiles).set({ archivedAt: null }).where(eq(schema.agencyProfiles.id, agency.id));
    await db.update(schema.modelProfiles).set({ archivedAt: null }).where(eq(schema.modelProfiles.id, model.id));
    expect((await searchPublicDirectory(db, "agency", { page: 1 })).rows[0]).toMatchObject({ id: agency.id, archived: false });
    expect((await searchPublicDirectory(db, "model", { page: 1 })).rows[0]).toMatchObject({ id: model.id, archived: false });
    expect(await publicSummary(db, "agency", agency.slug)).toMatchObject({ archived: false });
    expect((await searchModels(db, actor, settings, { page: 1 })).rows[0]).toMatchObject({ id: model.id, archived: false });
  });

  test("archived profiles keep reviews, reputation and profile media reachable directly", async () => {
    const settings = await loadSettings(db);
    const archivedAt = new Date("2026-06-01T10:00:00.000Z");
    const agencyFileOwner = await makeUser();
    const agencyLogo = await uploadImage(agencyFileOwner, "agency_logo");
    const agency = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ archivedAt, logoFileId: agencyLogo }).where(eq(schema.agencyProfiles.id, agency.id));
    await addAgencyReview(agency.id, 5, "Archived agency review");

    const modelOwner = await makeUser({ roles: ["represented_model"] });
    const modelImage = await uploadImage(modelOwner, "profile_image");
    const model = await makeModel(modelOwner, "1990-01-01");
    await db.update(schema.modelProfiles).set({ archivedAt, profileImageFileId: modelImage }).where(eq(schema.modelProfiles.id, model.id));
    await addModelReview(model.id, 4, "Archived model review");

    const photographerOwner = await makeUser({ roles: ["photographer"] });
    const photographerImage = await uploadImage(photographerOwner, "profile_image");
    await makePhotographerProfile(photographerOwner, { archivedAt, image: photographerImage });

    const brandOwner = await makeUser({ roles: ["brand_client"] });
    const brandImage = await uploadImage(brandOwner, "profile_image");
    await makeBrandProfile(brandOwner, { archivedAt, image: brandImage });

    expect((await agencyBySlug(db, agency.slug, settings))?.reputation.count).toBe(1);
    expect(await publishedReviews(db, "agency", agency.id)).toMatchObject([{ title: "Archived agency review", status: "published" }]);
    const actor = await actorFor(await makeUser({ roles: ["local_agency"] }));
    const archivedModel = await modelBySlug(db, actor, settings, model.slug);
    expect(archivedModel?.archived).toBe(true);
    expect(archivedModel?.reputation?.count).toBe(1);
    expect(await publishedReviews(db, "model", model.id)).toMatchObject([{ title: "Archived model review", status: "published" }]);

    for (const fileId of [agencyLogo, modelImage, photographerImage, brandImage]) {
      const opened = await openImage(db, null, settings, fileId);
      expect(opened?.isPublic, fileId).toBe(true);
      expect(opened?.data.length).toBeGreaterThan(0);
    }
  });

  test("private brands disappear from public and member queries but are listed for staff", async () => {
    const settings = await loadSettings(db);
    const owner = await makeUser({ roles: ["brand_client"] });
    const image = await uploadImage(owner, "profile_image");
    await makeBrandProfile(owner, { visibility: "private", image, name: "Private Brand", country: "BE" });
    const archivedOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrandProfile(archivedOwner, { archivedAt: new Date(), name: "Archived Brand", country: "SE" });

    expect((await searchPublicDirectory(db, "brand", { page: 1 })).total).toBe(0);
    expect(await publicSummary(db, "brand", owner)).toBeNull();
    expect(await publicDirectoryCountries(db, "brand")).toEqual([]);
    expect(await brandByUserId(db, await actorFor(await makeUser({ roles: ["local_agency"] })), settings, owner)).toBeNull();
    expect((await searchBrands(db, await actorFor(await makeUser({ roles: ["local_agency"] })), settings, { page: 1 })).total).toBe(0);
    expect(await listedBrandCountries(db)).toEqual([]);
    expect(await openImage(db, null, settings, image)).toBeNull();
    const staffActor = await actorFor(await makeUser({ staff: ["membership_reviewer"] }));
    expect(await openImage(db, staffActor, settings, image)).not.toBeNull();

    const all = await staffBrands();
    expect(all.total).toBe(2);
    expect(all.rows.find((row) => row.userId === owner)).toMatchObject({ visibility: "private", archived: false, suspended: false });
    const onlyArchived = await staffBrands({ archived: "archived", page: 1 });
    expect(onlyArchived.rows.map((row) => row.userId)).toEqual([archivedOwner]);
    const onlyActive = await staffBrands({ archived: "active", page: 1 });
    expect(onlyActive.rows.map((row) => row.userId)).toEqual([owner]);
  });

  test("staff model and photographer lists include archive state and filter it", async () => {
    const settings = await loadSettings(db);
    const archivedAt = new Date();
    const activeModelOwner = await makeUser({ roles: ["represented_model"] });
    const activeModel = await makeModel(activeModelOwner);
    const archivedModelOwner = await makeUser({ roles: ["represented_model"] });
    const archivedModel = await makeModel(archivedModelOwner);
    await db.update(schema.modelProfiles).set({ archivedAt }).where(eq(schema.modelProfiles.id, archivedModel.id));

    const allModels = await searchModelsForStaff(db, settings, { page: 1 });
    expect(allModels.total).toBe(2);
    expect(allModels.rows.find((row) => row.id === archivedModel.id)?.archived).toBe(true);
    expect(allModels.rows.find((row) => row.id === activeModel.id)?.archived).toBe(false);
    expect((await searchModelsForStaff(db, settings, { archived: "archived", page: 1 })).rows.map((row) => row.id)).toEqual([archivedModel.id]);
    expect((await searchModelsForStaff(db, settings, { archived: "active", page: 1 })).rows.map((row) => row.id)).toEqual([activeModel.id]);

    const activePhotographerOwner = await makeUser({ roles: ["photographer"] });
    const activePhotographer = await makePhotographerProfile(activePhotographerOwner);
    const archivedPhotographerOwner = await makeUser({ roles: ["photographer"] });
    const archivedPhotographer = await makePhotographerProfile(archivedPhotographerOwner, { archivedAt });
    const allPhotographers = await searchPhotographersForStaff(db, { page: 1 });
    expect(allPhotographers.total).toBe(2);
    expect(allPhotographers.rows.find((row) => row.userId === archivedPhotographer.userId)?.archived).toBe(true);
    expect(allPhotographers.rows.find((row) => row.userId === activePhotographer.userId)?.archived).toBe(false);
    expect((await searchPhotographersForStaff(db, { archived: "archived", page: 1 })).rows.map((row) => row.userId)).toEqual([archivedPhotographer.userId]);
    expect((await searchPhotographersForStaff(db, { archived: "active", page: 1 })).rows.map((row) => row.userId)).toEqual([activePhotographer.userId]);
  });

  test("archived relationships leave member lists, queues and target selection while archives stay readable", async () => {
    const agency = await makeAgency("local");
    const archivedAt = new Date();
    const reviewer = await makeUser({ roles: ["represented_model"] });
    const [archivedRelationship] = await db.insert(schema.professionalRelationships).values({
      userId: reviewer, role: "represented_model", targetAgencyId: agency.id, kind: "placement",
      startedOn: "2026-01-01", description: "Synthetic archived relationship.", status: "pending", archivedAt,
    }).returning();
    expect(await myRelationships(db, reviewer)).toEqual([]);
    expect(await relationshipQueue(db, "pending", 1)).toMatchObject({ rows: [], total: 0 });
    expect(await relationshipQueue(db, undefined, 1)).toMatchObject({ rows: [], total: 0 });
    expect(await relationshipForStaff(db, archivedRelationship!.id)).toMatchObject({ relationship: { id: archivedRelationship!.id, archivedAt } });

    const body = { agencyId: agency.id, kind: "placement", startedOn: "2026-01-10", description: "Synthetic placement for an automated test.", files: [await upload(reviewer, "relationship")] };
    expect(await outcome(call(reviewer, "POST", "/relationships", body))).toBe("ok");
    expect(await outcome(call(reviewer, "POST", "/relationships", body))).toBe("already_exists");
    expect((await myRelationships(db, reviewer)).length).toBe(1);

    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.agencyProfiles).set({ archivedAt }).where(eq(schema.agencyProfiles.id, agency.id));
    await db.update(schema.modelProfiles).set({ archivedAt }).where(eq(schema.modelProfiles.id, model.id));
    expect(await reviewTarget(db, "agency", agency.id)).toBeNull();
    expect(await reviewTarget(db, "model", model.id)).toBeNull();
  });

  test("reviews and reputation ignore relationship archive and archived targets", async () => {
    const settings = await loadSettings(db);
    const agency = await makeAgency("local");
    const agencyReview = await addAgencyReview(agency.id, 5, "Retained agency review");
    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const modelReview = await addModelReview(model.id, 5, "Retained model review");
    const archivedAt = new Date();
    await db.update(schema.professionalRelationships).set({ archivedAt }).where(and(
      eq(schema.professionalRelationships.userId, agencyReview.relationship.userId),
      eq(schema.professionalRelationships.targetAgencyId, agency.id),
    ));
    await db.update(schema.professionalRelationships).set({ archivedAt }).where(and(
      eq(schema.professionalRelationships.userId, modelReview.relationship.userId),
      eq(schema.professionalRelationships.targetModelId, model.id),
    ));
    await db.update(schema.agencyProfiles).set({ archivedAt }).where(eq(schema.agencyProfiles.id, agency.id));
    await db.update(schema.modelProfiles).set({ archivedAt }).where(eq(schema.modelProfiles.id, model.id));

    expect(await publishedReviews(db, "agency", agency.id)).toMatchObject([{ title: "Retained agency review", status: "published" }]);
    expect(await publishedReviews(db, "model", model.id)).toMatchObject([{ title: "Retained model review", status: "published" }]);
    expect((await reputationOf(db, "agency", [agency.id], 1)).get(agency.id)?.count).toBe(1);
    expect((await reputationOf(db, "model", [model.id], 1)).get(model.id)?.count).toBe(1);
    expect((await agencyBySlug(db, agency.slug, settings))?.reputation.count).toBe(1);
    const actor = await actorFor(await makeUser({ roles: ["local_agency"] }));
    expect((await modelBySlug(db, actor, settings, model.slug))?.reputation?.count).toBe(1);
  });

  test("archived profiles reject owner mutations and unarchiving restores visibility", async () => {
    const settings = await loadSettings(db);
    const archivedAt = new Date();
    const modelOwner = await makeUser({ roles: ["represented_model"] });
    const model = await makeModel(modelOwner);
    await db.update(schema.modelProfiles).set({ archivedAt }).where(eq(schema.modelProfiles.id, model.id));
    const modelUpdate = {
      professionalName: "Updated Model", country: "FR", city: "Paris", showCity: true, bio: "Updated bio",
      experience: "Synthetic experience for an automated test.", portfolioUrl: "https://portfolio.example.test", instagramUrl: "", image: [],
    };
    expect(await outcome(call(modelOwner, "PATCH", "/models/me", modelUpdate))).toBe("wrong_state");
    expect(await outcome(call(modelOwner, "POST", "/models/me/visibility", { visibility: "private" }))).toBe("wrong_state");

    const agencyOwner = await makeUser({ roles: ["local_agency"] });
    const agency = await makeAgency("local", agencyOwner);
    await db.update(schema.agencyProfiles).set({ archivedAt }).where(eq(schema.agencyProfiles.id, agency.id));
    const agencyUpdate = {
      description: "Synthetic agency description.", markets: ["runway"], website: "https://agency.example.test",
      instagram: "", offersOnStay: false, offersDirectBooking: false, logo: [],
    };
    expect(await outcome(call(agencyOwner, "PATCH", `/agencies/${agency.id}`, agencyUpdate))).toBe("wrong_state");

    await db.update(schema.modelProfiles).set({ archivedAt: null }).where(eq(schema.modelProfiles.id, model.id));
    await db.update(schema.agencyProfiles).set({ archivedAt: null }).where(eq(schema.agencyProfiles.id, agency.id));
    const actor = await actorFor(await makeUser({ roles: ["local_agency"] }));
    expect((await searchModels(db, actor, settings, { page: 1 })).rows.map((row) => row.id)).toEqual([model.id]);
    expect((await searchPublicDirectory(db, "agency", { page: 1 })).rows.map((row) => row.id)).toEqual([agency.id]);
    expect(await outcome(call(modelOwner, "POST", "/models/me/visibility", { visibility: "private" }))).toBe("ok");
  });

  test("new reviews are refused for archived targets and archived relationships while existing reviews remain", async () => {
    const archivedAt = new Date();
    const agency = await makeAgency("local");
    const agencyReviewer = await makeUser({ roles: ["represented_model"] });
    const [agencyRelationship] = await db.insert(schema.professionalRelationships).values({
      userId: agencyReviewer, role: "represented_model", targetAgencyId: agency.id, kind: "placement",
      startedOn: "2026-01-01", description: "Synthetic relationship for an automated test.", status: "verified",
    }).returning();
    await db.update(schema.agencyProfiles).set({ archivedAt }).where(eq(schema.agencyProfiles.id, agency.id));
    expect(await myRelationships(db, agencyReviewer)).toMatchObject([{ id: agencyRelationship!.id, targetArchived: true }]);
    const agencyPayload = {
      relationshipId: agencyRelationship!.id, title: "Synthetic review title",
      body: "Synthetic review body written by an automated test. It describes the work and nothing else.",
      scores: Object.fromEntries(AGENCY_DIMENSIONS.map((dimension) => [dimension, 4])), truthful: true,
    };
    expect(await outcome(call(agencyReviewer, "POST", "/reviews", agencyPayload))).toBe("wrong_state");
    expect(await publishedReviews(db, "agency", agency.id)).toEqual([]);

    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const modelReviewer = await makeUser({ roles: ["photographer"] });
    const [modelRelationship] = await db.insert(schema.professionalRelationships).values({
      userId: modelReviewer, role: "photographer", targetModelId: model.id, kind: "photoshoot",
      startedOn: "2026-01-01", description: "Synthetic relationship for an automated test.", status: "verified",
    }).returning();
    await db.update(schema.modelProfiles).set({ archivedAt }).where(eq(schema.modelProfiles.id, model.id));
    expect(await myRelationships(db, modelReviewer)).toMatchObject([{ id: modelRelationship!.id, targetArchived: true }]);
    const modelPayload = {
      ...agencyPayload, relationshipId: modelRelationship!.id,
      scores: Object.fromEntries(MODEL_DIMENSIONS.map((dimension) => [dimension, 4])),
    };
    expect(await outcome(call(modelReviewer, "POST", "/reviews", modelPayload))).toBe("wrong_state");
    expect(await publishedReviews(db, "model", model.id)).toEqual([]);

    const archivedRelationshipAgency = await makeAgency("local");
    const archivedRelationshipReviewer = await makeUser({ roles: ["represented_model"] });
    const [archivedRelationship] = await db.insert(schema.professionalRelationships).values({
      userId: archivedRelationshipReviewer, role: "represented_model", targetAgencyId: archivedRelationshipAgency.id, kind: "placement",
      startedOn: "2026-01-01", description: "Synthetic archived relationship.", status: "verified", archivedAt,
    }).returning();
    expect(await outcome(call(archivedRelationshipReviewer, "POST", "/reviews", { ...agencyPayload, relationshipId: archivedRelationship!.id }))).toBe("relationship_required");
  });
});

interface SnapshotTable {
  name: string;
  columns: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}
interface Snapshot {
  id: string;
  prevId: string;
  tables: Record<string, SnapshotTable>;
  enums: unknown;
}
