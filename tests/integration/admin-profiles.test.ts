import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { agencyBySlug } from "@/lib/domain/agencies";
import { searchBrandsForStaff } from "@/lib/domain/brands";
import { STAFF_ROLES } from "@/lib/domain/constants";
import { today } from "@/lib/domain/dates";
import { modelBySlug, searchModelsForStaff } from "@/lib/domain/models";
import { searchPhotographersForStaff } from "@/lib/domain/photographers";
import { searchPublicDirectory, publicSummary } from "@/lib/domain/public-directory";
import { loadSettings } from "@/lib/domain/settings";
import { actorFor, call, db, makeAgency, makeModel, makeUser, outcome, reset, upload, uploadImage } from "./setup";

const reason = "Synthetic reason for an automated test.";
const bornYearsAgo = (years: number) => `${Number(today().slice(0, 4)) - years}${today().slice(4)}`.replace("-02-29", "-02-28");

let usersAdmin: string, claimsAdmin: string, superAdmin: string, member: string;
beforeEach(async () => {
  await reset();
  usersAdmin = await makeUser({ staff: ["membership_reviewer"], name: "Synthetic Users Admin" });
  claimsAdmin = await makeUser({ staff: ["verification_reviewer"], name: "Synthetic Claims Admin" });
  superAdmin = await makeUser({ staff: ["super_admin"], name: "Synthetic Super Admin" });
  member = await makeUser({ roles: ["represented_model"], name: "Synthetic Member" });
});

const emailOf = async (userId: string) => {
  const [row] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  return row!.email;
};
const audits = (action: string) => db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, action));

const modelBody = (overrides: Record<string, unknown> = {}) => ({
  professionalName: "Admin Model", dateOfBirth: "1990-01-02", country: "FR", city: "Paris", reason, ...overrides,
});
const photographerBody = (overrides: Record<string, unknown> = {}) => ({
  professionalName: "Admin Photographer", country: "BG", city: "Sofia", portfolioUrl: "https://portfolio.example.test", reason, ...overrides,
});
const brandBody = (overrides: Record<string, unknown> = {}) => ({
  companyName: "Admin Brand", country: "DE", website: "https://brand.example.test", representativeName: "Synthetic Representative", position: "Director", reason, ...overrides,
});
const agencyBody = (overrides: Record<string, unknown> = {}) => ({
  name: "Admin Agency", kind: "mother", country: "IT", city: "Milan", description: "Synthetic agency description.", website: "https://agency.example.test",
  markets: ["runway"], listed: true, reason, ...overrides,
});

describe("admin model creation", () => {
  test("creates a model for an existing account that already holds a model role", async () => {
    const owner = await makeUser({ roles: ["represented_model"] });
    const { id } = await call<{ id: string }>(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: await emailOf(owner), visibility: "members" }));
    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id));
    expect(profile).toMatchObject({
      userId: owner, professionalName: "Admin Model", country: "FR", city: "Paris", visibility: "members", claimable: false, archivedAt: null,
    });
    expect(profile!.slug).toStartWith("admin-model-");
    expect((await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, id)))[0]!.dateOfBirth).toBe("1990-01-02");
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, owner))).toHaveLength(1);
    expect((await audits("model.create"))[0]).toMatchObject({ actorId: usersAdmin, asStaff: true, entityType: "model", entityId: id, reason, details: { claimable: false, visibility: "members", placeholder: false } });
    expect((await searchPublicDirectory(db, "model", { page: 1 })).rows.map((row) => row.id)).toEqual([id]);

    const freelance = await makeUser({ roles: ["freelance_model"] });
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: await emailOf(freelance) })))).toBe("ok");
  });

  test("requires a private date of birth and a reason", async () => {
    const owner = await makeUser({ roles: ["represented_model"] });
    const email = await emailOf(owner);
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: email, dateOfBirth: undefined })))).toBe("invalid:dateOfBirth=required");
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: email, reason: undefined })))).toBe("invalid:reason=required");
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: email, reason: "short" })))).toBe("invalid:reason=too_short");
    expect(await db.select().from(schema.modelProfiles)).toHaveLength(0);
  });

  test("refuses existing accounts without the matching role, unconfirmed accounts, reserved emails and duplicates without granting roles", async () => {
    const roleless = await makeUser();
    const rolelessEmail = await emailOf(roleless);
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: rolelessEmail })))).toBe("invalid:ownerEmail=bad_choice");
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, roleless))).toHaveLength(0);
    expect(await db.select().from(schema.modelProfiles)).toHaveLength(0);

    const unconfirmed = await makeUser({ roles: ["represented_model"] });
    await db.update(schema.users).set({ emailVerified: false }).where(eq(schema.users.id, unconfirmed));
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: await emailOf(unconfirmed) })))).toBe("invalid:ownerEmail=bad_choice");

    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: "person@unclaimed.invalid" })))).toBe("invalid:ownerEmail=bad_choice");
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ claimable: false })))).toBe("invalid:ownerEmail=required");

    const owner = await makeUser({ roles: ["represented_model"] });
    const email = await emailOf(owner);
    await call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: email }));
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: email })))).toBe("already_exists");
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, owner))).toHaveLength(1);

    const photographerOwner = await makeUser({ roles: ["photographer"] });
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: await emailOf(photographerOwner) })))).toBe("invalid:ownerEmail=bad_choice");
  });

  test("creates unowned claimable models with a non-login placeholder owner and required role", async () => {
    const { id } = await call<{ id: string }>(usersAdmin, "POST", "/admin/models", modelBody({ claimable: true, visibility: "members" }));
    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id));
    const [owner] = await db.select().from(schema.users).where(eq(schema.users.id, profile!.userId));
    expect(owner).toMatchObject({ name: "Admin Model", emailVerified: false });
    expect(owner!.email).toMatch(/^unclaimed-[0-9a-f-]+@unclaimed\.invalid$/);
    expect(profile).toMatchObject({ claimable: true, archivedAt: null, visibility: "members" });
    expect(await db.select().from(schema.accounts).where(eq(schema.accounts.userId, owner!.id))).toEqual([]);
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, owner!.id))).toEqual([]);
    expect(await db.select().from(schema.passkeys).where(eq(schema.passkeys.userId, owner!.id))).toEqual([]);
    expect(await db.select().from(schema.twoFactors).where(eq(schema.twoFactors.userId, owner!.id))).toEqual([]);
    const roles = await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, owner!.id));
    expect(roles).toMatchObject([{ role: "represented_model", grantedBy: usersAdmin, revokedAt: null }]);
    expect((await searchPublicDirectory(db, "model", { page: 1 })).rows.map((row) => row.id)).toEqual([id]);
    expect((await audits("model.create"))[0]!.details).toMatchObject({ claimable: true, placeholder: true });
  });

  test("admin model visibility follows age and blocks raising minors to members", async () => {
    await call<{ id: string }>(usersAdmin, "POST", "/admin/models", modelBody({ claimable: true, visibility: "private" }));
    expect((await searchPublicDirectory(db, "model", { page: 1 })).total).toBe(0);
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ claimable: true, dateOfBirth: bornYearsAgo(16), visibility: "members" })))).toBe("guardian_only");
    expect(await db.select().from(schema.modelProfiles)).toHaveLength(1);
    expect(await outcome(call(usersAdmin, "POST", "/admin/models", modelBody({ claimable: true, dateOfBirth: bornYearsAgo(16) })))).toBe("ok");
    const profiles = await db.select().from(schema.modelProfiles);
    expect(profiles).toHaveLength(2);
    expect(profiles.every((row) => row.visibility === "private")).toBe(true);
    expect((await searchPublicDirectory(db, "model", { page: 1 })).total).toBe(0);
  });
});

describe("admin photographer and brand creation", () => {
  test("creates profiles for existing role holders and placeholders, never granting roles to real accounts", async () => {
    const photographerOwner = await makeUser({ roles: ["photographer"] });
    const photographerEmail = await emailOf(photographerOwner);
    const createdPhotographer = await call<{ id: string }>(usersAdmin, "POST", "/admin/photographers", photographerBody({ ownerEmail: photographerEmail }));
    expect(createdPhotographer.id).toBe(photographerOwner);
    expect((await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, photographerOwner)))[0]).toMatchObject({
      visibility: "members", claimable: false, archivedAt: null, city: "Sofia",
    });
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, photographerOwner))).toHaveLength(1);
    expect((await audits("photographer.create"))[0]).toMatchObject({ actorId: usersAdmin, asStaff: true, entityType: "photographer", entityId: photographerOwner, reason });
    expect((await searchPublicDirectory(db, "photographer", { page: 1 })).rows.map((row) => row.id)).toEqual([photographerOwner]);

    const brandOwner = await makeUser({ roles: ["brand_client"] });
    const brandEmail = await emailOf(brandOwner);
    const createdBrand = await call<{ id: string }>(usersAdmin, "POST", "/admin/brands", brandBody({ ownerEmail: brandEmail }));
    expect(createdBrand.id).toBe(brandOwner);
    expect((await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, brandOwner)))[0]).toMatchObject({
      visibility: "members", claimable: false, archivedAt: null, companyName: "Admin Brand",
    });
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, brandOwner))).toHaveLength(1);
    expect((await audits("brand.create"))[0]).toMatchObject({ actorId: usersAdmin, asStaff: true, entityType: "brand", entityId: brandOwner, reason });
    expect((await searchPublicDirectory(db, "brand", { page: 1 })).rows.map((row) => row.id)).toEqual([brandOwner]);

    const roleless = await makeUser();
    const rolelessEmail = await emailOf(roleless);
    expect(await outcome(call(usersAdmin, "POST", "/admin/photographers", photographerBody({ ownerEmail: rolelessEmail })))).toBe("invalid:ownerEmail=bad_choice");
    expect(await outcome(call(usersAdmin, "POST", "/admin/brands", brandBody({ ownerEmail: rolelessEmail })))).toBe("invalid:ownerEmail=bad_choice");
    expect(await outcome(call(usersAdmin, "POST", "/admin/photographers", photographerBody({ ownerEmail: photographerEmail })))).toBe("already_exists");
    expect(await outcome(call(usersAdmin, "POST", "/admin/brands", brandBody({ ownerEmail: brandEmail })))).toBe("already_exists");
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, roleless))).toHaveLength(0);
  });

  test("placeholder photographers and brands have the needed role row and no login credentials", async () => {
    const photographer = await call<{ id: string }>(usersAdmin, "POST", "/admin/photographers", photographerBody({ claimable: true }));
    const [photographerOwner] = await db.select().from(schema.users).where(eq(schema.users.id, photographer.id));
    expect(photographerOwner!.email).toMatch(/^unclaimed-[0-9a-f-]+@unclaimed\.invalid$/);
    expect(photographerOwner!.emailVerified).toBe(false);
    expect(await db.select().from(schema.accounts).where(eq(schema.accounts.userId, photographer.id))).toEqual([]);
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, photographer.id))).toMatchObject([{ role: "photographer", revokedAt: null }]);
    expect((await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, photographer.id)))[0]).toMatchObject({ claimable: true, archivedAt: null });

    const brand = await call<{ id: string }>(usersAdmin, "POST", "/admin/brands", brandBody({ claimable: true }));
    const [brandOwner] = await db.select().from(schema.users).where(eq(schema.users.id, brand.id));
    expect(brandOwner!.email).toMatch(/^unclaimed-[0-9a-f-]+@unclaimed\.invalid$/);
    expect(brandOwner!.emailVerified).toBe(false);
    expect(await db.select().from(schema.accounts).where(eq(schema.accounts.userId, brand.id))).toEqual([]);
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, brand.id))).toMatchObject([{ role: "brand_client", revokedAt: null }]);
    expect((await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, brand.id)))[0]).toMatchObject({ claimable: true, archivedAt: null });
    expect((await searchPublicDirectory(db, "photographer", { page: 1 })).rows.map((row) => row.id)).toEqual([photographer.id]);
    expect((await searchPublicDirectory(db, "brand", { page: 1 })).rows.map((row) => row.id)).toEqual([brand.id]);
  });
});

describe("admin profile editing and images", () => {
  test("administrators edit model fields, visibility, claimable and date of birth with reason and audit", async () => {
    const owner = await makeUser({ roles: ["represented_model"] });
    const { id } = await call<{ id: string }>(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: await emailOf(owner), visibility: "private" }));
    const body = {
      professionalName: "Edited Model", bio: "Updated synthetic bio", experience: "Synthetic experience for the admin edit test.",
      country: "DE", city: "Berlin", showCity: true, portfolioUrl: "https://portfolio.example.test", instagramUrl: "https://instagram.example.test/model",
      visibility: "members", claimable: true, dateOfBirth: "1991-04-05", reason,
    };
    await call(usersAdmin, "PATCH", `/admin/models/${id}`, body);
    const [row] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id));
    expect(row).toMatchObject({
      professionalName: "Edited Model", bio: "Updated synthetic bio", experience: "Synthetic experience for the admin edit test.", country: "DE", city: "Berlin",
      showCity: true, portfolioUrl: "https://portfolio.example.test", instagramUrl: "https://instagram.example.test/model", visibility: "members", claimable: true,
    });
    expect((await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, id)))[0]!.dateOfBirth).toBe("1991-04-05");
    const [entry] = await audits("model.update");
    expect(entry).toMatchObject({ actorId: usersAdmin, asStaff: true, entityType: "model", entityId: id, reason });
    expect(entry!.details.changed).toEqual(expect.arrayContaining(["professionalName", "visibility", "claimable", "dateOfBirth"]));
    expect(await outcome(call(usersAdmin, "PATCH", `/admin/models/${id}`, { ...body, reason: undefined }))).toBe("invalid:reason=required");
    expect(await outcome(call(usersAdmin, "PATCH", `/admin/models/${id}`, { ...body, reason: "short" }))).toBe("invalid:reason=too_short");
  });

  test("administrators edit photographer and brand fields with reason and audit", async () => {
    const photographerOwner = await makeUser({ roles: ["photographer"] });
    await call(usersAdmin, "POST", "/admin/photographers", photographerBody({ ownerEmail: await emailOf(photographerOwner) }));
    await call(usersAdmin, "PATCH", `/admin/photographers/${photographerOwner}`, {
      professionalName: "Edited Photographer", country: "FR", city: "Paris", portfolioUrl: "https://edited.example.test",
      visibility: "private", claimable: true, reason,
    });
    expect((await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, photographerOwner)))[0]).toMatchObject({
      professionalName: "Edited Photographer", country: "FR", city: "Paris", portfolioUrl: "https://edited.example.test", visibility: "private", claimable: true,
    });
    expect((await audits("photographer.update"))[0]).toMatchObject({ actorId: usersAdmin, asStaff: true, entityType: "photographer", entityId: photographerOwner, reason });

    const brandOwner = await makeUser({ roles: ["brand_client"] });
    await call(usersAdmin, "POST", "/admin/brands", brandBody({ ownerEmail: await emailOf(brandOwner) }));
    await call(usersAdmin, "PATCH", `/admin/brands/${brandOwner}`, {
      companyName: "Edited Brand", country: "ES", website: "https://edited-brand.example.test", representativeName: "New Representative",
      position: "Manager", visibility: "private", claimable: true, reason,
    });
    expect((await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, brandOwner)))[0]).toMatchObject({
      companyName: "Edited Brand", country: "ES", website: "https://edited-brand.example.test", representativeName: "New Representative",
      position: "Manager", visibility: "private", claimable: true,
    });
    expect((await audits("brand.update"))[0]).toMatchObject({ actorId: usersAdmin, asStaff: true, entityType: "brand", entityId: brandOwner, reason });
  });

  test("image replacement and removal validate the uploaded file and preserve existing images when omitted", async () => {
    const owner = await makeUser({ roles: ["represented_model"] });
    const { id } = await call<{ id: string }>(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: await emailOf(owner) }));
    const image = await uploadImage(usersAdmin, "profile_image");
    await call(usersAdmin, "PATCH", `/admin/models/${id}`, { image: [image], reason });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id)))[0]!.profileImageFileId).toBe(image);
    await call(usersAdmin, "PATCH", `/admin/models/${id}`, { professionalName: "Kept Image Model", reason });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id)))[0]!.profileImageFileId).toBe(image);
    expect(await outcome(call(usersAdmin, "PATCH", `/admin/models/${id}`, { image: [await upload(usersAdmin, "campaign")], reason }))).toBe("invalid:image=bad_file");
    const otherUser = await makeUser();
    expect(await outcome(call(usersAdmin, "PATCH", `/admin/models/${id}`, { image: [await uploadImage(otherUser, "profile_image")], reason }))).toBe("invalid:image=bad_file");
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id)))[0]!.profileImageFileId).toBe(image);
    await call(usersAdmin, "PATCH", `/admin/models/${id}`, { image: [], reason });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id)))[0]!.profileImageFileId).toBeNull();
  });

  test("admin visibility cannot raise a minor model to members while DOB edits and archive remain available", async () => {
    const { id } = await call<{ id: string }>(usersAdmin, "POST", "/admin/models", modelBody({ claimable: true, dateOfBirth: bornYearsAgo(16) }));
    expect(await outcome(call(usersAdmin, "PATCH", `/admin/models/${id}`, { visibility: "members", reason }))).toBe("guardian_only");
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id)))[0]!.visibility).toBe("private");

    const nextDob = bornYearsAgo(17);
    await call(usersAdmin, "PATCH", `/admin/models/${id}`, { bio: "Minor bio updated.", dateOfBirth: nextDob, reason });
    const [row] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id));
    expect(row).toMatchObject({ bio: "Minor bio updated.", visibility: "private" });
    expect((await db.select().from(schema.modelPrivate).where(eq(schema.modelPrivate.modelProfileId, id)))[0]!.dateOfBirth).toBe(nextDob);
    expect((await audits("model.update"))[0]!.details.changed).toContain("dateOfBirth");

    await call(usersAdmin, "POST", `/admin/models/${id}/archive`, { reason });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id)))[0]!.archivedAt).not.toBeNull();
    await call(usersAdmin, "POST", `/admin/models/${id}/unarchive`, { reason });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, id)))[0]!.archivedAt).toBeNull();

    const adult = await call<{ id: string }>(usersAdmin, "POST", "/admin/models", modelBody({ claimable: true, visibility: "members" }));
    expect(await outcome(call(usersAdmin, "PATCH", `/admin/models/${adult.id}`, { dateOfBirth: bornYearsAgo(15), reason }))).toBe("guardian_only");
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, adult.id)))[0]!.visibility).toBe("members");
  });
});

describe("archive and unarchive controls", () => {
  test("archiving hides profiles from listings while direct lookup keeps the archived state, and restore brings them back", async () => {
    const settings = await loadSettings(db);
    const actor = await actorFor(member);
    const modelOwner = await makeUser({ roles: ["represented_model"] });
    const model = await call<{ id: string }>(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: await emailOf(modelOwner) }));
    const photographerOwner = await makeUser({ roles: ["photographer"] });
    await call(usersAdmin, "POST", "/admin/photographers", photographerBody({ ownerEmail: await emailOf(photographerOwner) }));
    const brandOwner = await makeUser({ roles: ["brand_client"] });
    await call(usersAdmin, "POST", "/admin/brands", brandBody({ ownerEmail: await emailOf(brandOwner) }));
    const agency = await makeAgency("mother");

    expect(await outcome(call(usersAdmin, "POST", `/admin/models/${model.id}/archive`, {}))).toBe("invalid:reason=required");
    await call(usersAdmin, "POST", `/admin/models/${model.id}/archive`, { reason });
    const [archivedModel] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, model.id));
    expect(archivedModel!.archivedAt).not.toBeNull();
    expect((await audits("model.archive"))[0]).toMatchObject({ actorId: usersAdmin, asStaff: true, entityType: "model", entityId: model.id, reason });
    expect((await searchPublicDirectory(db, "model", { page: 1 })).total).toBe(0);
    expect(await publicSummary(db, "model", archivedModel!.slug)).toMatchObject({ archived: true });
    expect((await modelBySlug(db, actor, settings, archivedModel!.slug))?.archived).toBe(true);
    expect(await outcome(call(usersAdmin, "PATCH", `/admin/models/${model.id}`, { professionalName: "Archived Edit", reason }))).toBe("wrong_state");
    expect(await outcome(call(usersAdmin, "POST", `/admin/models/${model.id}/archive`, { reason }))).toBe("wrong_state");
    await call(usersAdmin, "POST", `/admin/models/${model.id}/unarchive`, { reason });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, model.id)))[0]!.archivedAt).toBeNull();
    expect((await audits("model.unarchive"))[0]).toMatchObject({ actorId: usersAdmin, asStaff: true, entityType: "model", entityId: model.id, reason });
    expect((await searchPublicDirectory(db, "model", { page: 1 })).rows.map((row) => row.id)).toEqual([model.id]);
    expect(await outcome(call(usersAdmin, "POST", `/admin/models/${model.id}/unarchive`, { reason }))).toBe("wrong_state");

    await call(usersAdmin, "POST", `/admin/photographers/${photographerOwner}/archive`, { reason });
    expect((await searchPublicDirectory(db, "photographer", { page: 1 })).total).toBe(0);
    expect(await publicSummary(db, "photographer", photographerOwner)).toMatchObject({ archived: true });
    expect(await outcome(call(usersAdmin, "PATCH", `/admin/photographers/${photographerOwner}`, { professionalName: "Archived Photo", reason }))).toBe("wrong_state");
    await call(usersAdmin, "POST", `/admin/photographers/${photographerOwner}/unarchive`, { reason });
    expect((await searchPublicDirectory(db, "photographer", { page: 1 })).rows.map((row) => row.id)).toEqual([photographerOwner]);

    await call(usersAdmin, "POST", `/admin/brands/${brandOwner}/archive`, { reason });
    expect((await searchPublicDirectory(db, "brand", { page: 1 })).total).toBe(0);
    expect(await publicSummary(db, "brand", brandOwner)).toMatchObject({ archived: true });
    expect(await outcome(call(usersAdmin, "PATCH", `/admin/brands/${brandOwner}`, { companyName: "Archived Brand", reason }))).toBe("wrong_state");
    await call(usersAdmin, "POST", `/admin/brands/${brandOwner}/unarchive`, { reason });
    expect((await searchPublicDirectory(db, "brand", { page: 1 })).rows.map((row) => row.id)).toEqual([brandOwner]);

    await call(claimsAdmin, "POST", `/admin/agencies/${agency.id}/archive`, { reason });
    expect((await searchPublicDirectory(db, "agency", { page: 1 })).rows.map((row) => row.id)).not.toContain(agency.id);
    expect((await agencyBySlug(db, agency.slug, settings))?.archived).toBe(true);
    expect(await outcome(call(claimsAdmin, "PATCH", `/admin/agencies/${agency.id}`, agencyBody({ name: agency.name })))).toBe("wrong_state");
    expect((await audits("agency.archive"))[0]).toMatchObject({ actorId: claimsAdmin, asStaff: true, entityType: "agency", entityId: agency.id, reason });
    await call(claimsAdmin, "POST", `/admin/agencies/${agency.id}/unarchive`, { reason });
    expect((await searchPublicDirectory(db, "agency", { page: 1 })).rows.map((row) => row.id)).toContain(agency.id);
    expect((await audits("agency.unarchive"))[0]).toMatchObject({ actorId: claimsAdmin, asStaff: true, entityType: "agency", entityId: agency.id, reason });
    expect(await outcome(call(claimsAdmin, "POST", `/admin/agencies/${agency.id}/unarchive`, { reason }))).toBe("wrong_state");
  });

  test("archive operations require the right staff area and a reason", async () => {
    const agency = await makeAgency("mother");
    expect(await outcome(call(usersAdmin, "POST", `/admin/agencies/${agency.id}/archive`, { reason }))).toBe("staff_only");
    expect(await outcome(call(claimsAdmin, "POST", `/admin/agencies/${agency.id}/archive`, { reason: "short" }))).toBe("invalid:reason=too_short");
    const model = await makeModel(member);
    expect(await outcome(call(claimsAdmin, "POST", `/admin/models/${model.id}/archive`, { reason }))).toBe("staff_only");
    expect(await outcome(call(usersAdmin, "POST", `/admin/models/00000000-0000-4000-8000-000000000000/archive`, { reason }))).toBe("not_found");
  });
});

describe("agency administration", () => {
  test("creates an agency with claimed, verified business, claimable, private details and logo", async () => {
    const logo = await uploadImage(claimsAdmin, "agency_logo");
    const { id } = await call<{ id: string }>(claimsAdmin, "POST", "/admin/agencies", agencyBody({
      name: "Verified Agency", verifiedBusiness: true, claimable: true, logo: [logo],
      legalName: "Verified Agency S.r.l.", registrationNumber: "REG-123", contactEmail: "contact@agency.example.test", contactPhone: "+39 123",
    }));
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, id));
    expect(agency).toMatchObject({ slug: expect.stringMatching(/^verified-agency-/), listed: true, claimable: true, logoFileId: logo });
    expect(agency!.claimedAt).toBeInstanceOf(Date);
    expect(agency!.businessVerifiedAt).toBeInstanceOf(Date);
    expect((await db.select().from(schema.agencyPrivate).where(eq(schema.agencyPrivate.agencyId, id)))[0]).toMatchObject({
      legalName: "Verified Agency S.r.l.", registrationNumber: "REG-123", contactEmail: "contact@agency.example.test", contactPhone: "+39 123",
    });
    expect((await audits("agency.create"))[0]).toMatchObject({ actorId: claimsAdmin, asStaff: true, entityType: "agency", entityId: id, reason });
    expect((await searchPublicDirectory(db, "agency", { page: 1 })).rows.map((row) => row.id)).toEqual([id]);
  });

  test("booking arrangements are editable and verification timestamps survive unchanged edits", async () => {
    const plain = await call<{ id: string }>(claimsAdmin, "POST", "/admin/agencies", agencyBody({ name: "Plain Booking Agency" }));
    expect((await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, plain.id)))[0]).toMatchObject({
      offersOnStay: false, offersDirectBooking: false, bookingModelVerifiedAt: null,
    });

    const created = await call<{ id: string }>(claimsAdmin, "POST", "/admin/agencies", agencyBody({
      name: "Booking Agency", offersOnStay: true, offersDirectBooking: true, bookingVerified: true,
    }));
    const [initial] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, created.id));
    expect(initial).toMatchObject({ offersOnStay: true, offersDirectBooking: true });
    expect(initial!.bookingModelVerifiedAt).toBeInstanceOf(Date);
    const verifiedAt = initial!.bookingModelVerifiedAt!;

    await call(claimsAdmin, "PATCH", `/admin/agencies/${created.id}`, agencyBody({
      name: "Booking Agency", kind: "mother", country: "IT", city: "Milan", offersOnStay: true, offersDirectBooking: true, bookingVerified: true,
    }));
    expect((await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, created.id)))[0]!.bookingModelVerifiedAt).toEqual(verifiedAt);

    await call(claimsAdmin, "PATCH", `/admin/agencies/${created.id}`, agencyBody({
      name: "Booking Agency", kind: "mother", country: "IT", city: "Milan", offersOnStay: false, offersDirectBooking: true,
    }));
    const [preserved] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, created.id));
    expect(preserved).toMatchObject({ offersOnStay: false, offersDirectBooking: true });
    expect(preserved!.bookingModelVerifiedAt).toEqual(verifiedAt);

    await call(claimsAdmin, "PATCH", `/admin/agencies/${created.id}`, agencyBody({
      name: "Booking Agency", kind: "mother", country: "IT", city: "Milan", bookingVerified: false,
    }));
    const [cleared] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, created.id));
    expect(cleared).toMatchObject({ offersOnStay: false, offersDirectBooking: true, bookingModelVerifiedAt: null });

    await call(claimsAdmin, "PATCH", `/admin/agencies/${created.id}`, agencyBody({
      name: "Booking Agency", kind: "mother", country: "IT", city: "Milan", bookingVerified: true,
    }));
    const [reverified] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, created.id));
    expect(reverified!.bookingModelVerifiedAt).toBeInstanceOf(Date);
    const audit = (await audits("agency.correct")).at(-1)!;
    expect(audit.details).toMatchObject({ offersOnStay: false, offersDirectBooking: true, bookingVerified: true });
  });

  test("claimed and verified business combinations maintain timestamps with reason and audit", async () => {
    const agency = await makeAgency("mother");
    const patch = (overrides: Record<string, unknown>) => call(claimsAdmin, "PATCH", `/admin/agencies/${agency.id}`, agencyBody({ name: agency.name, kind: agency.kind, country: agency.country, city: agency.city, ...overrides }));
    expect(await outcome(patch({ claimed: false, verifiedBusiness: true }))).toBe("invalid:verifiedBusiness=bad_choice");

    await patch({ verifiedBusiness: true });
    const [verified] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id));
    expect(verified!.claimedAt).toBeInstanceOf(Date);
    expect(verified!.businessVerifiedAt).toBeInstanceOf(Date);

    await patch({ verifiedBusiness: false });
    const [unverified] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id));
    expect(unverified!.claimedAt).toEqual(verified!.claimedAt);
    expect(unverified!.businessVerifiedAt).toBeNull();

    await patch({ claimed: false });
    const [unclaimed] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id));
    expect(unclaimed!.claimedAt).toBeNull();
    expect(unclaimed!.businessVerifiedAt).toBeNull();

    await patch({ claimed: true });
    const [claimed] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id));
    expect(claimed!.claimedAt).toBeInstanceOf(Date);
    expect(claimed!.businessVerifiedAt).toBeNull();
    expect((await audits("agency.correct"))[0]).toMatchObject({ actorId: claimsAdmin, asStaff: true, entityType: "agency", entityId: agency.id, reason });
  });

  test("admins update claimable, private fields, visibility, logo and archive controls while preserving legacy patches", async () => {
    const agency = await makeAgency("mother");
    const claimedAt = new Date("2026-01-02T00:00:00.000Z");
    const businessVerifiedAt = new Date("2026-01-03T00:00:00.000Z");
    await db.update(schema.agencyProfiles).set({ claimedAt, businessVerifiedAt, claimable: true, instagram: "https://instagram.example.test/agency" })
      .where(eq(schema.agencyProfiles.id, agency.id));
    await db.insert(schema.agencyPrivate).values({ agencyId: agency.id, legalName: "Kept Legal Name", contactEmail: "kept@agency.example.test" });

    await call(claimsAdmin, "PATCH", `/admin/agencies/${agency.id}`, agencyBody({ name: agency.name, kind: agency.kind, country: agency.country, city: agency.city }));
    const [kept] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id));
    expect(kept).toMatchObject({ claimedAt, businessVerifiedAt, claimable: true, instagram: "https://instagram.example.test/agency", listed: true });
    expect((await db.select().from(schema.agencyPrivate).where(eq(schema.agencyPrivate.agencyId, agency.id)))[0]).toMatchObject({
      legalName: "Kept Legal Name", contactEmail: "kept@agency.example.test",
    });

    const logo = await uploadImage(claimsAdmin, "agency_logo");
    await call(claimsAdmin, "PATCH", `/admin/agencies/${agency.id}`, agencyBody({
      name: agency.name, kind: agency.kind, country: agency.country, city: agency.city, listed: true, claimable: false, logo: [logo],
      legalName: "Updated Legal Name", registrationNumber: "REG-456", contactEmail: "updated@agency.example.test", contactPhone: "+39 456",
    }));
    expect((await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id)))[0]).toMatchObject({ logoFileId: logo, claimable: false, listed: true });
    expect((await db.select().from(schema.agencyPrivate).where(eq(schema.agencyPrivate.agencyId, agency.id)))[0]).toMatchObject({
      legalName: "Updated Legal Name", registrationNumber: "REG-456", contactEmail: "updated@agency.example.test", contactPhone: "+39 456",
    });
    const otherUser = await makeUser();
    expect(await outcome(call(claimsAdmin, "PATCH", `/admin/agencies/${agency.id}`, agencyBody({
      name: agency.name, kind: agency.kind, country: agency.country, city: agency.city, logo: [await uploadImage(otherUser, "agency_logo")],
    })))).toBe("invalid:logo=bad_file");
    expect(await outcome(call(claimsAdmin, "PATCH", `/admin/agencies/${agency.id}`, agencyBody({
      name: agency.name, kind: agency.kind, country: agency.country, city: agency.city, contactEmail: "not-an-email",
    })))).toBe("invalid:contactEmail=bad_email");

    await call(claimsAdmin, "PATCH", `/admin/agencies/${agency.id}`, agencyBody({ name: agency.name, kind: agency.kind, country: agency.country, city: agency.city, archived: true }));
    expect((await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id)))[0]!.archivedAt).not.toBeNull();
    await call(claimsAdmin, "PATCH", `/admin/agencies/${agency.id}`, agencyBody({ name: agency.name, kind: agency.kind, country: agency.country, city: agency.city, archived: false }));
    expect((await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id)))[0]!.archivedAt).toBeNull();
  });
});

describe("admin staff filters and detail helpers", () => {
  test("staff lists filter archived and claimable profiles and mark placeholder owners", async () => {
    const settings = await loadSettings(db);
    const claimableModel = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ claimable: true }).where(eq(schema.modelProfiles.id, claimableModel.id));
    const archivedModel = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ claimable: true, archivedAt: new Date() }).where(eq(schema.modelProfiles.id, archivedModel.id));
    await makeModel(await makeUser({ roles: ["represented_model"] }));
    const placeholderOwner = await makeUser();
    await db.update(schema.users).set({ email: `unclaimed-${placeholderOwner}@unclaimed.invalid`, emailVerified: false }).where(eq(schema.users.id, placeholderOwner));
    const placeholderModel = await makeModel(placeholderOwner);
    await db.update(schema.modelProfiles).set({ claimable: true }).where(eq(schema.modelProfiles.id, placeholderModel.id));

    const claimableModels = await searchModelsForStaff(db, settings, { claimable: "true", archived: "active", page: 1 });
    expect(claimableModels.rows.map((row) => row.id).sort()).toEqual([claimableModel.id, placeholderModel.id].sort());
    expect(claimableModels.rows.every((row) => row.claimable && row.archived === false)).toBe(true);
    expect(claimableModels.rows.find((row) => row.id === placeholderModel.id)?.placeholder).toBe(true);
    expect((await searchModelsForStaff(db, settings, { claimable: "true", archived: "archived", page: 1 })).rows.map((row) => row.id)).toEqual([archivedModel.id]);

    const claimablePhotographerOwner = await makeUser({ roles: ["photographer"] });
    await db.insert(schema.photographerProfiles).values({ userId: claimablePhotographerOwner, professionalName: "Claimable Photographer", country: "BG", portfolioUrl: "https://p.example.test", claimable: true });
    const archivedPhotographerOwner = await makeUser({ roles: ["photographer"] });
    await db.insert(schema.photographerProfiles).values({ userId: archivedPhotographerOwner, professionalName: "Archived Photographer", country: "BG", portfolioUrl: "https://p.example.test", claimable: true, archivedAt: new Date() });
    const photographerRows = await searchPhotographersForStaff(db, { claimable: "true", archived: "active", page: 1 });
    expect(photographerRows.rows.map((row) => row.userId)).toEqual([claimablePhotographerOwner]);
    expect(photographerRows.rows[0]).toMatchObject({ claimable: true, placeholder: false, archived: false });
    expect((await searchPhotographersForStaff(db, { claimable: "true", archived: "archived", page: 1 })).rows.map((row) => row.userId)).toEqual([archivedPhotographerOwner]);

    const claimableBrandOwner = await makeUser({ roles: ["brand_client"] });
    await db.insert(schema.brandClientProfiles).values({ userId: claimableBrandOwner, companyName: "Claimable Brand", country: "DE", representativeName: "Rep", position: "Director", claimable: true });
    const archivedBrandOwner = await makeUser({ roles: ["brand_client"] });
    await db.insert(schema.brandClientProfiles).values({ userId: archivedBrandOwner, companyName: "Archived Brand", country: "DE", representativeName: "Rep", position: "Director", claimable: true, archivedAt: new Date() });
    const brandRows = await searchBrandsForStaff(db, { claimable: "true", archived: "active", page: 1 });
    expect(brandRows.rows.map((row) => row.userId)).toEqual([claimableBrandOwner]);
    expect(brandRows.rows[0]).toMatchObject({ claimable: true, placeholder: false, archived: false });
    expect((await searchBrandsForStaff(db, { claimable: "true", archived: "archived", page: 1 })).rows.map((row) => row.userId)).toEqual([archivedBrandOwner]);

    const activeAgency = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ claimable: true }).where(eq(schema.agencyProfiles.id, activeAgency.id));
    const archivedAgency = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ claimable: true, archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, archivedAgency.id));
    const agencyModule = await import("@/lib/domain/agencies");
    const agencyFilter = agencyModule.staffAgencyFilterSchema.parse({ claimable: "true", archived: "active", q: "", page: "1" });
    const agencyRows = await agencyModule.searchAgenciesForStaff(db, agencyFilter);
    expect(agencyRows.rows.map((row) => row.id)).toEqual([activeAgency.id]);
    expect(agencyRows.rows[0]).toMatchObject({ archived: false, claimable: true, listed: true });
    expect((await agencyModule.searchAgenciesForStaff(db, agencyModule.staffAgencyFilterSchema.parse({ archived: "archived", page: "1" }))).rows.map((row) => row.id)).toEqual([archivedAgency.id]);
  });

  test("admin detail helpers and exported domain helpers expose private data and status rules", async () => {
    const helpers = await import("@/lib/domain/admin-profiles");
    const now = new Date("2026-06-01T12:00:00.000Z");
    expect(helpers.resolveAgencyVerification({ claimedAt: null, businessVerifiedAt: null }, { verifiedBusiness: true }, now)).toEqual({ claimedAt: now, businessVerifiedAt: now });
    expect(helpers.resolveAgencyVerification({ claimedAt: now, businessVerifiedAt: now }, { verifiedBusiness: false }, new Date())).toEqual({ claimedAt: now, businessVerifiedAt: null });
    expect(helpers.resolveAgencyVerification({ claimedAt: now, businessVerifiedAt: now }, { claimed: false }, new Date())).toEqual({ claimedAt: null, businessVerifiedAt: null });
    expect(helpers.resolveAgencyVerification({ claimedAt: null, businessVerifiedAt: null }, { claimed: true }, now)).toEqual({ claimedAt: now, businessVerifiedAt: null });

    const owner = await makeUser({ roles: ["represented_model"] });
    const { id } = await call<{ id: string }>(usersAdmin, "POST", "/admin/models", modelBody({ ownerEmail: await emailOf(owner), claimable: true, dateOfBirth: "1990-01-02" }));
    const detail = await helpers.adminModelDetail(db, id);
    expect(detail).toMatchObject({ id, dateOfBirth: "1990-01-02", ownerEmail: await emailOf(owner), claimable: true, archived: false, placeholder: false });

    const placeholder = await call<{ id: string }>(usersAdmin, "POST", "/admin/photographers", photographerBody({ claimable: true }));
    expect(await helpers.adminPhotographerDetail(db, placeholder.id)).toMatchObject({ userId: placeholder.id, placeholder: true, claimable: true, archived: false });
    const brand = await call<{ id: string }>(usersAdmin, "POST", "/admin/brands", brandBody({ claimable: true }));
    expect(await helpers.adminBrandDetail(db, brand.id)).toMatchObject({ userId: brand.id, placeholder: true, claimable: true, archived: false });

    const agency = await call<{ id: string }>(claimsAdmin, "POST", "/admin/agencies", agencyBody({ legalName: "Private Legal Name" }));
    expect(await helpers.adminAgencyDetail(db, agency.id)).toMatchObject({ id: agency.id, archived: false, details: { legalName: "Private Legal Name" }, people: [] });
  });
});

describe("authorization", () => {
  const OPERATIONS: Array<{ method: "POST" | "PATCH"; path: string; area: "users" | "claims" }> = [
    { method: "POST", path: "/admin/models", area: "users" },
    { method: "PATCH", path: "/admin/models/00000000-0000-4000-8000-000000000000", area: "users" },
    { method: "POST", path: "/admin/models/00000000-0000-4000-8000-000000000000/archive", area: "users" },
    { method: "POST", path: "/admin/models/00000000-0000-4000-8000-000000000000/unarchive", area: "users" },
    { method: "POST", path: "/admin/photographers", area: "users" },
    { method: "PATCH", path: "/admin/photographers/nobody", area: "users" },
    { method: "POST", path: "/admin/photographers/nobody/archive", area: "users" },
    { method: "POST", path: "/admin/photographers/nobody/unarchive", area: "users" },
    { method: "POST", path: "/admin/brands", area: "users" },
    { method: "PATCH", path: "/admin/brands/nobody", area: "users" },
    { method: "POST", path: "/admin/brands/nobody/archive", area: "users" },
    { method: "POST", path: "/admin/brands/nobody/unarchive", area: "users" },
    { method: "POST", path: "/admin/agencies", area: "claims" },
    { method: "PATCH", path: "/admin/agencies/00000000-0000-4000-8000-000000000000", area: "claims" },
    { method: "POST", path: "/admin/agencies/00000000-0000-4000-8000-000000000000/archive", area: "claims" },
    { method: "POST", path: "/admin/agencies/00000000-0000-4000-8000-000000000000/unarchive", area: "claims" },
  ];
  for (const { method, path, area } of OPERATIONS) {
    test(`${method} ${path} needs ${area} staff`, async () => {
      expect(await outcome(call(null, method, path))).toBe("not_signed_in");
      expect(await outcome(call(member, method, path))).toBe("staff_only");
      expect(await outcome(call(await makeUser({ staff: ["content_moderator"] }), method, path))).toBe("staff_only");
      const wrong = area === "users" ? claimsAdmin : usersAdmin;
      expect(await outcome(call(wrong, method, path))).toBe("staff_only");
      for (const role of STAFF_ROLES) {
        if (role === "super_admin") continue;
        const actor = await makeUser({ staff: [role] });
        const allowed = area === "users" ? role === "membership_reviewer" : role === "verification_reviewer";
        const result = await outcome(call(actor, method, path));
        if (!allowed) expect(result, role).toBe("staff_only");
        else expect(result, role).not.toBe("staff_only");
      }
      const noCode = await makeUser({ staff: [area === "users" ? "membership_reviewer" : "verification_reviewer"] });
      await db.update(schema.users).set({ twoFactorEnabled: false }).where(eq(schema.users.id, noCode));
      expect(await outcome(call(noCode, method, path))).toBe("two_factor_required");
      expect(await outcome(call(superAdmin, method, path))).not.toBe("staff_only");
    });
  }
});
