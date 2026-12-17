import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { ownBrandProfile } from "@/lib/domain/brands";
import { ownPhotographerProfile } from "@/lib/domain/photographers";
import { actorFor, call, db, makeModel, makeUser, outcome, reset, upload, uploadImage } from "./setup";

beforeEach(reset);

const photographerBody = (overrides: Record<string, unknown> = {}) => ({
  professionalName: "Updated Photographer",
  country: "DE",
  city: "Berlin",
  portfolioUrl: "https://updated-photographer.example.test",
  ...overrides,
});

const brandBody = (overrides: Record<string, unknown> = {}) => ({
  companyName: "Updated Brand",
  country: "ES",
  website: "https://updated-brand.example.test",
  representativeName: "Updated Representative",
  position: "Manager",
  ...overrides,
});

async function makePhotographer(owner: string, overrides: Record<string, unknown> = {}) {
  const [profile] = await db.insert(schema.photographerProfiles).values({
    userId: owner,
    professionalName: "Sample Photographer",
    country: "FR",
    city: "Paris",
    portfolioUrl: "https://portfolio.example.test",
    visibility: "members",
    ...overrides,
  }).returning();
  return profile!;
}

async function makeBrand(owner: string, overrides: Record<string, unknown> = {}) {
  const [profile] = await db.insert(schema.brandClientProfiles).values({
    userId: owner,
    companyName: "Sample Brand",
    country: "FR",
    website: "https://brand.example.test",
    representativeName: "Sample Representative",
    position: "Director",
    ...overrides,
  }).returning();
  return profile!;
}

const audits = (action: string) => db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, action));

describe("own photographer profile", () => {
  test("reads the signed-in owner's profile only", async () => {
    const owner = await makeUser({ roles: ["photographer"] });
    const profile = await makePhotographer(owner);
    expect(await ownPhotographerProfile(db, await actorFor(owner))).toMatchObject({ userId: owner, professionalName: profile.professionalName });
    expect(await ownPhotographerProfile(db, await actorFor(await makeUser({ roles: ["photographer"] })))).toBeNull();
  });

  test("updates fields, image and clears an optional city with an audit entry", async () => {
    const owner = await makeUser({ roles: ["photographer"] });
    await makePhotographer(owner);
    const image = await uploadImage(owner, "profile_image");

    await call(owner, "PATCH", "/photographers/me", photographerBody({ image: [image] }));
    let [row] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, owner));
    expect(row).toMatchObject({
      professionalName: "Updated Photographer",
      country: "DE",
      city: "Berlin",
      portfolioUrl: "https://updated-photographer.example.test",
      profileImageFileId: image,
      visibility: "members",
    });
    const [entry] = await audits("photographer.update");
    expect(entry).toMatchObject({ actorId: owner, asStaff: false, entityType: "photographer", entityId: owner });

    await call(owner, "PATCH", "/photographers/me", photographerBody({ city: "", image: [] }));
    [row] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, owner));
    expect(row).toMatchObject({ city: null, profileImageFileId: null });
  });

  test("keeps the existing image when image is omitted and validates replacement files", async () => {
    const owner = await makeUser({ roles: ["photographer"] });
    const original = await uploadImage(owner, "profile_image");
    await makePhotographer(owner, { profileImageFileId: original });

    await call(owner, "PATCH", "/photographers/me", photographerBody({ professionalName: "No Image Change" }));
    let [row] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, owner));
    expect(row).toMatchObject({ professionalName: "No Image Change", profileImageFileId: original });

    const other = await makeUser({ roles: ["photographer"] });
    expect(await outcome(call(owner, "PATCH", "/photographers/me", photographerBody({ image: [await upload(other, "claim")] })))).toBe("invalid:image=bad_file");
    expect(await outcome(call(owner, "PATCH", "/photographers/me", photographerBody({ image: [await uploadImage(other, "profile_image")] })))).toBe("invalid:image=bad_file");
    expect(await outcome(call(owner, "PATCH", "/photographers/me", photographerBody({ professionalName: "Rejected", image: [await upload(owner, "identity")] })))).toBe("invalid:image=bad_file");
    [row] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, owner));
    expect(row).toMatchObject({ professionalName: "No Image Change", profileImageFileId: original });
  });

  test("validates required fields", async () => {
    const owner = await makeUser({ roles: ["photographer"] });
    await makePhotographer(owner);
    expect(await outcome(call(owner, "PATCH", "/photographers/me", photographerBody({ professionalName: "" })))).toBe("invalid:professionalName=required");
    expect(await outcome(call(owner, "PATCH", "/photographers/me", photographerBody({ country: "ZZ" })))).toBe("invalid:country=bad_country");
    expect(await outcome(call(owner, "PATCH", "/photographers/me", photographerBody({ portfolioUrl: "http://insecure.example.test" })))).toBe("invalid:portfolioUrl=bad_url");
    expect(await outcome(call(owner, "PATCH", "/photographers/me", photographerBody({ city: "x".repeat(81) })))).toBe("invalid:city=too_long");
  });

  test("toggles visibility with audit for the owner only", async () => {
    const owner = await makeUser({ roles: ["photographer"] });
    await makePhotographer(owner);

    await call(owner, "PATCH", "/photographers/me/visibility", { visibility: "private" });
    let [row] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, owner));
    expect(row!.visibility).toBe("private");
    let [entry] = await audits("photographer.visibility");
    expect(entry).toMatchObject({ actorId: owner, asStaff: false, entityType: "photographer", entityId: owner, details: { visibility: "private" } });

    await call(owner, "PATCH", "/photographers/me/visibility", { visibility: "members" });
    [row] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, owner));
    expect(row!.visibility).toBe("members");
    entry = (await audits("photographer.visibility"))[1];
    expect(entry).toMatchObject({ actorId: owner, entityId: owner, details: { visibility: "members" } });
    expect(await outcome(call(owner, "PATCH", "/photographers/me/visibility", { visibility: "public" }))).toBe("invalid:visibility=bad_choice");
  });

  test("cannot update another person's profile or act without an account", async () => {
    const owner = await makeUser({ roles: ["photographer"] });
    await makePhotographer(owner, { professionalName: "Owner Photographer" });
    const other = await makeUser({ roles: ["photographer"] });
    const otherProfile = await makePhotographer(other, { professionalName: "Other Photographer" });

    expect(await outcome(call(other, "PATCH", "/photographers/me", photographerBody({ professionalName: "Other Renamed" })))).toBe("ok");
    expect(await outcome(call(await makeUser({ roles: ["brand_client"] }), "PATCH", "/photographers/me", photographerBody()))).toBe("not_found");
    expect(await outcome(call(null, "PATCH", "/photographers/me", photographerBody()))).toBe("not_signed_in");
    expect(await outcome(call(null, "PATCH", "/photographers/me/visibility", { visibility: "private" }))).toBe("not_signed_in");

    const [ownerRow] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, owner));
    const [otherRow] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, other));
    expect(ownerRow!.professionalName).toBe("Owner Photographer");
    expect(otherRow!.professionalName).toBe("Other Renamed");
    expect(otherProfile.userId).toBe(other);
  });

  test("rejects updates and visibility changes for an archived profile", async () => {
    const owner = await makeUser({ roles: ["photographer"] });
    await makePhotographer(owner, { professionalName: "Archived Photographer", archivedAt: new Date() });

    expect(await outcome(call(owner, "PATCH", "/photographers/me", photographerBody()))).toBe("wrong_state");
    expect(await outcome(call(owner, "PATCH", "/photographers/me/visibility", { visibility: "private" }))).toBe("wrong_state");
    const [row] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, owner));
    expect(row).toMatchObject({ professionalName: "Archived Photographer", visibility: "members", archivedAt: expect.any(Date) });
    expect(await audits("photographer.update")).toEqual([]);
    expect(await audits("photographer.visibility")).toEqual([]);
  });
});

describe("own brand profile", () => {
  test("reads the signed-in owner's profile only", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    const profile = await makeBrand(owner);
    expect(await ownBrandProfile(db, await actorFor(owner))).toMatchObject({ userId: owner, companyName: profile.companyName });
    expect(await ownBrandProfile(db, await actorFor(await makeUser({ roles: ["brand_client"] })))).toBeNull();
  });

  test("updates fields, image and clears the optional website with an audit entry", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(owner);
    const image = await uploadImage(owner, "profile_image");

    await call(owner, "PATCH", "/brands/me", brandBody({ image: [image] }));
    let [row] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, owner));
    expect(row).toMatchObject({
      companyName: "Updated Brand",
      country: "ES",
      website: "https://updated-brand.example.test",
      representativeName: "Updated Representative",
      position: "Manager",
      profileImageFileId: image,
      visibility: "members",
    });
    const [entry] = await audits("brand.update");
    expect(entry).toMatchObject({ actorId: owner, asStaff: false, entityType: "brand", entityId: owner });

    await call(owner, "PATCH", "/brands/me", brandBody({ website: "", image: [] }));
    [row] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, owner));
    expect(row).toMatchObject({ website: null, profileImageFileId: null });
  });

  test("keeps the existing image when image is omitted and validates replacement files", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    const original = await uploadImage(owner, "profile_image");
    await makeBrand(owner, { profileImageFileId: original });

    await call(owner, "PATCH", "/brands/me", brandBody({ companyName: "No Image Change" }));
    let [row] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, owner));
    expect(row).toMatchObject({ companyName: "No Image Change", profileImageFileId: original });

    const other = await makeUser({ roles: ["brand_client"] });
    expect(await outcome(call(owner, "PATCH", "/brands/me", brandBody({ image: [await upload(other, "claim")] })))).toBe("invalid:image=bad_file");
    expect(await outcome(call(owner, "PATCH", "/brands/me", brandBody({ image: [await uploadImage(other, "profile_image")] })))).toBe("invalid:image=bad_file");
    expect(await outcome(call(owner, "PATCH", "/brands/me", brandBody({ companyName: "Rejected", image: [await upload(owner, "identity")] })))).toBe("invalid:image=bad_file");
    [row] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, owner));
    expect(row).toMatchObject({ companyName: "No Image Change", profileImageFileId: original });
  });

  test("validates required fields", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(owner);
    expect(await outcome(call(owner, "PATCH", "/brands/me", brandBody({ companyName: "" })))).toBe("invalid:companyName=required");
    expect(await outcome(call(owner, "PATCH", "/brands/me", brandBody({ country: "ZZ" })))).toBe("invalid:country=bad_country");
    expect(await outcome(call(owner, "PATCH", "/brands/me", brandBody({ website: "http://insecure.example.test" })))).toBe("invalid:website=bad_url");
    expect(await outcome(call(owner, "PATCH", "/brands/me", brandBody({ representativeName: "" })))).toBe("invalid:representativeName=required");
    expect(await outcome(call(owner, "PATCH", "/brands/me", brandBody({ position: "" })))).toBe("invalid:position=required");
  });

  test("toggles visibility with audit for the owner only", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(owner);

    await call(owner, "PATCH", "/brands/me/visibility", { visibility: "private" });
    let [row] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, owner));
    expect(row!.visibility).toBe("private");
    let [entry] = await audits("brand.visibility");
    expect(entry).toMatchObject({ actorId: owner, asStaff: false, entityType: "brand", entityId: owner, details: { visibility: "private" } });

    await call(owner, "PATCH", "/brands/me/visibility", { visibility: "members" });
    [row] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, owner));
    expect(row!.visibility).toBe("members");
    entry = (await audits("brand.visibility"))[1];
    expect(entry).toMatchObject({ actorId: owner, entityId: owner, details: { visibility: "members" } });
    expect(await outcome(call(owner, "PATCH", "/brands/me/visibility", { visibility: "public" }))).toBe("invalid:visibility=bad_choice");
  });

  test("cannot update another person's profile or act without an account", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(owner, { companyName: "Owner Brand" });
    const other = await makeUser({ roles: ["brand_client"] });
    await makeBrand(other, { companyName: "Other Brand" });

    expect(await outcome(call(other, "PATCH", "/brands/me", brandBody({ companyName: "Other Renamed" })))).toBe("ok");
    expect(await outcome(call(await makeUser({ roles: ["photographer"] }), "PATCH", "/brands/me", brandBody()))).toBe("not_found");
    expect(await outcome(call(null, "PATCH", "/brands/me", brandBody()))).toBe("not_signed_in");
    expect(await outcome(call(null, "PATCH", "/brands/me/visibility", { visibility: "private" }))).toBe("not_signed_in");

    const [ownerRow] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, owner));
    const [otherRow] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, other));
    expect(ownerRow!.companyName).toBe("Owner Brand");
    expect(otherRow!.companyName).toBe("Other Renamed");
  });

  test("rejects updates and visibility changes for an archived profile", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(owner, { companyName: "Archived Brand", archivedAt: new Date() });

    expect(await outcome(call(owner, "PATCH", "/brands/me", brandBody()))).toBe("wrong_state");
    expect(await outcome(call(owner, "PATCH", "/brands/me/visibility", { visibility: "private" }))).toBe("wrong_state");
    const [row] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, owner));
    expect(row).toMatchObject({ companyName: "Archived Brand", visibility: "members", archivedAt: expect.any(Date) });
    expect(await audits("brand.update")).toEqual([]);
    expect(await audits("brand.visibility")).toEqual([]);
  });
});

describe("model profile behaviour stays unchanged", () => {
  test("model owners keep their own update and visibility endpoints", async () => {
    const owner = await makeUser({ roles: ["represented_model"] });
    const model = await makeModel(owner);
    const image = await uploadImage(owner, "profile_image");

    await call(owner, "PATCH", "/models/me", {
      professionalName: "Updated Model", country: "FR", city: "Paris", showCity: true, bio: "Updated bio",
      experience: "Synthetic experience for an automated test.", portfolioUrl: "https://portfolio.example.test", instagramUrl: "",
      image: [image],
    });
    const [row] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, model.id));
    expect(row).toMatchObject({ professionalName: "Updated Model", showCity: true, bio: "Updated bio", profileImageFileId: image });

    await call(owner, "POST", "/models/me/visibility", { visibility: "private" });
    const [hidden] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, model.id));
    expect(hidden!.visibility).toBe("private");
    expect((await audits("model.update"))[0]).toMatchObject({ actorId: owner, entityType: "model", entityId: model.id });
    expect((await audits("model.visibility"))[0]).toMatchObject({ actorId: owner, entityType: "model", entityId: model.id, details: { visibility: "private" } });
  });

  test("minor models still need their guardian to become visible", async () => {
    const owner = await makeUser({ roles: ["represented_model"] });
    await makeModel(owner, "2012-06-01");
    expect(await outcome(call(owner, "POST", "/models/me/visibility", { visibility: "members" }))).toBe("guardian_only");
    expect(await outcome(call(owner, "POST", "/models/me/visibility", { visibility: "private" }))).toBe("ok");
  });
});

describe("actor profile ownership", () => {
  test("marks accounts holding any individual profile as having one", async () => {
    const photographer = await makeUser({ roles: ["photographer"] });
    const brand = await makeUser({ roles: ["brand_client"] });
    const model = await makeUser({ roles: ["represented_model"] });
    const plain = await makeUser({ roles: ["represented_model"] });
    await makePhotographer(photographer);
    await makeBrand(brand);
    await makeModel(model);

    expect((await actorFor(photographer)).hasIndividualProfile).toBe(true);
    expect((await actorFor(brand)).hasIndividualProfile).toBe(true);
    expect((await actorFor(model)).hasIndividualProfile).toBe(true);
    expect((await actorFor(plain)).hasIndividualProfile).toBe(false);
  });
});
