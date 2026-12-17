import { beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { myPhoto } from "@/lib/domain/account";
import { buildExport } from "@/lib/domain/data-export";
import { today } from "@/lib/domain/dates";
import { openImage } from "@/lib/domain/files";
import { personDetail, searchPeople } from "@/lib/domain/people";
import { loadSettings } from "@/lib/domain/settings";
import { actorFor, call, db, makeAgency, makeUser, outcome, reset, upload, uploadImage } from "./setup";

const model = (overrides: Record<string, unknown> = {}) => ({
  role: "freelance_model", professionalName: "Synthetic Model", dateOfBirth: "1998-04-04", country: "BG", city: "Sofia",
  portfolioUrl: "https://portfolio.example.test", experience: "Synthetic experience for an automated test.", ...overrides,
});

let reviewer: string, verifier: string;
beforeEach(async () => {
  await reset();
  reviewer = await makeUser({ staff: ["membership_reviewer"] });
  verifier = await makeUser({ staff: ["verification_reviewer"] });
});

async function approve(applicationId: string) {
  await call(reviewer, "POST", `/admin/applications/${applicationId}/start`);
  for (const check of await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.applicationId, applicationId))) {
    await call(verifier, "POST", `/admin/verifications/${check.id}/decide`, { status: "verified" });
  }
  await call(reviewer, "POST", `/admin/applications/${applicationId}/approve`);
}

describe("application pictures", () => {
  test("a submitted picture is stored on the application", async () => {
    const user = await makeUser();
    const image = await uploadImage(user, "profile_image");
    const { id } = await call<{ id: string }>(user, "POST", "/applications", { ...model(), profileImage: [image] });
    const [row] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(row!.profileImageFileId).toBe(image);
    expect(row!.answers).not.toHaveProperty("profileImage");
  });

  test("a picture is optional and a stored one survives a resubmission", async () => {
    const user = await makeUser();
    const image = await uploadImage(user, "profile_image");
    const { id } = await call<{ id: string }>(user, "POST", "/applications", { ...model(), profileImage: [image] });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await call(reviewer, "POST", `/admin/applications/${id}/request-information`, { message: "More detail, please." });
    await call(user, "POST", "/applications", model({ portfolioUrl: "https://new.example.test" }));
    const [row] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(row!.profileImageFileId).toBe(image);
  });

  test("a picture owned by someone else is refused", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const image = await uploadImage(owner, "profile_image");
    expect(await outcome(call(other, "POST", "/applications", { ...model(), profileImage: [image] }))).toBe("invalid:profileImage=bad_file");
  });

  test("a file uploaded for another purpose is refused", async () => {
    const user = await makeUser();
    const document = await upload(user, "identity");
    expect(await outcome(call(user, "POST", "/applications", { ...model(), profileImage: [document] }))).toBe("invalid:profileImage=bad_file");
  });

  test("a non-image is refused at upload, before any application", async () => {
    const user = await makeUser();
    const { storeFile } = await import("@/lib/domain/files");
    expect(await outcome(storeFile(db, user, "profile_image", "synthetic.pdf", Buffer.from("%PDF-1.4 synthetic")))).toBe("file_type");
  });
});

describe("picture on approval", () => {
  test("model and photographer pictures land on their profiles", async () => {
    const modelUser = await makeUser();
    const modelImage = await uploadImage(modelUser, "profile_image");
    const { id: modelId } = await call<{ id: string }>(modelUser, "POST", "/applications", { ...model(), profileImage: [modelImage] });
    await approve(modelId);
    const [modelProfile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, modelUser));
    expect(modelProfile!.profileImageFileId).toBe(modelImage);

    const photographer = await makeUser();
    const photoImage = await uploadImage(photographer, "profile_image");
    const { id: photoId } = await call<{ id: string }>(photographer, "POST", "/applications", {
      role: "photographer", professionalName: "Synthetic Photographer", country: "BG", city: "Sofia", portfolioUrl: "https://photo.example.test",
      experience: "Synthetic experience for an automated test.", profileImage: [photoImage],
      identityFiles: [await upload(photographer, "identity")], proofFiles: [await upload(photographer, "professional_proof")],
    });
    await approve(photoId);
    const [photoProfile] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, photographer));
    expect(photoProfile!.profileImageFileId).toBe(photoImage);

    const brand = await makeUser();
    const brandImage = await uploadImage(brand, "profile_image");
    const { id: brandId } = await call<{ id: string }>(brand, "POST", "/applications", {
      role: "brand_client", companyName: "Synthetic Brand", legalName: "Synthetic Brand Ltd", registrationNumber: "SYN-4", country: "BG",
      website: "https://brand.example.test", representativeName: "Synthetic Representative", position: "Director",
      experience: "Synthetic experience for an automated test.", profileImage: [brandImage],
      businessFiles: [await upload(brand, "business")], proofFiles: [await upload(brand, "professional_proof")],
    });
    await approve(brandId);
    const [brandProfile] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, brand));
    expect(brandProfile!.profileImageFileId).toBe(brandImage);
  });

  test("an agency logo fills an empty listing and never replaces an existing one", async () => {
    const first = await makeUser();
    const logo = await uploadImage(first, "agency_logo");
    const { id } = await call<{ id: string }>(first, "POST", "/applications", {
      role: "local_agency", agencyName: "New Agency", legalName: "New Agency Ltd", registrationNumber: "SYN-2", country: "IT", city: "Milan", website: "https://new.example.test",
      contactEmail: "office@new.example.test", position: "Director", markets: ["runway"], description: "Synthetic agency for an automated test.",
      businessFiles: [await upload(first, "business")], proofFiles: [await upload(first, "professional_proof")], logo: [logo],
    });
    await approve(id);
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.name, "New Agency"));
    expect(agency!.logoFileId).toBe(logo);

    const existingLogo = await uploadImage(await makeUser(), "agency_logo");
    const listing = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ logoFileId: existingLogo }).where(eq(schema.agencyProfiles.id, listing.id));
    const second = await makeUser();
    const secondLogo = await uploadImage(second, "agency_logo");
    const { id: claimed } = await call<{ id: string }>(second, "POST", "/applications", {
      role: "local_agency", agencyName: listing.name, legalName: "Claimed Ltd", registrationNumber: "SYN-3", country: "IT", city: "Milan", website: "https://claim.example.test",
      contactEmail: "office@claim.example.test", position: "Director", markets: ["runway"], description: "Synthetic agency for an automated test.", existingAgencyId: listing.id,
      businessFiles: [await upload(second, "business")], proofFiles: [await upload(second, "professional_proof")], logo: [secondLogo],
    });
    await approve(claimed);
    const [kept] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, listing.id));
    expect(kept!.logoFileId).toBe(existingLogo);
  });
});

describe("staff access to pictures", () => {
  test("applications and people staff can open a pending picture; another member cannot", async () => {
    const applicant = await makeUser();
    const image = await uploadImage(applicant, "profile_image");
    const settings = await loadSettings(db);
    const applicationsStaff = await actorFor(await makeUser({ staff: ["membership_reviewer"] }));
    const peopleStaff = await actorFor(await makeUser({ staff: ["membership_reviewer"] }));
    const stranger = await actorFor(await makeUser());
    expect(await openImage(db, applicationsStaff, settings, image)).not.toBeNull();
    expect(await openImage(db, peopleStaff, settings, image)).not.toBeNull();
    expect(await openImage(db, stranger, settings, image)).toBeNull();
  });

  test("people rows and detail carry the picture id", async () => {
    const user = await makeUser({ name: "Picture Person" });
    const image = await uploadImage(user, "profile_image");
    await db.insert(schema.photographerProfiles).values({ userId: user, profileImageFileId: image, professionalName: "Picture Person", country: "BG", portfolioUrl: "https://p.example.test" });
    const { rows } = await searchPeople(db, { q: "Picture Person", page: 1 });
    expect(rows[0]!.photoFileId).toBe(image);
    expect((await personDetail(db, user))!.photoFileId).toBe(image);
  });
});

describe("account photo", () => {
  test("a person with both profiles updates both, and an empty list clears them", async () => {
    const user = await makeUser();
    await db.insert(schema.photographerProfiles).values({ userId: user, professionalName: "P", country: "BG", portfolioUrl: "https://p.example.test" });
    await db.insert(schema.brandClientProfiles).values({ userId: user, companyName: "B", country: "BG", representativeName: "R", position: "Director" });
    const image = await uploadImage(user, "profile_image");
    await call(user, "PATCH", "/account/photo", { image: [image] });
    const [photographer] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, user));
    const [brand] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, user));
    expect(photographer!.profileImageFileId).toBe(image);
    expect(brand!.profileImageFileId).toBe(image);
    await call(user, "PATCH", "/account/photo", { image: [] });
    const [cleared] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, user));
    expect(cleared!.profileImageFileId).toBeNull();
  });

  test("a model with no photographer or brand profile is refused", async () => {
    const user = await makeUser();
    await db.insert(schema.modelProfiles).values({ userId: user, slug: "model-photo", professionalName: "M", country: "BG" });
    expect(await outcome(call(user, "PATCH", "/account/photo", { image: [] }))).toBe("not_found");
  });

  test("a file uploaded for another purpose is refused", async () => {
    const user = await makeUser();
    await db.insert(schema.photographerProfiles).values({ userId: user, professionalName: "P", country: "BG", portfolioUrl: "https://p.example.test" });
    const document = await upload(user, "identity");
    expect(await outcome(call(user, "PATCH", "/account/photo", { image: [document] }))).toBe("invalid:image=bad_file");
  });

  test("an archived photographer or brand profile cannot change its photo", async () => {
    const photographerUser = await makeUser();
    const originalImage = await uploadImage(photographerUser, "profile_image");
    await db.insert(schema.photographerProfiles).values({
      userId: photographerUser, professionalName: "Archived P", country: "BG", portfolioUrl: "https://p.example.test",
      profileImageFileId: originalImage, archivedAt: new Date(),
    });
    const replacement = await uploadImage(photographerUser, "profile_image");
    expect(await outcome(call(photographerUser, "PATCH", "/account/photo", { image: [replacement] }))).toBe("wrong_state");
    expect(await myPhoto(db, photographerUser)).toEqual({ fileId: originalImage, archived: true });

    const brandUser = await makeUser();
    await db.insert(schema.brandClientProfiles).values({
      userId: brandUser, companyName: "Archived B", country: "BG", representativeName: "R", position: "Director", archivedAt: new Date(),
    });
    const brandImage = await uploadImage(brandUser, "profile_image");
    expect(await outcome(call(brandUser, "PATCH", "/account/photo", { image: [brandImage] }))).toBe("wrong_state");
    expect(await myPhoto(db, brandUser)).toEqual({ fileId: null, archived: true });
  });
});

describe("public profile images", () => {
  const minorBirth = () => `${Number(today().slice(0, 4)) - 10}-01-01`;

  test("visible adult models and visible photographers and brands are public", async () => {
    const settings = await loadSettings(db);

    const modelUser = await makeUser({ roles: ["represented_model"] });
    const modelImage = await uploadImage(modelUser, "profile_image");
    await db.insert(schema.modelProfiles).values({
      userId: modelUser, slug: "public-picture-model", professionalName: "Public Picture Model", country: "FR", visibility: "members", profileImageFileId: modelImage,
    });
    const [modelProfile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.profileImageFileId, modelImage));
    await db.insert(schema.modelPrivate).values({ modelProfileId: modelProfile!.id, dateOfBirth: "1990-01-01" });
    const modelResult = await openImage(db, null, settings, modelImage);
    expect(modelResult).not.toBeNull();
    expect(modelResult!.isPublic).toBe(true);

    const photographer = await makeUser({ roles: ["photographer"] });
    const photographerImage = await uploadImage(photographer, "profile_image");
    await db.insert(schema.photographerProfiles).values({
      userId: photographer, professionalName: "Public Photographer", country: "BG", portfolioUrl: "https://portfolio.example.test", profileImageFileId: photographerImage,
    });
    const photographerResult = await openImage(db, null, settings, photographerImage);
    expect(photographerResult).not.toBeNull();
    expect(photographerResult!.isPublic).toBe(true);

    const brand = await makeUser({ roles: ["brand_client"] });
    const brandImage = await uploadImage(brand, "profile_image");
    await db.insert(schema.brandClientProfiles).values({
      userId: brand, companyName: "Public Brand", country: "DE", representativeName: "Representative", position: "Director", profileImageFileId: brandImage,
    });
    const brandResult = await openImage(db, null, settings, brandImage);
    expect(brandResult).not.toBeNull();
    expect(brandResult!.isPublic).toBe(true);
  });

  test("listed agency logos are public and unlisted logos are hidden", async () => {
    const settings = await loadSettings(db);
    const owner = await makeUser();
    const listed = await makeAgency("local");
    const listedLogo = await uploadImage(owner, "agency_logo");
    await db.update(schema.agencyProfiles).set({ logoFileId: listedLogo }).where(eq(schema.agencyProfiles.id, listed.id));
    expect((await openImage(db, null, settings, listedLogo))?.isPublic).toBe(true);

    const unlisted = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, unlisted.id));
    const hiddenLogo = await uploadImage(owner, "agency_logo");
    await db.update(schema.agencyProfiles).set({ logoFileId: hiddenLogo }).where(eq(schema.agencyProfiles.id, unlisted.id));
    expect(await openImage(db, null, settings, hiddenLogo)).toBeNull();
  });

  test("private and suspended model pictures are hidden, and visible minors are member-only", async () => {
    const settings = await loadSettings(db);
    const member = await actorFor(await makeUser({ roles: ["local_agency"] }));

    const privateOwner = await makeUser({ roles: ["represented_model"] });
    const privateImage = await uploadImage(privateOwner, "profile_image");
    const [privateProfile] = await db.insert(schema.modelProfiles).values({
      userId: privateOwner, slug: "private-picture-model", professionalName: "Private Picture Model", country: "FR", visibility: "private", profileImageFileId: privateImage,
    }).returning();
    await db.insert(schema.modelPrivate).values({ modelProfileId: privateProfile!.id, dateOfBirth: "1990-01-01" });
    expect(await openImage(db, null, settings, privateImage)).toBeNull();
    expect(await openImage(db, member, settings, privateImage)).toBeNull();

    const suspendedOwner = await makeUser({ roles: ["represented_model"] });
    const suspendedImage = await uploadImage(suspendedOwner, "profile_image");
    const [suspendedProfile] = await db.insert(schema.modelProfiles).values({
      userId: suspendedOwner, slug: "suspended-picture-model", professionalName: "Suspended Picture Model", country: "FR", visibility: "members", profileImageFileId: suspendedImage,
    }).returning();
    await db.insert(schema.modelPrivate).values({ modelProfileId: suspendedProfile!.id, dateOfBirth: "1990-01-01" });
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedOwner));
    expect(await openImage(db, null, settings, suspendedImage)).toBeNull();
    expect(await openImage(db, member, settings, suspendedImage)).toBeNull();

    const minorOwner = await makeUser({ roles: ["freelance_model"] });
    const minorImage = await uploadImage(minorOwner, "profile_image");
    const [minorProfile] = await db.insert(schema.modelProfiles).values({
      userId: minorOwner, slug: "minor-picture-model", professionalName: "Minor Picture Model", country: "FR", visibility: "members", profileImageFileId: minorImage,
    }).returning();
    await db.insert(schema.modelPrivate).values({ modelProfileId: minorProfile!.id, dateOfBirth: minorBirth() });
    expect(await openImage(db, null, settings, minorImage)).toBeNull();
    const minorResult = await openImage(db, member, settings, minorImage);
    expect(minorResult).not.toBeNull();
    expect(minorResult!.isPublic).toBe(false);
    expect(await openImage(db, await actorFor(minorOwner), settings, minorImage)).not.toBeNull();
  });

  test("private, suspended, revoked and roleless photographer and brand pictures are hidden", async () => {
    const settings = await loadSettings(db);
    const member = await actorFor(await makeUser({ roles: ["local_agency"] }));
    const expectHidden = async (image: string) => {
      expect(await openImage(db, null, settings, image)).toBeNull();
      expect(await openImage(db, member, settings, image)).toBeNull();
    };

    const privatePhotographer = await makeUser({ roles: ["photographer"] });
    const privatePhotographerImage = await uploadImage(privatePhotographer, "profile_image");
    await db.insert(schema.photographerProfiles).values({
      userId: privatePhotographer, professionalName: "Private Photographer", country: "BG", portfolioUrl: "https://portfolio.example.test",
      visibility: "private", profileImageFileId: privatePhotographerImage,
    });
    await expectHidden(privatePhotographerImage);

    const suspendedPhotographer = await makeUser({ roles: ["photographer"] });
    const suspendedPhotographerImage = await uploadImage(suspendedPhotographer, "profile_image");
    await db.insert(schema.photographerProfiles).values({
      userId: suspendedPhotographer, professionalName: "Suspended Photographer", country: "BG", portfolioUrl: "https://portfolio.example.test",
      profileImageFileId: suspendedPhotographerImage,
    });
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedPhotographer));
    await expectHidden(suspendedPhotographerImage);

    const revokedPhotographer = await makeUser({ roles: ["photographer"] });
    const revokedPhotographerImage = await uploadImage(revokedPhotographer, "profile_image");
    await db.insert(schema.photographerProfiles).values({
      userId: revokedPhotographer, professionalName: "Revoked Photographer", country: "BG", portfolioUrl: "https://portfolio.example.test",
      profileImageFileId: revokedPhotographerImage,
    });
    await db.update(schema.userRoles).set({ revokedAt: new Date() })
      .where(and(eq(schema.userRoles.userId, revokedPhotographer), eq(schema.userRoles.role, "photographer")));
    await expectHidden(revokedPhotographerImage);

    const rolelessBrand = await makeUser();
    const rolelessBrandImage = await uploadImage(rolelessBrand, "profile_image");
    await db.insert(schema.brandClientProfiles).values({
      userId: rolelessBrand, companyName: "Roleless Brand", country: "DE", representativeName: "Representative", position: "Director", profileImageFileId: rolelessBrandImage,
    });
    await expectHidden(rolelessBrandImage);

    const suspendedBrand = await makeUser({ roles: ["brand_client"] });
    const suspendedBrandImage = await uploadImage(suspendedBrand, "profile_image");
    await db.insert(schema.brandClientProfiles).values({
      userId: suspendedBrand, companyName: "Suspended Brand", country: "DE", representativeName: "Representative", position: "Director", profileImageFileId: suspendedBrandImage,
    });
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedBrand));
    await expectHidden(suspendedBrandImage);

    const revokedBrand = await makeUser({ roles: ["brand_client"] });
    const revokedBrandImage = await uploadImage(revokedBrand, "profile_image");
    await db.insert(schema.brandClientProfiles).values({
      userId: revokedBrand, companyName: "Revoked Brand", country: "DE", representativeName: "Representative", position: "Director", profileImageFileId: revokedBrandImage,
    });
    await db.update(schema.userRoles).set({ revokedAt: new Date() })
      .where(and(eq(schema.userRoles.userId, revokedBrand), eq(schema.userRoles.role, "brand_client")));
    await expectHidden(revokedBrandImage);
  });
});

describe("the export of picture data", () => {
  test("the export carries picture ids", async () => {
    const user = await makeUser();
    const image = await uploadImage(user, "profile_image");
    await call(user, "POST", "/applications", { ...model(), profileImage: [image] });
    await db.insert(schema.modelProfiles).values({ userId: user, slug: "synthetic-picture-model", professionalName: "Synthetic Model Profile", country: "BG", profileImageFileId: image });
    await db.insert(schema.photographerProfiles).values({ userId: user, profileImageFileId: image, professionalName: "Synthetic Photographer", country: "BG", portfolioUrl: "https://photo.example.test" });
    await db.insert(schema.brandClientProfiles).values({ userId: user, profileImageFileId: image, companyName: "Synthetic Brand", country: "BG", representativeName: "Synthetic Representative", position: "Director" });
    const data = await buildExport(db, user, { forGuardian: false });
    const application = data.applications.find((row) => row.role === "freelance_model")!;
    expect(application).toMatchObject({ profileImageFileId: image });
    expect(data.profile.model).toMatchObject({ profileImageFileId: image });
    expect(data.profile.photographer).toMatchObject({ profileImageFileId: image });
    expect(data.profile.brandOrClient).toMatchObject({ profileImageFileId: image });
  });
});
