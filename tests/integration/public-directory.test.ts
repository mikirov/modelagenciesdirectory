import { beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { today } from "@/lib/domain/dates";
import {
  PUBLIC_DIRECTORY_PAGE_SIZE, PUBLIC_MEMBER_TYPES, memberProfilePath, paywallTarget, publicDirectoryCountries, publicDirectoryPath,
  publicSummary, publicSummaryFilterSchema, publicSummaryPath, searchPublicDirectory, summaryCapability, type PublicSummary,
} from "@/lib/domain/public-directory";
import { actorFor, db, makeAgency, makeModel, makeUser, reset, uploadImage } from "./setup";

beforeEach(reset);

const SUMMARY_KEYS = ["archived", "city", "country", "id", "imageFileId", "key", "name", "slug", "type"];

const minorBirth = () => `${Number(today().slice(0, 4)) - 10}-01-01`;

async function makePhotographer(owner: string, options: { visibility?: "private" | "members"; name?: string; country?: string } = {}) {
  const image = await uploadImage(owner, "profile_image");
  const [profile] = await db.insert(schema.photographerProfiles).values({
    userId: owner, professionalName: options.name ?? "Sample Photographer", country: options.country ?? "BG", city: "Sofia",
    portfolioUrl: "https://SECRET-PORTFOLIO.example.test", visibility: options.visibility ?? "members", profileImageFileId: image,
  }).returning();
  return { profile: profile!, image };
}

async function makeBrand(owner: string, options: { name?: string; country?: string } = {}) {
  const image = await uploadImage(owner, "profile_image");
  const [profile] = await db.insert(schema.brandClientProfiles).values({
    userId: owner, companyName: options.name ?? "Sample Brand", country: options.country ?? "DE",
    website: "https://SECRET-BRAND.example.test", representativeName: "SECRET-REPRESENTATIVE", position: "Director", profileImageFileId: image,
  }).returning();
  return { profile: profile!, image };
}

describe("public summary directory", () => {
  test("agency search lists only listed agencies with summary fields", async () => {
    const logoOwner = await makeUser();
    const logo = await uploadImage(logoOwner, "agency_logo");
    const listed = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({
      name: "Public Agency", country: "IT", city: "Milan", description: "SECRET-AGENCY-DESCRIPTION", logoFileId: logo,
    }).where(eq(schema.agencyProfiles.id, listed.id));
    await db.insert(schema.agencyPrivate).values({ agencyId: listed.id, legalName: "SECRET-LEGAL-NAME", contactEmail: "secret@example.test" });
    const unlisted = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, unlisted.id));

    const result = await searchPublicDirectory(db, "agency", { page: 1 });
    expect(result.total).toBe(1);
    expect(result.rows).toEqual([{
      type: "agency", id: listed.id, slug: listed.slug, key: listed.slug, name: "Public Agency", country: "IT", city: "Milan", imageFileId: logo, archived: false,
    }]);
    expect(Object.keys(result.rows[0]!).sort()).toEqual(SUMMARY_KEYS);
    expect(JSON.stringify(result)).not.toMatch(/SECRET|secret@/);
  });

  test("model search excludes private, suspended and under-18 profiles", async () => {
    const adultOwner = await makeUser({ roles: ["represented_model"] });
    const adult = await makeModel(adultOwner, "1990-01-01");
    const image = await uploadImage(adultOwner, "profile_image");
    await db.update(schema.modelProfiles).set({
      professionalName: "Public Model", bio: "SECRET-MODEL-BIO", city: "SECRET-MODEL-CITY", showCity: true, profileImageFileId: image,
    }).where(eq(schema.modelProfiles.id, adult.id));

    const privateModel = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ visibility: "private" }).where(eq(schema.modelProfiles.id, privateModel.id));

    const suspendedOwner = await makeUser({ roles: ["represented_model"] });
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedOwner));
    await makeModel(suspendedOwner, "1990-01-01");

    const minor = await makeModel(await makeUser({ roles: ["freelance_model"] }), minorBirth());

    const result = await searchPublicDirectory(db, "model", { page: 1 });
    expect(result.total).toBe(1);
    expect(result.rows).toEqual([{
      type: "model", id: adult.id, slug: adult.slug, key: adult.slug, name: "Public Model", country: "FR", city: null, imageFileId: image, archived: false,
    }]);
    expect(Object.keys(result.rows[0]!).sort()).toEqual(SUMMARY_KEYS);
    expect(JSON.stringify(result)).not.toMatch(/SECRET|1990-01-01/);
    expect(minor.id).not.toBe(adult.id);
  });

  test("photographer search requires a visible profile and an active role", async () => {
    const owner = await makeUser({ roles: ["photographer"] });
    const visible = await makePhotographer(owner, { name: "Public Photographer", country: "PT" });
    await makePhotographer(await makeUser({ roles: ["photographer"] }), { visibility: "private" });

    const suspendedOwner = await makeUser({ roles: ["photographer"] });
    await makePhotographer(suspendedOwner);
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedOwner));

    const revokedOwner = await makeUser({ roles: ["photographer"] });
    await makePhotographer(revokedOwner);
    await db.update(schema.userRoles).set({ revokedAt: new Date() })
      .where(and(eq(schema.userRoles.userId, revokedOwner), eq(schema.userRoles.role, "photographer")));

    const result = await searchPublicDirectory(db, "photographer", { page: 1 });
    expect(result.total).toBe(1);
    expect(result.rows).toEqual([{
      type: "photographer", id: owner, slug: null, key: owner, name: "Public Photographer", country: "PT", city: null, imageFileId: visible.image, archived: false,
    }]);
    expect(Object.keys(result.rows[0]!).sort()).toEqual(SUMMARY_KEYS);
    expect(JSON.stringify(result)).not.toMatch(/SECRET/);
  });

  test("brand search requires an active brand role and a non-suspended owner", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    const visible = await makeBrand(owner, { name: "Public Brand", country: "ES" });

    await makeBrand(await makeUser());

    const suspendedOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(suspendedOwner);
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedOwner));

    const revokedOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(revokedOwner);
    await db.update(schema.userRoles).set({ revokedAt: new Date() })
      .where(and(eq(schema.userRoles.userId, revokedOwner), eq(schema.userRoles.role, "brand_client")));

    const result = await searchPublicDirectory(db, "brand", { page: 1 });
    expect(result.total).toBe(1);
    expect(result.rows).toEqual([{
      type: "brand", id: owner, slug: null, key: owner, name: "Public Brand", country: "ES", city: null, imageFileId: visible.image, archived: false,
    }]);
    expect(Object.keys(result.rows[0]!).sort()).toEqual(SUMMARY_KEYS);
    expect(JSON.stringify(result)).not.toMatch(/SECRET/);
  });

  test("search filters by name and country for every type", async () => {
    const agency = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ name: "Alpha Agency", country: "IT" }).where(eq(schema.agencyProfiles.id, agency.id));
    const otherAgency = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ name: "Beta Agency", country: "FR" }).where(eq(schema.agencyProfiles.id, otherAgency.id));

    const modelOwner = await makeUser({ roles: ["represented_model"] });
    const model = await makeModel(modelOwner);
    await db.update(schema.modelProfiles).set({ professionalName: "Alpha Model", country: "IT" }).where(eq(schema.modelProfiles.id, model.id));
    const otherModel = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ professionalName: "Beta Model", country: "FR" }).where(eq(schema.modelProfiles.id, otherModel.id));

    const photographerOwner = await makeUser({ roles: ["photographer"] });
    await makePhotographer(photographerOwner, { name: "Alpha Photographer", country: "IT" });
    const otherPhotographer = await makeUser({ roles: ["photographer"] });
    await makePhotographer(otherPhotographer, { name: "Beta Photographer", country: "FR" });

    const brandOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(brandOwner, { name: "Alpha Brand", country: "IT" });
    const otherBrand = await makeUser({ roles: ["brand_client"] });
    await makeBrand(otherBrand, { name: "Beta Brand", country: "FR" });

    const cases = [
      ["agency", agency.id, otherAgency.id],
      ["model", model.id, otherModel.id],
      ["photographer", photographerOwner, otherPhotographer],
      ["brand", brandOwner, otherBrand],
    ] as const;

    for (const [type, first, second] of cases) {
      expect((await searchPublicDirectory(db, type, { q: "alpha", page: 1 })).rows.map((row) => row.id)).toEqual([first]);
      expect((await searchPublicDirectory(db, type, { country: "FR", page: 1 })).rows.map((row) => row.id)).toEqual([second]);
      expect((await searchPublicDirectory(db, type, { q: "alpha", country: "FR", page: 1 })).total).toBe(0);
      expect((await searchPublicDirectory(db, type, { q: "%", page: 1 })).total).toBe(0);
    }
  });

  test("pagination uses the public page size and reports the full total", async () => {
    for (let index = 0; index < PUBLIC_DIRECTORY_PAGE_SIZE + 1; index += 1) await makeAgency("mother");
    const first = await searchPublicDirectory(db, "agency", { page: 1 });
    const second = await searchPublicDirectory(db, "agency", { page: 2 });
    expect(PUBLIC_DIRECTORY_PAGE_SIZE).toBe(24);
    expect(first.total).toBe(25);
    expect(first.rows).toHaveLength(24);
    expect(second.total).toBe(25);
    expect(second.rows).toHaveLength(1);
    expect(first.rows.some((row) => row.id === second.rows[0]!.id)).toBe(false);
    expect((await searchPublicDirectory(db, "agency", { page: 10_000 })).rows).toEqual([]);
  });

  test("filter schema trims, defaults the page and validates its limits", () => {
    expect(publicSummaryFilterSchema.parse({})).toEqual({ page: 1 });
    expect(publicSummaryFilterSchema.parse({ q: "  name ", country: "IT", page: "2" })).toEqual({ q: "name", country: "IT", page: 2 });
    expect(publicSummaryFilterSchema.safeParse({ page: 0 }).success).toBe(false);
    expect(publicSummaryFilterSchema.safeParse({ page: 10_001 }).success).toBe(false);
    expect(publicSummaryFilterSchema.safeParse({ country: "ITA" }).success).toBe(false);
    expect(publicSummaryFilterSchema.safeParse({ q: "x".repeat(101) }).success).toBe(false);
  });
});

describe("public summary lookup", () => {
  test("returns visible summaries by slug or user id and null for hidden keys", async () => {
    const listed = await makeAgency("mother");
    const unlisted = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, unlisted.id));
    const adult = await makeModel(await makeUser({ roles: ["represented_model"] }), "1990-01-01");
    const minor = await makeModel(await makeUser({ roles: ["freelance_model"] }), minorBirth());
    const privateModel = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ visibility: "private" }).where(eq(schema.modelProfiles.id, privateModel.id));
    const photographer = await makeUser({ roles: ["photographer"] });
    await makePhotographer(photographer);
    const hiddenPhotographer = await makeUser({ roles: ["photographer"] });
    await makePhotographer(hiddenPhotographer, { visibility: "private" });
    const brand = await makeUser({ roles: ["brand_client"] });
    await makeBrand(brand);
    const rolelessBrand = await makeUser();
    await makeBrand(rolelessBrand);

    expect(await publicSummary(db, "agency", listed.slug)).toMatchObject({ type: "agency", id: listed.id, key: listed.slug, slug: listed.slug });
    expect(await publicSummary(db, "model", adult.slug)).toMatchObject({ type: "model", id: adult.id, key: adult.slug, slug: adult.slug });
    expect(await publicSummary(db, "photographer", photographer)).toMatchObject({ type: "photographer", id: photographer, key: photographer, slug: null });
    expect(await publicSummary(db, "brand", brand)).toMatchObject({ type: "brand", id: brand, key: brand, slug: null });

    expect(await publicSummary(db, "agency", unlisted.slug)).toBeNull();
    expect(await publicSummary(db, "model", minor.slug)).toBeNull();
    expect(await publicSummary(db, "model", privateModel.slug)).toBeNull();
    expect(await publicSummary(db, "photographer", hiddenPhotographer)).toBeNull();
    expect(await publicSummary(db, "brand", rolelessBrand)).toBeNull();
    expect(await publicSummary(db, "agency", "no-such-agency")).toBeNull();
    expect(await publicSummary(db, "model", "no-such-model")).toBeNull();
    expect(await publicSummary(db, "photographer", "not-a-uuid")).toBeNull();
    expect(await publicSummary(db, "brand", "not-a-uuid")).toBeNull();
  });

  test("countries include only visible profiles", async () => {
    const agency = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ country: "IT" }).where(eq(schema.agencyProfiles.id, agency.id));
    const hiddenAgency = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ country: "ES", listed: false }).where(eq(schema.agencyProfiles.id, hiddenAgency.id));

    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ country: "FR" }).where(eq(schema.modelProfiles.id, model.id));
    const hiddenModel = await makeModel(await makeUser({ roles: ["represented_model"] }), minorBirth());
    await db.update(schema.modelProfiles).set({ country: "DE" }).where(eq(schema.modelProfiles.id, hiddenModel.id));

    await makePhotographer(await makeUser({ roles: ["photographer"] }), { country: "PT" });
    await makePhotographer(await makeUser({ roles: ["photographer"] }), { country: "SE", visibility: "private" });

    await makeBrand(await makeUser({ roles: ["brand_client"] }), { country: "NL" });
    await makeBrand(await makeUser(), { country: "BE" });

    expect(await publicDirectoryCountries(db, "agency")).toEqual(["IT"]);
    expect(await publicDirectoryCountries(db, "model")).toEqual(["FR"]);
    expect(await publicDirectoryCountries(db, "photographer")).toEqual(["PT"]);
    expect(await publicDirectoryCountries(db, "brand")).toEqual(["NL"]);
  });
});

describe("public path and access helpers", () => {
  test("builds public, directory and member paths for every type", () => {
    expect([...PUBLIC_MEMBER_TYPES]).toEqual(["agency", "model", "photographer", "brand"]);
    expect(publicSummaryPath({ type: "agency", key: "acme" })).toBe("/agencies/acme");
    expect(publicSummaryPath({ type: "model", key: "jane-doe" })).toBe("/models/jane-doe");
    expect(publicSummaryPath({ type: "photographer", key: "user-1" })).toBe("/photographers/user-1");
    expect(publicSummaryPath({ type: "brand", key: "user-2" })).toBe("/brands/user-2");
    expect(publicDirectoryPath("agency")).toBe("/agencies");
    expect(publicDirectoryPath("model")).toBe("/models");
    expect(publicDirectoryPath("photographer")).toBe("/photographers");
    expect(publicDirectoryPath("brand")).toBe("/brands");
    expect(memberProfilePath("agency", "acme")).toBe("/app/agencies/acme");
    expect(memberProfilePath("model", "jane-doe")).toBe("/app/models/jane-doe");
    expect(memberProfilePath("photographer", "user-1")).toBe("/app/photographers/user-1");
    expect(memberProfilePath("brand", "user-2")).toBe("/app/brands/user-2");
  });

  test("maps each summary type to its browse capability", () => {
    expect(summaryCapability("agency")).toBe("browse_directory");
    expect(summaryCapability("model")).toBe("browse_models");
    expect(summaryCapability("photographer")).toBe("browse_photographers");
    expect(summaryCapability("brand")).toBe("browse_brands");
  });

  test("paywall targets follow the account state", async () => {
    const path = "/models/jane-doe";
    expect(paywallTarget(null, false, path)).toEqual({ href: "/auth?next=%2Fmodels%2Fjane-doe", kind: "auth" });
    expect(paywallTarget(null, true, path)).toEqual({ href: "/auth?next=%2Fmodels%2Fjane-doe", kind: "auth" });

    const inactiveActor = await actorFor(await makeUser({ roles: ["represented_model"], paid: false }));
    expect(inactiveActor.roles).toEqual(["represented_model"]);
    expect(inactiveActor.activeRoles).toEqual([]);
    expect(paywallTarget(inactiveActor, false, path)).toEqual({ href: "/app/membership", kind: "membership" });
    expect(paywallTarget(inactiveActor, true, path)).toEqual({ href: "/app/membership", kind: "membership" });

    const applicantActor = await actorFor(await makeUser());
    expect(paywallTarget(applicantActor, true, path)).toEqual({ href: "/app/application", kind: "application" });

    const rolelessActor = await actorFor(await makeUser());
    expect(paywallTarget(rolelessActor, false, path)).toEqual({ href: "/app/apply", kind: "apply" });
  });
});

describe("public summary row type", () => {
  test("contains only the public summary fields", () => {
    const row: PublicSummary = { type: "agency", id: "id", slug: "slug", key: "slug", name: "Name", country: "IT", city: "Milan", imageFileId: null, archived: false };
    expect(Object.keys(row).sort()).toEqual(SUMMARY_KEYS);
  });
});
