import { beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import {
  adminProfileClaims, approveClaimedProfile, createProfileClaim, decideProfileClaim, isClaimableOwner,
  isPlaceholderOwnerEmail, myProfileClaims, profileClaimForStaff, resolveClaimTarget,
} from "@/lib/domain/profile-claims";
import { actorFor, call, db, makeAgency, makeModel, makeUser, outcome, reset, upload, uploadImage } from "./setup";

const drizzleDir = new URL("../../drizzle/", import.meta.url);
const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, drizzleDir), "utf8"));

async function refusal(run: PromiseLike<unknown>): Promise<string> {
  try {
    await run;
    return "accepted";
  } catch (error) {
    const cause = (error as { cause?: { constraint_name?: string; message?: string } }).cause;
    return cause?.constraint_name ?? cause?.message ?? String(error);
  }
}

describe("profile claims schema", () => {
  let claimant: string, otherClaimant: string, fileId: string;

  beforeEach(async () => {
    await reset();
    claimant = await makeUser();
    otherClaimant = await makeUser();
    fileId = await upload(claimant, "claim");
  });

  const claim = (overrides: Record<string, unknown> = {}) => ({
    claimantId: claimant,
    targetType: "model" as const,
    targetId: "model-target-1",
    statement: "I am the person behind this profile and can prove it.",
    ...overrides,
  });

  test("stores a pending claim and its evidence document", async () => {
    const [created] = await db.insert(schema.profileClaims).values(claim()).returning();
    expect(created).toMatchObject({
      claimantId: claimant, targetType: "model", targetId: "model-target-1",
      statement: "I am the person behind this profile and can prove it.",
      status: "pending", reason: null, decidedBy: null, decidedAt: null,
    });
    expect(created!.createdAt).toBeInstanceOf(Date);

    await db.insert(schema.profileClaimDocuments).values({ claimId: created!.id, fileId });
    const [document] = await db.select().from(schema.profileClaimDocuments).where(eq(schema.profileClaimDocuments.claimId, created!.id));
    expect(document).toEqual({ claimId: created!.id, fileId });
  });

  test("stores each allowed target type", async () => {
    for (const targetType of ["model", "photographer", "brand", "agency"] as const) {
      const [stored] = await db.insert(schema.profileClaims).values(claim({ targetType, targetId: `target-${targetType}` })).returning();
      expect(stored!.targetType).toBe(targetType);
    }
  });

  test("refuses an unknown target type", async () => {
    expect(await refusal(db.insert(schema.profileClaims).values(claim({ targetType: "unknown" as never })))).toBe("profile_claim_target_type");
  });

  test("blocks a second pending claim by the same claimant for the same target", async () => {
    await db.insert(schema.profileClaims).values(claim());
    expect(await refusal(db.insert(schema.profileClaims).values(claim({ statement: "Another statement long enough to pass." }))))
      .toBe("profile_claims_pending_claimant_target_idx");
  });

  test("blocks a second pending claim by another claimant for the same target", async () => {
    await db.insert(schema.profileClaims).values(claim());
    expect(await refusal(db.insert(schema.profileClaims).values(claim({ claimantId: otherClaimant }))))
      .toBe("profile_claims_pending_target_idx");
  });

  test("allows a new pending claim after the first is rejected", async () => {
    const reject = (id: string) => db.update(schema.profileClaims)
      .set({ status: "rejected", reason: "Insufficient evidence", decidedBy: otherClaimant, decidedAt: new Date() })
      .where(eq(schema.profileClaims.id, id));

    const [first] = await db.insert(schema.profileClaims).values(claim()).returning();
    await reject(first!.id);
    const [sameClaimant] = await db.insert(schema.profileClaims).values(claim()).returning();
    expect(sameClaimant!.status).toBe("pending");

    await reject(sameClaimant!.id);
    const [otherClaimantAgain] = await db.insert(schema.profileClaims).values(claim({ claimantId: otherClaimant })).returning();
    expect(otherClaimantAgain!.status).toBe("pending");
  });

  test("cascade deletes claim documents when the claim is deleted", async () => {
    const [created] = await db.insert(schema.profileClaims).values(claim()).returning();
    await db.insert(schema.profileClaimDocuments).values({ claimId: created!.id, fileId });
    await db.delete(schema.profileClaims).where(eq(schema.profileClaims.id, created!.id));
    expect(await db.select().from(schema.profileClaimDocuments)).toEqual([]);
  });
});

describe("migration 0007", () => {
  type Snapshot = { id: string; prevId: string; tables: Record<string, unknown>; enums: Record<string, unknown> };

  test("only adds the profile claim tables, indexes and foreign keys", () => {
    const journal = readJson("meta/_journal.json") as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find((item) => item.idx === 7);
    expect(entry?.tag).toMatch(/^0007_/);
    const sql = readFileSync(new URL(`${entry!.tag}.sql`, drizzleDir), "utf8");
    expect(sql).toContain(`CREATE TABLE "profile_claims"`);
    expect(sql).toContain(`CREATE TABLE "profile_claim_documents"`);
    expect(sql).toContain(`CREATE UNIQUE INDEX "profile_claims_pending_claimant_target_idx"`);
    expect(sql).toContain(`CREATE UNIQUE INDEX "profile_claims_pending_target_idx"`);
    expect(sql).not.toMatch(/ALTER TABLE "(agency_claims|verification_documents|agency_profiles|model_profiles|photographer_profiles|brand_client_profiles)"/);

    const previous = readJson("meta/0006_snapshot.json") as Snapshot;
    const current = readJson("meta/0007_snapshot.json") as Snapshot;
    expect(current.prevId).toBe(previous.id);
    expect(current.enums).toEqual(previous.enums);
    const expectedTables = [...Object.keys(previous.tables), "public.profile_claims", "public.profile_claim_documents"].sort();
    expect(Object.keys(current.tables).sort()).toEqual(expectedTables);
    for (const [key, before] of Object.entries(previous.tables)) expect(current.tables[key]).toEqual(before);
  });
});

const statement = "I am the person behind this profile and can prove it.";
const reason = "Synthetic reason for an automated test.";

const audits = (action: string) => db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, action));
const notificationsFor = (userId: string) => db.select().from(schema.notifications).where(eq(schema.notifications.userId, userId));
const decideClaim = (by: string, id: string, body: Record<string, unknown>) => call(by, "POST", `/admin/profile-claims/${id}/decide`, body);

async function makePlaceholder(role: "represented_model" | "photographer" | "brand_client" | "mother_agency" | "mother_agency" = "represented_model") {
  const uuid = randomUUID();
  const id = `unclaimed-${uuid}`;
  await db.insert(schema.users).values({ id, name: `Placeholder ${uuid.slice(0, 6)}`, email: `unclaimed-${uuid}@unclaimed.invalid`, emailVerified: false });
  await db.insert(schema.userRoles).values({ userId: id, role, grantedBy: "test" });
  return id;
}

async function makeLoginOwner() {
  const uuid = randomUUID();
  const id = `login-${uuid}`;
  await db.insert(schema.users).values({ id, name: "Real Login Owner", email: `real-${uuid}@people.com`, emailVerified: true });
  await db.insert(schema.accounts).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: "hash" });
  return id;
}

type ModelTargetOptions = {
  slug?: string; professionalName?: string; country?: string; city?: string | null; bio?: string; experience?: string;
  portfolioUrl?: string | null; instagramUrl?: string | null; showCity?: boolean; motherAgencyId?: string | null;
  profileImageFileId?: string | null; visibility?: "private" | "members"; claimable?: boolean; archivedAt?: Date | null;
  dateOfBirth?: string | null; legalName?: string | null;
};

async function makeModelTarget(ownerId: string, options: ModelTargetOptions = {}) {
  const [profile] = await db.insert(schema.modelProfiles).values({
    userId: ownerId, slug: options.slug ?? `claim-model-${randomUUID().slice(0, 8)}`,
    professionalName: options.professionalName ?? "Claimable Model", country: options.country ?? "BG", city: options.city === undefined ? "Sofia" : options.city,
    showCity: options.showCity ?? false, bio: options.bio ?? "", experience: options.experience ?? "",
    portfolioUrl: options.portfolioUrl ?? null, instagramUrl: options.instagramUrl ?? null,
    motherAgencyId: options.motherAgencyId ?? null, profileImageFileId: options.profileImageFileId ?? null,
    visibility: options.visibility ?? "members", synthetic: true, claimable: options.claimable ?? true, archivedAt: options.archivedAt ?? null,
  }).returning();
  if (options.dateOfBirth !== null) {
    await db.insert(schema.modelPrivate).values({ modelProfileId: profile!.id, dateOfBirth: options.dateOfBirth ?? "1995-01-01", legalName: options.legalName ?? null });
  }
  return profile!;
}

type PhotographerTargetOptions = {
  professionalName?: string; country?: string; city?: string | null; portfolioUrl?: string;
  profileImageFileId?: string | null; visibility?: "private" | "members"; claimable?: boolean; archivedAt?: Date | null;
};

async function makePhotographerTarget(ownerId: string, options: PhotographerTargetOptions = {}) {
  const [profile] = await db.insert(schema.photographerProfiles).values({
    userId: ownerId, professionalName: options.professionalName ?? "Target Photographer", country: options.country ?? "BG",
    city: options.city === undefined ? "Sofia" : options.city, portfolioUrl: options.portfolioUrl ?? "https://target-photographer.com",
    profileImageFileId: options.profileImageFileId ?? null, visibility: options.visibility ?? "members",
    claimable: options.claimable ?? true, archivedAt: options.archivedAt ?? null,
  }).returning();
  return profile!;
}

type BrandTargetOptions = {
  companyName?: string; country?: string; website?: string | null; representativeName?: string; position?: string;
  profileImageFileId?: string | null; visibility?: "private" | "members"; claimable?: boolean; archivedAt?: Date | null;
};

async function makeBrandTarget(ownerId: string, options: BrandTargetOptions = {}) {
  const [profile] = await db.insert(schema.brandClientProfiles).values({
    userId: ownerId, companyName: options.companyName ?? "Target Brand", country: options.country ?? "BG",
    website: options.website === undefined ? "https://target-brand.com" : options.website,
    representativeName: options.representativeName ?? "Target Representative", position: options.position ?? "Marketing Director",
    profileImageFileId: options.profileImageFileId ?? null, visibility: options.visibility ?? "members",
    claimable: options.claimable ?? true, archivedAt: options.archivedAt ?? null,
  }).returning();
  return profile!;
}

type AgencyTargetOptions = { name?: string; slug?: string; claimable?: boolean; archivedAt?: Date | null; representativeId?: string };

async function makeAgencyTarget(kind: "mother", options: AgencyTargetOptions = {}) {
  const [agency] = await db.insert(schema.agencyProfiles).values({
    slug: options.slug ?? `claim-agency-${randomUUID().slice(0, 8)}`, name: options.name ?? "Claimable Agency", kind,
    country: "BG", city: "Sofia", listed: true, synthetic: true, claimable: options.claimable ?? true, archivedAt: options.archivedAt ?? null,
  }).returning();
  if (options.representativeId) await db.insert(schema.agencyRepresentatives).values({ agencyId: agency!.id, userId: options.representativeId });
  return agency!;
}

async function submitClaim(userId: string, targetType: string, targetId: string, overrides: Record<string, unknown> = {}) {
  return call<{ id: string }>(userId, "POST", "/claims", { targetType, targetId, statement, files: [await upload(userId, "claim")], ...overrides });
}

async function addModelReviewFor(modelId: string, reviewerId: string) {
  const [relationship] = await db.insert(schema.professionalRelationships).values({
    userId: reviewerId, role: "mother_agency", targetModelId: modelId, kind: "representation", startedOn: "2025-01-01",
    description: "Synthetic verified review relationship.", status: "verified",
  }).returning();
  const [review] = await db.insert(schema.modelReviews).values({
    reviewerId, reviewerRole: "mother_agency", modelId, relationshipId: relationship!.id,
    title: "Synthetic model review", body: "Synthetic model review body.", status: "published", publishedAt: new Date(),
  }).returning();
  return { relationship: relationship!, review: review! };
}

describe("profile claim submission", () => {
  let claimant: string, other: string;

  beforeEach(async () => {
    await reset();
    claimant = await makeUser({ name: "Claims Claimant" });
    other = await makeUser({ name: "Other Claimant" });
  });

  test("stores a pending claim with evidence documents and an audit entry", async () => {
    const target = await makeModelTarget(await makePlaceholder());
    const file = await upload(claimant, "claim");
    const { id } = await call<{ id: string }>(claimant, "POST", "/claims", { targetType: "model", targetId: target.id, statement, files: [file] });
    const [claim] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id));
    expect(claim).toMatchObject({ claimantId: claimant, targetType: "model", targetId: target.id, statement, status: "pending", reason: null, decidedBy: null, decidedAt: null });
    expect(claim!.decidedAt).toBeNull();
    expect(await db.select().from(schema.profileClaimDocuments).where(eq(schema.profileClaimDocuments.claimId, id))).toEqual([{ claimId: id, fileId: file }]);
    const [entry] = await audits("profile_claim.submit");
    expect(entry).toMatchObject({ actorId: claimant, entityType: "profile_claim", entityId: id, details: { targetType: "model", targetId: target.id } });
  });

  test("rejects non-claimable, archived, missing and active login-owned targets", async () => {
    const placeholder = await makePlaceholder();
    const closed = await makeModelTarget(placeholder, { claimable: false });
    expect(await outcome(submitClaim(claimant, "model", closed.id))).toBe("wrong_state");
    const archived = await makeModelTarget(await makePlaceholder(), { archivedAt: new Date() });
    expect(await outcome(submitClaim(claimant, "model", archived.id))).toBe("wrong_state");
    expect(await outcome(submitClaim(claimant, "model", randomUUID()))).toBe("not_found");
    expect(await outcome(submitClaim(claimant, "model", "not-a-uuid"))).toBe("not_found");

    const realModelOwner = await makeLoginOwner();
    const realModel = await makeModelTarget(realModelOwner);
    expect(await outcome(submitClaim(claimant, "model", realModel.id))).toBe("wrong_state");

    const realPhotographer = await makeLoginOwner();
    await makePhotographerTarget(realPhotographer);
    expect(await outcome(submitClaim(claimant, "photographer", realPhotographer))).toBe("wrong_state");

    const realBrand = await makeLoginOwner();
    await makeBrandTarget(realBrand);
    expect(await outcome(submitClaim(claimant, "brand", realBrand))).toBe("wrong_state");

    const realRepresentative = await makeLoginOwner();
    const agency = await makeAgencyTarget("mother", { representativeId: realRepresentative });
    expect(await outcome(submitClaim(claimant, "agency", agency.id))).toBe("wrong_state");
    expect(await db.select().from(schema.profileClaims)).toEqual([]);
  });

  test("refuses a profile the claimant already owns or represents", async () => {
    const ownModel = await makeModel(claimant);
    await db.update(schema.modelProfiles).set({ claimable: true }).where(eq(schema.modelProfiles.id, ownModel.id));
    expect(await outcome(submitClaim(claimant, "model", ownModel.id))).toBe("own_profile");

    await db.insert(schema.photographerProfiles).values({ userId: claimant, professionalName: "Own Photographer", country: "BG", portfolioUrl: "https://own-photo.com", claimable: true });
    expect(await outcome(submitClaim(claimant, "photographer", claimant))).toBe("own_profile");

    await db.insert(schema.brandClientProfiles).values({ userId: claimant, companyName: "Own Brand", country: "BG", representativeName: "Own Rep", position: "Owner", claimable: true });
    expect(await outcome(submitClaim(claimant, "brand", claimant))).toBe("own_profile");

    const agency = await makeAgencyTarget("mother", { representativeId: claimant });
    expect(await outcome(submitClaim(claimant, "agency", agency.id))).toBe("own_profile");
    expect(await db.select().from(schema.profileClaims)).toEqual([]);
  });

  test("validates the statement and evidence files", async () => {
    const target = await makeModelTarget(await makePlaceholder());
    expect(await outcome(submitClaim(claimant, "model", target.id, { statement: "too short" }))).toBe("invalid:statement=too_short");
    expect(await outcome(submitClaim(claimant, "model", target.id, { statement: "x".repeat(1501) }))).toBe("invalid:statement=too_long");
    expect(await outcome(submitClaim(claimant, "model", target.id, { files: [] }))).toBe("invalid:files=files_required");
    const identity = await upload(claimant, "identity");
    expect(await outcome(submitClaim(claimant, "model", target.id, { files: [identity] }))).toBe("invalid:files=bad_file");
    const theirs = await upload(other, "claim");
    expect(await outcome(submitClaim(claimant, "model", target.id, { files: [theirs] }))).toBe("invalid:files=bad_file");
    expect(await outcome(submitClaim(claimant, "model", target.id, { files: [randomUUID()] }))).toBe("invalid:files=bad_file");
    expect(await db.select().from(schema.profileClaims)).toEqual([]);
  });

  test("blocks unverified or suspended claimants and duplicate pending claims", async () => {
    const target = await makeModelTarget(await makePlaceholder());
    const unverified = await makeUser();
    await db.update(schema.users).set({ emailVerified: false }).where(eq(schema.users.id, unverified));
    expect(await outcome(submitClaim(unverified, "model", target.id))).toBe("email_unverified");
    expect(await outcome(createProfileClaim(db, await actorFor(unverified), {
      targetType: "model", targetId: target.id, statement, files: [await upload(unverified, "claim")],
    }))).toBe("email_unverified");

    const suspended = await makeUser();
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspended));
    expect(await outcome(submitClaim(suspended, "model", target.id))).toBe("suspended");
    expect(await outcome(createProfileClaim(db, await actorFor(suspended), {
      targetType: "model", targetId: target.id, statement, files: [await upload(suspended, "claim")],
    }))).toBe("suspended");

    const { id } = await submitClaim(claimant, "model", target.id);
    expect(await outcome(submitClaim(claimant, "model", target.id))).toBe("already_exists");
    expect(await outcome(submitClaim(other, "model", target.id))).toBe("already_exists");
    const rows = await db.select().from(schema.profileClaims);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, status: "pending" });
  });
});

describe("profile claim decisions", () => {
  let claimant: string, other: string, staff: string;

  beforeEach(async () => {
    await reset();
    claimant = await makeUser({ name: "Claims Claimant" });
    other = await makeUser({ name: "Other Claimant" });
    staff = await makeUser({ staff: ["verification_reviewer"], name: "Claims Staff" });
  });

  test("rejects with a required reason, notifies the claimant and allows a new claim", async () => {
    const target = await makeModelTarget(await makePlaceholder());
    const { id } = await submitClaim(claimant, "model", target.id);
    expect(await outcome(decideClaim(await makeUser({ staff: ["content_moderator"] }), id, { approve: true }))).toBe("staff_only");
    expect(await outcome(decideClaim(staff, id, { approve: false }))).toBe("invalid:reason=required");
    expect(await outcome(decideProfileClaim(db, await actorFor(staff), id, { approve: false, reason: "   " }))).toBe("invalid:reason=required");
    await decideClaim(staff, id, { approve: false, reason: "The evidence does not match this profile." });

    const [claim] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id));
    expect(claim).toMatchObject({ status: "rejected", reason: "The evidence does not match this profile.", decidedBy: staff });
    expect(claim!.decidedAt).toBeInstanceOf(Date);
    const [targetAfter] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, target.id));
    expect(targetAfter).toMatchObject({ claimable: true, userId: expect.any(String) });
    expect(targetAfter!.archivedAt).toBeNull();
    expect(await audits("profile_claim.approve")).toEqual([]);
    expect((await audits("profile_claim.reject"))[0]).toMatchObject({
      actorId: staff, asStaff: true, entityType: "profile_claim", entityId: id, reason: "The evidence does not match this profile.",
    });
    expect((await notificationsFor(claimant)).map((notice) => notice.type)).toContain("profile_claim_rejected");
    expect(await outcome(decideClaim(staff, id, { approve: true }))).toBe("wrong_state");

    const { id: nextId } = await submitClaim(other, "model", target.id);
    expect((await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, nextId)))[0]!.status).toBe("pending");
  });

  test("approves a model claim with no existing profile, transfers ownership and grants freelance_model", async () => {
    const placeholder = await makePlaceholder();
    const photo = await uploadImage(placeholder, "profile_image");
    const target = await makeModelTarget(placeholder, {
      slug: "keep-model-slug", professionalName: "Keep Model", country: "BG", city: "Sofia", bio: "Original bio",
      experience: "Original experience", portfolioUrl: "https://portfolio.example.com", instagramUrl: "https://instagram.com/keep",
      profileImageFileId: photo, dateOfBirth: "1994-04-05", legalName: "Keep Legal",
    });
    const reviewer = await makeUser({ roles: ["mother_agency"] });
    const { review } = await addModelReviewFor(target.id, reviewer);
    const { id } = await submitClaim(claimant, "model", target.id);
    await decideClaim(staff, id, { approve: true });

    const [claim] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id));
    expect(claim).toMatchObject({ status: "verified", decidedBy: staff, reason: null });
    expect(claim!.decidedAt).toBeInstanceOf(Date);
    const [moved] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, target.id));
    expect(moved).toMatchObject({
      userId: claimant, slug: "keep-model-slug", professionalName: "Keep Model", country: "BG", city: "Sofia", bio: "Original bio",
      experience: "Original experience", portfolioUrl: "https://portfolio.example.com", instagramUrl: "https://instagram.com/keep",
      profileImageFileId: photo, claimable: false,
    });
    expect(moved!.visibility).toBe("members");
    expect((await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, target.id)))[0]).toMatchObject({ dateOfBirth: "1994-04-05", legalName: "Keep Legal" });
    expect((await db.select().from(schema.modelReviews).where(eq(schema.modelReviews.id, review.id)))[0]!.modelId).toBe(target.id);
    const roles = await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant));
    expect(roles).toHaveLength(1);
    expect(roles[0]).toMatchObject({ role: "freelance_model", grantedBy: staff, revokedAt: null });
    expect(await db.select().from(schema.memberships).where(eq(schema.memberships.userId, claimant))).toEqual([]);
    expect((await actorFor(claimant)).roles).toEqual(["freelance_model"]);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, placeholder))).toEqual([]);
    expect((await db.select().from(schema.files).where(eq(schema.files.id, photo)))[0]!.ownerId).toBe(claimant);
    expect((await audits("profile_claim.approve"))[0]).toMatchObject({
      actorId: staff, asStaff: true, entityType: "profile_claim", entityId: id,
      details: { targetType: "model", targetId: target.id, outcome: "transferred", survivorId: target.id, role: "freelance_model", placeholderDeleted: true },
    });
    expect((await audits("model.claim"))[0]).toMatchObject({
      actorId: staff, asStaff: true, entityType: "model", entityId: target.id,
      details: { claimId: id, targetId: target.id, outcome: "transferred", role: "freelance_model" },
    });
    expect((await notificationsFor(claimant)).map((notice) => notice.type)).toContain("profile_claim_approved");
    expect(await outcome(decideClaim(staff, id, { approve: true }))).toBe("wrong_state");

    const mine = await myProfileClaims(db, claimant);
    expect(mine[0]).toMatchObject({ id, status: "verified", editHref: "/app/profile" });
    expect(mine[0]!.target).toMatchObject({ displayName: "Keep Model", link: "/models/keep-model-slug" });
  });

  test("grants represented_model when the claimed model has a mother agency", async () => {
    const agency = await makeAgency("mother");
    const target = await makeModelTarget(await makePlaceholder(), { motherAgencyId: agency.id });
    const { id } = await submitClaim(claimant, "model", target.id);
    await decideClaim(staff, id, { approve: true });
    const [moved] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, target.id));
    expect(moved).toMatchObject({ userId: claimant, motherAgencyId: agency.id, claimable: false });
    const roles = await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant));
    expect(roles.map((row) => row.role)).toEqual(["represented_model"]);
    expect((await audits("profile_claim.approve"))[0]!.details).toMatchObject({ outcome: "transferred", role: "represented_model" });
  });

  test("grants represented_model on transfer when only a verified representation relationship links the target", async () => {
    const agency = await makeAgency("mother");
    const placeholder = await makePlaceholder();
    const target = await makeModelTarget(placeholder, { motherAgencyId: null });
    await db.insert(schema.professionalRelationships).values({
      userId: placeholder, role: "represented_model", targetAgencyId: agency.id, kind: "representation", startedOn: "2025-01-01",
      description: "Verified representation relationship for the placeholder.", status: "verified",
    });
    const { id } = await submitClaim(claimant, "model", target.id);
    await decideClaim(staff, id, { approve: true });
    const [moved] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, target.id));
    expect(moved).toMatchObject({ userId: claimant, motherAgencyId: agency.id, claimable: false });
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).map((row) => row.role)).toEqual(["represented_model"]);
    expect((await audits("profile_claim.approve"))[0]!.details).toMatchObject({ outcome: "transferred", role: "represented_model" });
  });

  test("grants represented_model on merge when only a verified representation relationship links the target placeholder", async () => {
    const agency = await makeAgency("mother");
    const placeholder = await makePlaceholder();
    const target = await makeModelTarget(placeholder, { motherAgencyId: null });
    await db.insert(schema.professionalRelationships).values({
      userId: placeholder, role: "represented_model", targetAgencyId: agency.id, kind: "representation", startedOn: "2025-01-01",
      description: "Verified representation relationship for the placeholder.", status: "verified",
    });
    const survivor = await makeModel(claimant);
    await db.update(schema.modelProfiles).set({ motherAgencyId: null }).where(eq(schema.modelProfiles.id, survivor.id));
    const { id } = await submitClaim(claimant, "model", target.id);
    await decideClaim(staff, id, { approve: true });
    const [merged] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, survivor.id));
    expect(merged).toMatchObject({ userId: claimant, motherAgencyId: agency.id, claimable: false });
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).map((row) => row.role)).toEqual(["represented_model"]);
    expect((await audits("profile_claim.approve"))[0]!.details).toMatchObject({ outcome: "merged", role: "represented_model" });
  });

  test("grants represented_model on merge when only the claimant's survivor has a verified representation relationship", async () => {
    const agency = await makeAgency("mother");
    const target = await makeModelTarget(await makePlaceholder(), { motherAgencyId: null });
    const survivor = await makeModel(claimant);
    await db.update(schema.modelProfiles).set({ motherAgencyId: null }).where(eq(schema.modelProfiles.id, survivor.id));
    await db.insert(schema.professionalRelationships).values({
      userId: claimant, role: "represented_model", targetAgencyId: agency.id, kind: "representation", startedOn: "2025-01-01",
      description: "Verified representation relationship for the claimant.", status: "verified",
    });
    const { id } = await submitClaim(claimant, "model", target.id);
    await decideClaim(staff, id, { approve: true });
    const [merged] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, survivor.id));
    expect(merged).toMatchObject({ userId: claimant, motherAgencyId: agency.id, claimable: false });
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).map((row) => row.role)).toEqual(["represented_model"]);
    expect((await audits("profile_claim.approve"))[0]!.details).toMatchObject({ outcome: "merged", role: "represented_model" });
  });

  test("ignores unverified or archived representation relationships when mapping the model claim role", async () => {
    const agency = await makeAgency("mother");
    const placeholder = await makePlaceholder();
    const target = await makeModelTarget(placeholder, { motherAgencyId: null });
    await db.insert(schema.professionalRelationships).values([
      {
        userId: placeholder, role: "represented_model", targetAgencyId: agency.id, kind: "representation", startedOn: "2025-01-01",
        description: "Pending representation relationship.", status: "pending",
      },
      {
        userId: claimant, role: "represented_model", targetAgencyId: agency.id, kind: "representation", startedOn: "2025-01-01",
        description: "Archived representation relationship.", status: "verified", archivedAt: new Date(),
      },
    ]);
    const { id } = await submitClaim(claimant, "model", target.id);
    await decideClaim(staff, id, { approve: true });
    const [moved] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, target.id));
    expect(moved).toMatchObject({ userId: claimant, motherAgencyId: null, claimable: false });
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).map((row) => row.role)).toEqual(["freelance_model"]);
    expect((await audits("profile_claim.approve"))[0]!.details).toMatchObject({ outcome: "transferred", role: "freelance_model" });
  });

  test("keeps represented_model when the claimant already holds that role", async () => {
    const target = await makeModelTarget(await makePlaceholder(), { motherAgencyId: null });
    await db.insert(schema.userRoles).values({ userId: claimant, role: "represented_model", grantedBy: "application-review" });
    const { id } = await submitClaim(claimant, "model", target.id);
    await decideClaim(staff, id, { approve: true });
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).map((row) => row.role)).toEqual(["represented_model"]);
    expect((await audits("profile_claim.approve"))[0]!.details).toMatchObject({ outcome: "transferred", role: "represented_model" });
  });

  test("approves photographer and brand claims, transferring userId ownership and mapping roles", async () => {
    const photographerOwner = await makePlaceholder("photographer");
    const photographerPhoto = await uploadImage(photographerOwner, "profile_image");
    await makePhotographerTarget(photographerOwner, {
      professionalName: "Target Photographer", country: "BG", city: "Sofia", portfolioUrl: "https://target-photographer.com",
      profileImageFileId: photographerPhoto, visibility: "private",
    });
    const photographerClaim = await submitClaim(claimant, "photographer", photographerOwner);
    await decideClaim(staff, photographerClaim.id, { approve: true });

    const [photographer] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, claimant));
    expect(photographer).toMatchObject({
      professionalName: "Target Photographer", country: "BG", city: "Sofia", portfolioUrl: "https://target-photographer.com",
      profileImageFileId: photographerPhoto, visibility: "members", claimable: false, archivedAt: null,
    });
    expect(await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, photographerOwner))).toEqual([]);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, photographerOwner))).toEqual([]);
    expect((await db.select().from(schema.files).where(eq(schema.files.id, photographerPhoto)))[0]!.ownerId).toBe(claimant);
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).map((row) => row.role)).toEqual(["photographer"]);
    expect(await db.select().from(schema.memberships).where(eq(schema.memberships.userId, claimant))).toEqual([]);
    expect((await profileClaimForStaff(db, photographerClaim.id))?.target).toMatchObject({
      id: claimant, displayName: "Target Photographer", link: `/photographers/${claimant}`,
    });

    const brandOwner = await makePlaceholder("brand_client");
    const brandPhoto = await uploadImage(brandOwner, "profile_image");
    await makeBrandTarget(brandOwner, {
      companyName: "Target Brand", country: "IT", website: "https://target-brand.com", representativeName: "Target Rep",
      position: "CMO", profileImageFileId: brandPhoto, visibility: "private",
    });
    const brandClaim = await submitClaim(other, "brand", brandOwner);
    await decideClaim(staff, brandClaim.id, { approve: true });

    const [brand] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, other));
    expect(brand).toMatchObject({
      companyName: "Target Brand", country: "IT", website: "https://target-brand.com", representativeName: "Target Rep",
      position: "CMO", profileImageFileId: brandPhoto, visibility: "members", claimable: false, archivedAt: null,
    });
    expect(await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, brandOwner))).toEqual([]);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, brandOwner))).toEqual([]);
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, other))).map((row) => row.role)).toEqual(["brand_client"]);
    expect((await profileClaimForStaff(db, brandClaim.id))?.target).toMatchObject({
      id: other, displayName: "Target Brand", link: `/brands/${other}`,
    });
    expect((await adminProfileClaims(db, { status: "all", page: 1 })).rows.map((row) => row.id).sort()).toEqual([photographerClaim.id, brandClaim.id].sort());
    expect((await audits("profile_claim.approve")).map((row) => row.details)).toEqual([
      expect.objectContaining({ targetType: "photographer", outcome: "transferred", role: "photographer" }),
      expect.objectContaining({ targetType: "brand", outcome: "transferred", role: "brand_client" }),
    ]);
  });

  test("approves agency claims, adding a verified representative and granting the kind role", async () => {
    for (const [kind, role] of [["mother", "mother_agency"]] as const) {
      const placeholder = await makePlaceholder("mother_agency");
      const agency = await makeAgencyTarget(kind, { representativeId: placeholder });
      const agencyClaimant = await makeUser();
      const { id } = await submitClaim(agencyClaimant, "agency", agency.id);
      const [pending] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id));
      expect(pending!.position).toBeNull();
      expect((await adminProfileClaims(db, { status: "pending", targetType: "agency" })).rows.find((row) => row.id === id)).toMatchObject({ position: null });
      expect(await profileClaimForStaff(db, id)).toMatchObject({ position: null });
      await decideClaim(staff, id, { approve: true });

      const [updated] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id));
      expect(updated).toMatchObject({ claimable: false });
      expect(updated!.claimedAt).toBeInstanceOf(Date);
      expect(updated!.businessVerifiedAt).toBeInstanceOf(Date);
      const representatives = await db.select().from(schema.agencyRepresentatives).where(eq(schema.agencyRepresentatives.agencyId, agency.id));
      expect(representatives).toHaveLength(1);
      expect(representatives[0]).toMatchObject({ userId: agencyClaimant, revokedAt: null, position: null });
      expect(representatives[0]!.verifiedAt).toBeInstanceOf(Date);
      expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, agencyClaimant))).map((row) => row.role)).toEqual([role]);
      expect(await db.select().from(schema.memberships).where(eq(schema.memberships.userId, agencyClaimant))).toEqual([]);
      expect(await db.select().from(schema.users).where(eq(schema.users.id, placeholder))).toEqual([]);
      expect((await audits("profile_claim.approve")).some((row) => row.entityId === id && row.details.outcome === "claimed" && row.details.role === role)).toBe(true);
      expect((await audits("agency.claim")).some((row) => row.entityId === agency.id && row.actorId === staff)).toBe(true);
    }
  });

  test("returns claim position in the staff queue and detail and sets it on the representative", async () => {
    const agency = await makeAgencyTarget("mother");
    const [claim] = await db.insert(schema.profileClaims).values({
      claimantId: claimant, targetType: "agency", targetId: agency.id, position: "Agency Director", statement,
    }).returning();
    const queued = await adminProfileClaims(db, { status: "pending", targetType: "agency" });
    expect(queued.rows.find((row) => row.id === claim!.id)).toMatchObject({ position: "Agency Director" });
    expect(await profileClaimForStaff(db, claim!.id)).toMatchObject({ position: "Agency Director" });
    expect((await myProfileClaims(db, claimant)).find((row) => row.id === claim!.id)).toMatchObject({ position: "Agency Director" });

    await decideClaim(staff, claim!.id, { approve: true });
    const representatives = await db.select().from(schema.agencyRepresentatives).where(eq(schema.agencyRepresentatives.agencyId, agency.id));
    expect(representatives).toHaveLength(1);
    expect(representatives[0]).toMatchObject({ userId: claimant, position: "Agency Director", revokedAt: null });
    expect((await audits("profile_claim.approve"))[0]).toMatchObject({
      entityId: claim!.id, details: { targetType: "agency", outcome: "claimed", role: "mother_agency", position: "Agency Director" },
    });
  });

  test("merges an existing model profile, moving slug, references and placeholder history", async () => {
    const agency = await makeAgency("mother");
    const otherAgency = await makeAgency("mother");
    const placeholder = await makePlaceholder("represented_model");
    const photo = await uploadImage(placeholder, "profile_image");
    const placeholderFile = await upload(placeholder, "claim");
    const target = await makeModelTarget(placeholder, {
      slug: "radi-public-slug", professionalName: "Radi Target", country: "BG", city: "Sofia",
      bio: "Target bio", experience: "Target experience", portfolioUrl: "https://target-portfolio.com", instagramUrl: "https://instagram.com/target",
      motherAgencyId: agency.id, profileImageFileId: photo, visibility: "members", dateOfBirth: "1990-01-01", legalName: "Target Legal",
    });
    const survivor = await makeModel(claimant, "1995-03-04");
    await db.update(schema.modelProfiles).set({
      professionalName: "Radi Radev", country: "BG", city: null, showCity: false, bio: "", experience: "Claimant experience",
      portfolioUrl: null, instagramUrl: null, profileImageFileId: null, motherAgencyId: null, visibility: "private",
    }).where(eq(schema.modelProfiles.id, survivor.id));
    await db.update(schema.modelPrivate).set({ legalName: "Claimant Legal" }).where(eq(schema.modelPrivate.modelProfileId, survivor.id));

    const [claimantRelationship] = await db.insert(schema.professionalRelationships).values({
      userId: claimant, role: "represented_model", targetAgencyId: agency.id, kind: "representation", startedOn: "2024-01-01",
      description: "Claimant representation relationship.", status: "verified",
    }).returning();
    const [duplicateRelationship] = await db.insert(schema.professionalRelationships).values({
      userId: placeholder, role: "represented_model", targetAgencyId: agency.id, kind: "representation", startedOn: "2025-01-01",
      description: "Placeholder duplicate relationship.", status: "verified",
    }).returning();
    const [movedRelationship] = await db.insert(schema.professionalRelationships).values({
      userId: placeholder, role: "represented_model", targetAgencyId: otherAgency.id, kind: "representation", startedOn: "2025-02-01",
      description: "Placeholder other relationship.", status: "verified",
    }).returning();
    const [agencyReview] = await db.insert(schema.agencyReviews).values({
      reviewerId: placeholder, reviewerRole: "represented_model", agencyId: agency.id, relationshipId: duplicateRelationship!.id,
      title: "Agency review title", body: "Agency review body", status: "published", publishedAt: new Date(),
    }).returning();
    const reviewer = await makeUser({ roles: ["mother_agency"] });
    const [aboutTargetRelationship] = await db.insert(schema.professionalRelationships).values({
      userId: reviewer, role: "mother_agency", targetModelId: target.id, kind: "representation", startedOn: "2025-01-01",
      description: "Relationship about the target model.", status: "verified",
    }).returning();
    const [aboutTargetReview] = await db.insert(schema.modelReviews).values({
      reviewerId: reviewer, reviewerRole: "mother_agency", modelId: target.id, relationshipId: aboutTargetRelationship!.id,
      title: "Model review title", body: "Model review body", status: "published", publishedAt: new Date(),
    }).returning();
    const otherModel = await makeModel(await makeUser());
    const [placeholderReviewRelationship] = await db.insert(schema.professionalRelationships).values({
      userId: placeholder, role: "mother_agency", targetModelId: otherModel.id, kind: "representation", startedOn: "2025-01-01",
      description: "Placeholder review relationship.", status: "verified",
    }).returning();
    const [placeholderReview] = await db.insert(schema.modelReviews).values({
      reviewerId: placeholder, reviewerRole: "mother_agency", modelId: otherModel.id, relationshipId: placeholderReviewRelationship!.id,
      title: "Placeholder review", body: "Placeholder review body", status: "published", publishedAt: new Date(),
    }).returning();
    const [dispute] = await db.insert(schema.reviewDisputes).values({
      agencyReviewId: agencyReview!.id, openedBy: placeholder, reason: "Dispute reason", statement: "Dispute statement for the synthetic test.",
    }).returning();
    const [campaign] = await db.insert(schema.campaignRecords).values({
      modelId: target.id, title: "Target campaign", category: "fashion", year: 2025, status: "verified",
    }).returning();
    await db.insert(schema.sessions).values({
      id: `placeholder-session-${randomUUID()}`, token: `token-${randomUUID()}`, userId: placeholder, expiresAt: new Date(Date.now() + 3_600_000),
    });

    const { id } = await submitClaim(claimant, "model", target.id);
    await decideClaim(staff, id, { approve: true });

    const [after] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, survivor.id));
    expect(after).toMatchObject({
      slug: "radi-public-slug", professionalName: "Radi Radev", country: "BG", city: "Sofia", bio: "Target bio",
      experience: "Claimant experience", portfolioUrl: "https://target-portfolio.com", instagramUrl: "https://instagram.com/target",
      motherAgencyId: agency.id, profileImageFileId: photo, visibility: "members", claimable: false,
    });
    expect(await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, target.id))).toEqual([]);
    expect((await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, survivor.id)))[0]).toMatchObject({
      dateOfBirth: "1995-03-04", legalName: "Claimant Legal",
    });
    expect(await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, target.id))).toEqual([]);

    expect((await db.select().from(schema.modelReviews).where(eq(schema.modelReviews.id, aboutTargetReview!.id)))[0]).toMatchObject({
      modelId: survivor.id, reviewerId: reviewer,
    });
    expect((await db.select().from(schema.modelReviews).where(eq(schema.modelReviews.id, placeholderReview!.id)))[0]).toMatchObject({
      reviewerId: claimant, modelId: otherModel.id,
    });
    expect((await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, aboutTargetRelationship!.id)))[0]!.targetModelId).toBe(survivor.id);

    const [duplicateAfter] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, duplicateRelationship!.id));
    expect(duplicateAfter!.userId).toBe(claimant);
    expect(duplicateAfter!.archivedAt).toBeInstanceOf(Date);
    const [claimantRelationshipAfter] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, claimantRelationship!.id));
    expect(claimantRelationshipAfter).toMatchObject({ userId: claimant, archivedAt: null });
    const [movedRelationshipAfter] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, movedRelationship!.id));
    expect(movedRelationshipAfter).toMatchObject({ userId: claimant, archivedAt: null });

    expect((await db.select().from(schema.agencyReviews).where(eq(schema.agencyReviews.id, agencyReview!.id)))[0]!.reviewerId).toBe(claimant);
    expect((await db.select().from(schema.reviewDisputes).where(eq(schema.reviewDisputes.id, dispute!.id)))[0]!.openedBy).toBe(claimant);
    expect((await db.select().from(schema.campaignRecords).where(eq(schema.campaignRecords.id, campaign!.id)))[0]!.modelId).toBe(survivor.id);
    expect((await db.select().from(schema.files).where(eq(schema.files.id, photo)))[0]!.ownerId).toBe(claimant);
    expect((await db.select().from(schema.files).where(eq(schema.files.id, placeholderFile)))[0]!.ownerId).toBe(claimant);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, placeholder))).toEqual([]);
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, placeholder))).toEqual([]);
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, placeholder))).toEqual([]);
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).map((row) => row.role)).toEqual(["represented_model"]);
    expect((await audits("profile_claim.approve"))[0]).toMatchObject({
      actorId: staff, asStaff: true, entityType: "profile_claim", entityId: id,
      details: { targetType: "model", outcome: "merged", survivorId: survivor.id, role: "represented_model", duplicateRelationshipsArchived: 1, placeholderDeleted: true },
    });
    expect((await audits("model.claim"))[0]).toMatchObject({
      actorId: staff, asStaff: true, entityType: "model", entityId: survivor.id, details: { claimId: id, targetId: target.id, outcome: "merged", role: "represented_model" },
    });
    const mine = await myProfileClaims(db, claimant);
    expect(mine[0]).toMatchObject({ id, status: "verified", editHref: "/app/profile" });
    expect(mine[0]!.target).toMatchObject({ id: survivor.id, displayName: "Radi Radev", link: "/models/radi-public-slug" });
    const adminAll = await adminProfileClaims(db, { status: "all", page: 1 });
    expect(adminAll.rows.find((row) => row.id === id)?.target).toMatchObject({ id: survivor.id, displayName: "Radi Radev", link: "/models/radi-public-slug" });
    expect((await profileClaimForStaff(db, id))?.target).toMatchObject({ id: survivor.id, displayName: "Radi Radev", link: "/models/radi-public-slug" });
  });

  test("merges existing photographer and brand profiles, preferring claimant values and filling gaps", async () => {
    const photographerOwner = await makePlaceholder("photographer");
    const photographerPhoto = await uploadImage(photographerOwner, "profile_image");
    await makePhotographerTarget(photographerOwner, {
      professionalName: "Target Photographer", country: "IT", city: "Milan", portfolioUrl: "https://target-photo.com",
      profileImageFileId: photographerPhoto, visibility: "members",
    });
    await db.insert(schema.photographerProfiles).values({
      userId: claimant, professionalName: "Claimant Photographer", country: "BG", city: null, portfolioUrl: "",
      profileImageFileId: null, visibility: "private",
    });
    const photographerClaim = await submitClaim(claimant, "photographer", photographerOwner);
    await decideClaim(staff, photographerClaim.id, { approve: true });
    const [photographer] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, claimant));
    expect(photographer).toMatchObject({
      professionalName: "Claimant Photographer", country: "BG", city: "Milan", portfolioUrl: "https://target-photo.com",
      profileImageFileId: photographerPhoto, visibility: "members", claimable: false,
    });
    expect(await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, photographerOwner))).toEqual([]);
    expect((await db.select().from(schema.files).where(eq(schema.files.id, photographerPhoto)))[0]!.ownerId).toBe(claimant);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, photographerOwner))).toEqual([]);
    expect((await audits("profile_claim.approve")).at(-1)!.details).toMatchObject({
      targetType: "photographer", outcome: "merged", survivorId: claimant, role: "photographer", placeholderDeleted: true,
    });

    const brandOwner = await makePlaceholder("brand_client");
    const brandPhoto = await uploadImage(brandOwner, "profile_image");
    await makeBrandTarget(brandOwner, {
      companyName: "Target Brand", country: "IT", website: "https://target-brand.com", representativeName: "Target Rep",
      position: "CMO", profileImageFileId: brandPhoto, visibility: "members",
    });
    await db.insert(schema.brandClientProfiles).values({
      userId: other, companyName: "Claimant Brand", country: "DE", website: null, representativeName: "Claimant Rep",
      position: "CEO", profileImageFileId: null, visibility: "private",
    });
    const brandClaim = await submitClaim(other, "brand", brandOwner);
    await decideClaim(staff, brandClaim.id, { approve: true });
    const [brand] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, other));
    expect(brand).toMatchObject({
      companyName: "Claimant Brand", country: "DE", website: "https://target-brand.com", representativeName: "Claimant Rep",
      position: "CEO", profileImageFileId: brandPhoto, visibility: "members", claimable: false,
    });
    expect(await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, brandOwner))).toEqual([]);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, brandOwner))).toEqual([]);
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, other))).map((row) => row.role)).toEqual(["brand_client"]);
    expect((await audits("profile_claim.approve")).at(-1)!.details).toMatchObject({
      targetType: "brand", outcome: "merged", survivorId: other, role: "brand_client", placeholderDeleted: true,
    });
  });

  test("a photographer or brand that was already reviewed can be claimed, with or without a profile of one's own", async () => {
    for (const type of ["photographer", "brand"] as const) {
      const [profiles, reviews, target, makeTarget, role] = type === "photographer"
        ? [schema.photographerProfiles, schema.photographerReviews, "targetPhotographerId", makePhotographerTarget, "photographer"] as const
        : [schema.brandClientProfiles, schema.brandReviews, "targetBrandId", makeBrandTarget, "brand_client"] as const;
      for (const ownProfile of [false, true]) {
        const placeholder = await makePlaceholder(role);
        await makeTarget(placeholder);
        const reviewer = await makeUser({ roles: ["represented_model"] });
        const [relationship] = await db.insert(schema.professionalRelationships).values({
          userId: reviewer, role: "represented_model", [target]: placeholder, kind: "booking", startedOn: "2025-01-01", description: "Synthetic verified relationship.", status: "verified",
        }).returning();
        const text = { reviewerId: reviewer, reviewerRole: "represented_model" as const, relationshipId: relationship!.id, title: "Synthetic review", body: "Synthetic review body.", status: "published" as const };
        if (type === "photographer") await db.insert(schema.photographerReviews).values({ ...text, photographerId: placeholder });
        else await db.insert(schema.brandReviews).values({ ...text, brandId: placeholder });

        const person = await makeUser();
        if (ownProfile) await makeTarget(person, { claimable: false });
        const claim = await submitClaim(person, type, placeholder);
        expect([type, ownProfile, await outcome(decideClaim(staff, claim.id, { approve: true }))]).toEqual([type, ownProfile, "ok"]);
        expect((await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, relationship!.id)))[0]).toMatchObject({ [target]: person });
        expect((await db.select().from(reviews).where(eq(reviews.relationshipId, relationship!.id)))[0]).toMatchObject({ [`${type}Id`]: person, status: "published" });
        expect(await db.$count(profiles, eq(profiles.userId, person))).toBe(1);
        expect(await db.$count(schema.users, eq(schema.users.id, placeholder))).toBe(0);
      }
    }
  });

  test("copies a missing private row and keeps minor model profiles private", async () => {
    const target = await makeModelTarget(await makePlaceholder(), { dateOfBirth: "2012-06-01", visibility: "members" });
    const [existing] = await db.insert(schema.modelProfiles).values({
      userId: claimant, slug: "young-claimant-model", professionalName: "Young Model", country: "BG", visibility: "members",
    }).returning();
    const { id } = await submitClaim(claimant, "model", target.id);
    await decideClaim(staff, id, { approve: true });
    const [after] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, existing!.id));
    expect(after).toMatchObject({ visibility: "private", claimable: false });
    expect((await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, existing!.id)))[0]).toMatchObject({ dateOfBirth: "2012-06-01" });
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).map((row) => row.role)).toEqual(["freelance_model"]);
  });

  test("refuses to merge into an archived claimant profile", async () => {
    const target = await makeModelTarget(await makePlaceholder());
    const survivor = await makeModel(claimant);
    await db.update(schema.modelProfiles).set({ archivedAt: new Date() }).where(eq(schema.modelProfiles.id, survivor.id));
    const { id } = await submitClaim(claimant, "model", target.id);
    expect(await outcome(decideClaim(staff, id, { approve: true }))).toBe("wrong_state");
    expect((await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id)))[0]).toMatchObject({ status: "pending", decidedBy: null, decidedAt: null });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, target.id)))[0]).toMatchObject({ claimable: true, userId: expect.any(String) });
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).toEqual([]);
    expect(await audits("profile_claim.approve")).toEqual([]);

    const photographerOwner = await makePlaceholder("photographer");
    await makePhotographerTarget(photographerOwner);
    await db.insert(schema.photographerProfiles).values({
      userId: claimant, professionalName: "Archived Photographer", country: "BG", portfolioUrl: "https://archived-photo.com", archivedAt: new Date(),
    });
    const photographerClaim = await submitClaim(claimant, "photographer", photographerOwner);
    expect(await outcome(decideClaim(staff, photographerClaim.id, { approve: true }))).toBe("wrong_state");
    expect((await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, photographerOwner)))[0]).toMatchObject({ claimable: true });
  });

  test("refuses approval when the target became ineligible after submission", async () => {
    const target = await makeModelTarget(await makePlaceholder());
    const { id } = await submitClaim(claimant, "model", target.id);
    await db.update(schema.modelProfiles).set({ archivedAt: new Date() }).where(eq(schema.modelProfiles.id, target.id));
    expect(await outcome(decideClaim(staff, id, { approve: true }))).toBe("wrong_state");
    await db.update(schema.modelProfiles).set({ archivedAt: null, claimable: false }).where(eq(schema.modelProfiles.id, target.id));
    expect(await outcome(decideClaim(staff, id, { approve: true }))).toBe("wrong_state");
    expect((await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id)))[0]).toMatchObject({ status: "pending" });
    await db.update(schema.modelProfiles).set({ claimable: true }).where(eq(schema.modelProfiles.id, target.id));
    await decideClaim(staff, id, { approve: true });
    expect((await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id)))[0]!.status).toBe("verified");
  });

  test("staff cannot decide their own claim and a decided claim cannot be decided again", async () => {
    const target = await makeModelTarget(await makePlaceholder());
    const { id } = await submitClaim(staff, "model", target.id);
    expect(await outcome(decideClaim(staff, id, { approve: true }))).toBe("conflict_of_interest");
    expect((await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id)))[0]!.status).toBe("pending");
    const otherStaff = await makeUser({ staff: ["verification_reviewer"] });
    await decideClaim(otherStaff, id, { approve: true });
    expect(await outcome(decideClaim(otherStaff, id, { approve: true }))).toBe("wrong_state");
    expect(await outcome(decideClaim(otherStaff, id, { approve: false, reason }))).toBe("wrong_state");
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, staff))).filter((row) => row.role === "freelance_model" || row.role === "represented_model")).toHaveLength(1);
  });

  test("approves a claimed target directly through the shared merge helper", async () => {
    const placeholder = await makePlaceholder();
    const target = await makeModelTarget(placeholder, { slug: "direct-merge-slug", professionalName: "Direct Model" });
    expect(await outcome(approveClaimedProfile(db, await actorFor(staff), {
      claimantId: claimant, targetType: "model", targetId: target.id, claimId: "not-a-uuid",
    }))).toBe("not_found");
    const decision = await approveClaimedProfile(db, await actorFor(staff), {
      claimantId: claimant, targetType: "model", targetId: target.id, reason,
    });
    expect(decision).toMatchObject({
      claimId: null, approved: true, claimantId: claimant, targetType: "model", targetId: target.id,
      role: "freelance_model", outcome: "transferred", survivorId: target.id, placeholderDeleted: true,
    });
    const [moved] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, target.id));
    expect(moved).toMatchObject({ userId: claimant, slug: "direct-merge-slug", claimable: false });
    expect(await db.select().from(schema.users).where(eq(schema.users.id, placeholder))).toEqual([]);
    expect(await db.select().from(schema.profileClaims)).toEqual([]);
    expect((await audits("model.claim"))[0]).toMatchObject({
      actorId: staff, asStaff: true, entityType: "model", entityId: target.id, details: { claimId: null, targetId: target.id, outcome: "transferred" },
    });
  });

  test("keeps the claimant appeal when the placeholder has a conflicting appeal on the same dispute", async () => {
    const placeholder = await makePlaceholder();
    const target = await makeModelTarget(placeholder);
    const reviewer = await makeUser({ roles: ["mother_agency"] });
    const reviewedModel = await makeModel(await makeUser());
    const { review } = await addModelReviewFor(reviewedModel.id, reviewer);
    const [dispute] = await db.insert(schema.reviewDisputes).values({
      modelReviewId: review.id, openedBy: reviewer, reason: "Dispute reason", statement: "Dispute statement for the synthetic test.",
    }).returning();
    const [claimantAppeal] = await db.insert(schema.reviewAppeals).values({
      disputeId: dispute!.id, openedBy: claimant, grounds: "Claimant grounds for appeal.", status: "open",
    }).returning();
    const [placeholderAppeal] = await db.insert(schema.reviewAppeals).values({
      disputeId: dispute!.id, openedBy: placeholder, grounds: "Placeholder grounds for appeal.", status: "open",
    }).returning();
    const evidenceFile = await upload(placeholder, "claim");
    await db.insert(schema.reviewEvidence).values({ fileId: evidenceFile, appealId: placeholderAppeal!.id });

    await approveClaimedProfile(db, await actorFor(staff), { claimantId: claimant, targetType: "model", targetId: target.id });

    expect(await db.select().from(schema.reviewAppeals).where(eq(schema.reviewAppeals.id, placeholderAppeal!.id))).toEqual([]);
    expect((await db.select().from(schema.reviewAppeals).where(eq(schema.reviewAppeals.id, claimantAppeal!.id)))[0]).toMatchObject({
      openedBy: claimant, disputeId: dispute!.id, grounds: "Claimant grounds for appeal.",
    });
    expect((await db.select().from(schema.reviewEvidence).where(eq(schema.reviewEvidence.fileId, evidenceFile)))[0]).toMatchObject({ appealId: claimantAppeal!.id });
    expect(await db.select().from(schema.users).where(eq(schema.users.id, placeholder))).toEqual([]);
  });

  test("concurrent decisions on one claim apply it once", async () => {
    const target = await makeModelTarget(await makePlaceholder());
    const { id } = await submitClaim(claimant, "model", target.id);
    const secondStaff = await makeUser({ staff: ["verification_reviewer"] });
    const results = await Promise.all([outcome(decideClaim(staff, id, { approve: true })), outcome(decideClaim(secondStaff, id, { approve: true }))]);
    expect(results.sort()).toEqual(["ok", "wrong_state"]);
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).map((row) => row.role)).toEqual(["freelance_model"]);
  });

  test("agency claim approval clears claimable and rejects a pending generic profile claim", async () => {
    const agency = await makeAgencyTarget("mother");
    const genericClaimant = await makeUser({ name: "Generic Claimant" });
    const genericClaim = await submitClaim(genericClaimant, "agency", agency.id);
    const agencyClaimant = await makeUser({ roles: ["mother_agency"], paid: false });
    const agencyClaim = await call<{ id: string }>(agencyClaimant, "POST", `/agencies/${agency.id}/claims`, {
      position: "Director", statement: "I am the registered director of this agency.", files: [await upload(agencyClaimant, "claim")],
    });
    await call(staff, "POST", `/admin/claims/${agencyClaim.id}/decide`, { approve: true });

    const [agencyAfter] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id));
    expect(agencyAfter).toMatchObject({ claimable: false });
    expect(agencyAfter!.claimedAt).toBeInstanceOf(Date);
    expect(agencyAfter!.businessVerifiedAt).toBeInstanceOf(Date);
    expect(await db.select().from(schema.agencyRepresentatives).where(and(
      eq(schema.agencyRepresentatives.agencyId, agency.id), eq(schema.agencyRepresentatives.userId, agencyClaimant),
    ))).toHaveLength(1);
    const [genericAfter] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, genericClaim.id));
    expect(genericAfter).toMatchObject({ status: "rejected", decidedBy: staff });
    expect(genericAfter!.reason).toBeTruthy();
    expect(genericAfter!.decidedAt).toBeInstanceOf(Date);
    const [storedAgencyClaim] = await db.select().from(schema.agencyClaims).where(eq(schema.agencyClaims.id, agencyClaim.id));
    expect(storedAgencyClaim!.status).toBe("verified");
    expect((await audits("profile_claim.reject"))[0]).toMatchObject({
      actorId: staff, asStaff: true, entityType: "profile_claim", entityId: genericClaim.id, details: { supersededByAgencyClaim: agencyClaim.id },
    });
    expect((await notificationsFor(genericClaimant)).map((notice) => notice.type)).toContain("profile_claim_rejected");
    expect((await notificationsFor(agencyClaimant)).map((notice) => notice.type)).toContain("claim_decided");
    expect(await outcome(submitClaim(genericClaimant, "agency", agency.id))).toBe("wrong_state");
  });
});

describe("profile claim queries and helpers", () => {
  let claimant: string, staff: string;

  beforeEach(async () => {
    await reset();
    claimant = await makeUser({ name: "Claims Claimant" });
    staff = await makeUser({ staff: ["verification_reviewer"], name: "Claims Staff" });
  });

  test("detects claimable owners and resolves every target type", async () => {
    const placeholder = await makePlaceholder();
    expect(await isClaimableOwner(db, placeholder)).toBe(true);
    const seeded = await makeUser();
    await db.update(schema.users).set({ email: `seeded-${randomUUID()}@staging.example.test` }).where(eq(schema.users.id, seeded));
    expect(await isClaimableOwner(db, seeded)).toBe(true);
    await db.insert(schema.accounts).values({ id: randomUUID(), accountId: seeded, providerId: "credential", userId: seeded, password: "hash" });
    expect(await isClaimableOwner(db, seeded)).toBe(true);
    expect(await isClaimableOwner(db, await makeLoginOwner())).toBe(false);
    const plain = await makeUser();
    await db.update(schema.users).set({ email: `plain-${randomUUID()}@people.com` }).where(eq(schema.users.id, plain));
    expect(await isClaimableOwner(db, plain)).toBe(true);

    const model = await makeModelTarget(placeholder, { slug: "helper-slug", professionalName: "Helper Model" });
    expect(await resolveClaimTarget(db, "model", model.id)).toMatchObject({
      type: "model", id: model.id, key: model.id, displayName: "Helper Model", link: "/models/helper-slug",
      ownerUserId: placeholder, ownerUserIds: [placeholder], ownerIsPlaceholder: true, archived: false, claimable: true,
    });
    expect(await resolveClaimTarget(db, "model", "helper-slug")).toMatchObject({ id: model.id, displayName: "Helper Model" });
    expect(await resolveClaimTarget(db, "model", "not-a-uuid")).toBeNull();
    expect(await resolveClaimTarget(db, "model", randomUUID())).toBeNull();

    const photographerOwner = await makePlaceholder("photographer");
    await makePhotographerTarget(photographerOwner, { professionalName: "Helper Photographer" });
    expect(await resolveClaimTarget(db, "photographer", photographerOwner)).toMatchObject({
      type: "photographer", id: photographerOwner, displayName: "Helper Photographer", link: `/photographers/${photographerOwner}`,
      ownerUserIds: [photographerOwner], ownerIsPlaceholder: true,
    });

    const brandOwner = await makePlaceholder("brand_client");
    await makeBrandTarget(brandOwner, { companyName: "Helper Brand" });
    expect(await resolveClaimTarget(db, "brand", brandOwner)).toMatchObject({
      type: "brand", id: brandOwner, displayName: "Helper Brand", link: `/brands/${brandOwner}`,
      ownerUserIds: [brandOwner], ownerIsPlaceholder: true,
    });

    const agency = await makeAgencyTarget("mother", { name: "Helper Agency" });
    expect(await resolveClaimTarget(db, "agency", agency.id)).toMatchObject({
      type: "agency", id: agency.id, displayName: "Helper Agency", link: `/agencies/${agency.slug}`,
      ownerUserId: null, ownerUserIds: [], ownerIsPlaceholder: true, agencyKind: "mother",
    });
    const representative = await makeLoginOwner();
    await db.insert(schema.agencyRepresentatives).values({ agencyId: agency.id, userId: representative });
    expect(await resolveClaimTarget(db, "agency", agency.id)).toMatchObject({ ownerIsPlaceholder: false, ownerUserIds: [representative] });
  });

  test("classifies placeholder emails by domain and ignores erased accounts", async () => {
    for (const email of ["user@example.com", "user@example.org", "user@example.net", "user@sub.example.com", "seeded@staging.example.test", "unclaimed-id@unclaimed.invalid", "example.com"]) {
      expect(isPlaceholderOwnerEmail(email)).toBe(true);
    }
    for (const email of ["example.com@people.com", "user@myexample.com", "former-id@erased.invalid", "former-id@erased.invalid ", "real@people.com"]) {
      expect(isPlaceholderOwnerEmail(email)).toBe(false);
    }
    const exampleLogin = await makeLoginOwner();
    await db.update(schema.users).set({ email: "user@example.com" }).where(eq(schema.users.id, exampleLogin));
    expect(await isClaimableOwner(db, exampleLogin)).toBe(true);
    const exampleLocalPart = await makeLoginOwner();
    await db.update(schema.users).set({ email: "example.com@people.com" }).where(eq(schema.users.id, exampleLocalPart));
    expect(await isClaimableOwner(db, exampleLocalPart)).toBe(false);
  });

  test("lists claims for the claimant and claims staff with evidence and target summaries", async () => {
    const target = await makeModelTarget(await makePlaceholder(), { slug: "queue-model", professionalName: "Queue Model" });
    const file = await upload(claimant, "claim");
    const { id } = await call<{ id: string }>(claimant, "POST", "/claims", { targetType: "model", targetId: target.id, statement, files: [file] });

    const mine = await myProfileClaims(db, claimant);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id, targetType: "model", targetId: target.id, status: "pending", reason: null, editHref: null });
    expect(mine[0]!.target).toMatchObject({ id: target.id, displayName: "Queue Model", link: "/models/queue-model" });

    const admin = await adminProfileClaims(db, { status: "pending", page: 1 });
    expect(admin.total).toBe(1);
    const row = admin.rows[0]!;
    expect(row).toMatchObject({ id, claimantId: claimant, claimantName: "Claims Claimant", statement, status: "pending" });
    expect(row.claimantEmail).toContain("@example.test");
    expect(row.target).toMatchObject({ displayName: "Queue Model" });
    expect(row.evidence).toHaveLength(1);
    expect(row.evidence[0]).toMatchObject({ id: file, name: "synthetic.pdf" });
    expect(row.evidence[0]!.size).toBeGreaterThan(0);

    const detail = await profileClaimForStaff(db, id);
    expect(detail).toMatchObject({ id, claimantId: claimant, statement, status: "pending" });
    expect(detail!.evidence.map((item) => item.id)).toEqual([file]);
    expect(await profileClaimForStaff(db, randomUUID())).toBeNull();

    await decideClaim(staff, id, { approve: false, reason: "The document could not be read." });
    expect((await adminProfileClaims(db, { status: "pending", page: 1 })).total).toBe(0);
    expect((await adminProfileClaims(db, { status: "all", page: 1 })).rows.map((item) => item.id)).toEqual([id]);
    expect((await myProfileClaims(db, claimant))[0]).toMatchObject({ status: "rejected", reason: "The document could not be read.", editHref: null });
  });
});

async function seedVelisheRadi(options: { claimable?: boolean } = {}) {
  const agency = await makeAgency("mother");
  await db.update(schema.agencyProfiles).set({
    slug: "velishe-model-management", name: "Velishe Model Management", country: "BG", city: "Sofia",
    listed: true, claimedAt: new Date(), businessVerifiedAt: new Date(),
  }).where(eq(schema.agencyProfiles.id, agency.id));
  const staff = await makeUser({ staff: ["verification_reviewer"], name: "Staging Moderator" });
  await db.update(schema.users).set({ email: "moderator@staging.example.test" }).where(eq(schema.users.id, staff));

  const rosterUser = async (slug: string, name: string) => {
    const userId = `seed_${randomUUID()}`;
    await db.insert(schema.users).values({ id: userId, name, email: `model-${slug}@staging.example.test`, emailVerified: true });
    await db.insert(schema.userRoles).values({ userId, role: "represented_model", grantedBy: "seed-staging" });
    await db.insert(schema.memberships).values({ userId, product: "represented_model", status: "active" });
    return userId;
  };
  const rosterRelationship = (userId: string) => db.insert(schema.professionalRelationships).values({
    userId, role: "represented_model", targetAgencyId: agency.id, kind: "representation", startedOn: "2025-02-01",
    description: "Representation by Velishe Model Management, seeded from the agency's published mainboard board.",
    status: "verified", decidedBy: staff, decidedAt: new Date(),
  }).returning();

  const radiUser = await rosterUser("radi", "Radi");
  const photo = await uploadImage(radiUser, "profile_image");
  const [target] = await db.insert(schema.modelProfiles).values({
    userId: radiUser, slug: "radi", professionalName: "Radi", country: "BG", city: "Sofia",
    motherAgencyId: agency.id, visibility: "members", synthetic: false, claimable: options.claimable ?? true,
    bio: "Radi is represented by Velishe Model Management on the mainboard board.",
    experience: "Mainboard", instagramUrl: "https://www.instagram.com/radi.model/", profileImageFileId: photo,
  }).returning();
  const [relationship] = await rosterRelationship(radiUser);

  const rayaUser = await rosterUser("raya", "Raya");
  const [raya] = await db.insert(schema.modelProfiles).values({
    userId: rayaUser, slug: "raya", professionalName: "Raya", country: "BG", city: "Sofia",
    motherAgencyId: agency.id, visibility: "members", synthetic: false, claimable: false,
    bio: "Raya is represented by Velishe Model Management on the mainboard board.", experience: "Mainboard",
  }).returning();
  await rosterRelationship(rayaUser);

  const claimant = await makeUser({ name: "Radi Radev" });
  await db.update(schema.users).set({ email: "radevrk@gmail.com" }).where(eq(schema.users.id, claimant));
  await db.insert(schema.accounts).values({ id: randomUUID(), accountId: claimant, providerId: "credential", userId: claimant, password: "hash" });
  await db.insert(schema.userRoles).values({ userId: claimant, role: "represented_model", grantedBy: "application-review" });
  await db.insert(schema.applications).values({
    userId: claimant, role: "represented_model", status: "approved", dateOfBirth: "1998-07-14",
    answers: {
      professionalName: "Radi Radev", country: "BG", city: "Sofia", portfolioUrl: "https://portfolio.example.com/radi-radev",
      experience: "Private application experience.", motherAgencyName: "Velishe Model Management",
      motherAgencyCountry: "BG", representedSince: "2024-01-01",
    },
    submittedAt: new Date(), decidedAt: new Date(), decidedBy: staff,
  });
  const [survivor] = await db.insert(schema.modelProfiles).values({
    userId: claimant, slug: "radi-radev-3f9a1c", professionalName: "Radi Radev", country: "BG", city: "Sofia",
    showCity: false, bio: "", experience: "Private application experience.",
    portfolioUrl: "https://portfolio.example.com/radi-radev", instagramUrl: null,
    motherAgencyId: null, visibility: "private", synthetic: false,
  }).returning();
  await db.insert(schema.modelPrivate).values({ modelProfileId: survivor!.id, dateOfBirth: "1998-07-14" });

  return { agency, staff, radiUser, target: target!, relationship: relationship!, photo, raya: raya!, claimant, survivor: survivor! };
}

describe("Radi-style Velishe roster merge", () => {
  beforeEach(reset);

  test("merges the seeded placeholder into the private application profile through claim approval", async () => {
    const seeded = await seedVelisheRadi();
    const { id } = await submitClaim(seeded.claimant, "model", seeded.target.id);
    await decideClaim(seeded.staff, id, { approve: true });

    const [after] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, seeded.survivor.id));
    expect(after).toMatchObject({
      userId: seeded.claimant, slug: "radi", professionalName: "Radi Radev", country: "BG", city: "Sofia",
      bio: "Radi is represented by Velishe Model Management on the mainboard board.",
      experience: "Private application experience.", portfolioUrl: "https://portfolio.example.com/radi-radev",
      instagramUrl: "https://www.instagram.com/radi.model/", profileImageFileId: seeded.photo,
      motherAgencyId: seeded.agency.id, visibility: "members", claimable: false, showCity: false,
    });
    expect(await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, seeded.target.id))).toEqual([]);
    expect(await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.slug, "radi-radev-3f9a1c"))).toEqual([]);
    expect(await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, seeded.target.id))).toEqual([]);
    expect((await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, seeded.survivor.id)))[0])
      .toMatchObject({ dateOfBirth: "1998-07-14", legalName: null });

    const relationships = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.userId, seeded.claimant));
    expect(relationships).toHaveLength(1);
    expect(relationships[0]).toMatchObject({
      id: seeded.relationship.id, userId: seeded.claimant, role: "represented_model",
      targetAgencyId: seeded.agency.id, status: "verified", archivedAt: null,
    });
    expect((await db.select().from(schema.files).where(eq(schema.files.id, seeded.photo)))[0]!.ownerId).toBe(seeded.claimant);
    expect(await db.select().from(schema.files).where(eq(schema.files.ownerId, seeded.radiUser))).toEqual([]);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, seeded.radiUser))).toEqual([]);
    expect(await db.select().from(schema.memberships).where(eq(schema.memberships.userId, seeded.radiUser))).toEqual([]);
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, seeded.radiUser))).toEqual([]);
    const roles = await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, seeded.claimant));
    expect(roles).toHaveLength(1);
    expect(roles[0]).toMatchObject({ role: "represented_model", grantedBy: seeded.staff, revokedAt: null });
    expect(await db.select().from(schema.memberships).where(eq(schema.memberships.userId, seeded.claimant))).toEqual([]);
    expect((await db.select().from(schema.applications).where(eq(schema.applications.userId, seeded.claimant)))[0]!.status).toBe("approved");

    expect((await audits("profile_claim.approve"))[0]).toMatchObject({
      actorId: seeded.staff, asStaff: true, entityType: "profile_claim", entityId: id,
      details: {
        targetType: "model", outcome: "merged", survivorId: seeded.survivor.id, role: "represented_model",
        duplicateRelationshipsArchived: 0, placeholderDeleted: true,
      },
    });
    expect((await audits("model.claim"))[0]).toMatchObject({
      actorId: seeded.staff, asStaff: true, entityType: "model", entityId: seeded.survivor.id,
      details: { claimId: id, targetId: seeded.target.id, outcome: "merged", role: "represented_model" },
    });
    expect((await notificationsFor(seeded.claimant)).map((notice) => notice.type)).toContain("profile_claim_approved");
    expect(await resolveClaimTarget(db, "model", "radi")).toMatchObject({
      id: seeded.survivor.id, displayName: "Radi Radev", link: "/models/radi",
      claimable: false, ownerIsPlaceholder: false,
    });
    expect((await myProfileClaims(db, seeded.claimant))[0]).toMatchObject({
      id, status: "verified", editHref: "/app/profile",
      target: { id: seeded.survivor.id, displayName: "Radi Radev", link: "/models/radi" },
    });
  });
});

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const stageScript = fileURLToPath(new URL("../../scripts/stage-velishe-claims.ts", import.meta.url));

async function runStageScript(args: string[]) {
  const host = new URL(process.env.DATABASE_URL!).hostname;
  const remote = ["localhost", "127.0.0.1", "::1"].includes(host) ? [] : ["--allow-remote"];
  const proc = Bun.spawn([process.execPath, "run", stageScript, ...remote, ...args], {
    cwd: repoRoot,
    env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL!, SMTP_HOST: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { code, stdout, stderr };
}

describe("stage-velishe-claims script", () => {
  beforeEach(reset);

  const args = (overrides: Record<string, string> = {}) => {
    const values = {
      "--claimant-email": "radevrk@gmail.com", "--model-slug": "radi", "--staff-email": "moderator@staging.example.test",
      ...overrides,
    };
    return Object.entries(values).flat();
  };

  test("prints a dry-run plan by default, then applies idempotently and skips real owners", async () => {
    const seeded = await seedVelisheRadi({ claimable: false });
    const realOwner = await makeUser({ name: "Real Owner" });
    await db.update(schema.users).set({ email: "real.owner@people.com" }).where(eq(schema.users.id, realOwner));
    await db.insert(schema.accounts).values({ id: randomUUID(), accountId: realOwner, providerId: "credential", userId: realOwner, password: "hash" });
    const [realProfile] = await db.insert(schema.modelProfiles).values({
      userId: realOwner, slug: "real-claimed", professionalName: "Real Claimed", country: "BG",
      motherAgencyId: seeded.agency.id, visibility: "members", claimable: false,
    }).returning();

    const dry = await runStageScript(args());
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain("DRY RUN");
    expect(dry.stdout).toContain("mark claimable: radi");
    expect(dry.stdout).toContain("mark claimable: raya");
    expect(dry.stdout).toContain("skip non-placeholder: real-claimed");
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.slug, "radi")))[0]!.claimable).toBe(false);
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, seeded.raya.id)))[0]!.claimable).toBe(false);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, seeded.radiUser))).toHaveLength(1);
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, seeded.target.id)))[0]).toMatchObject({ claimable: false });
    expect(await audits("model.claim")).toEqual([]);

    const applied = await runStageScript(["--apply", ...args()]);
    expect(applied.code).toBe(0);
    expect(applied.stdout).toContain("APPLIED");
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.slug, "radi")))[0]).toMatchObject({
      id: seeded.survivor.id, userId: seeded.claimant, claimable: false,
      instagramUrl: "https://www.instagram.com/radi.model/", profileImageFileId: seeded.photo,
      motherAgencyId: seeded.agency.id, visibility: "members",
    });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, seeded.raya.id)))[0]!.claimable).toBe(true);
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, realProfile!.id)))[0]!.claimable).toBe(false);
    expect((await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, seeded.agency.id)))[0]!.claimable).toBe(false);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, seeded.radiUser))).toEqual([]);
    expect((await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, seeded.relationship.id)))[0]!.userId).toBe(seeded.claimant);
    expect((await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, seeded.survivor.id)))[0])
      .toMatchObject({ dateOfBirth: "1998-07-14" });
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, seeded.claimant))).map((row) => row.role)).toEqual(["represented_model"]);
    const auditsAfterApply = await audits("model.claim");
    expect(auditsAfterApply).toHaveLength(1);

    const again = await runStageScript(["--apply", ...args()]);
    expect(again.code).toBe(0);
    expect(again.stdout).toContain("already merged");
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.slug, "radi")))[0]!.userId).toBe(seeded.claimant);
    expect(await audits("model.claim")).toHaveLength(auditsAfterApply.length);
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, seeded.claimant)))).toHaveLength(1);
  });

  test("approves the claimant's existing pending claim when applying", async () => {
    const seeded = await seedVelisheRadi({ claimable: true });
    const { id: claimId } = await submitClaim(seeded.claimant, "model", seeded.target.id);
    const applied = await runStageScript(["--apply", ...args()]);
    expect(applied.code).toBe(0);
    expect(applied.stdout).toContain("approve pending claim");
    expect((await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, claimId)))[0]).toMatchObject({
      status: "verified", decidedBy: seeded.staff,
    });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.slug, "radi")))[0]).toMatchObject({
      id: seeded.survivor.id, userId: seeded.claimant,
    });
    expect(await db.select().from(schema.users).where(eq(schema.users.id, seeded.radiUser))).toEqual([]);
    expect(await audits("profile_claim.approve")).toHaveLength(1);
    expect(await audits("model.claim")).toHaveLength(1);
  });

  test("refuses a missing claimant account clearly without making changes", async () => {
    const seeded = await seedVelisheRadi({ claimable: false });
    const response = await runStageScript(["--apply", ...args({ "--claimant-email": "nobody@people.com" })]);
    expect(response.code).toBe(1);
    expect(response.stderr).toContain("No account exists for nobody@people.com");
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, seeded.target.id)))[0]).toMatchObject({ claimable: false });
    expect(await db.select().from(schema.users).where(eq(schema.users.id, seeded.radiUser))).toHaveLength(1);
    expect(await audits("model.claim")).toEqual([]);
  });
});
