import { beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { agencyFilterSchema, searchAgencies } from "@/lib/domain/agencies";
import { brandFilterSchema, brandByUserId, listedBrandCountries, searchBrands } from "@/lib/domain/brands";
import { MEMBER_ROLES } from "@/lib/domain/constants";
import { searchModels } from "@/lib/domain/models";
import { searchPhotographers } from "@/lib/domain/photographers";
import { loadSettings } from "@/lib/domain/settings";
import { authorize } from "@/lib/permissions/check";
import { actorFor, db, makeAgency, makeModel, makeUser, outcome, reset } from "./setup";

beforeEach(reset);

let counter = 0;

async function makeBrand(owner: string, options: { name?: string; country?: string } = {}) {
  counter += 1;
  const [profile] = await db.insert(schema.brandClientProfiles).values({
    userId: owner,
    companyName: options.name ?? `Sample Brand ${counter}`,
    country: options.country ?? "DE",
    website: `https://brand-${counter}.example.test`,
    representativeName: `Representative ${counter}`,
    position: "Director",
  }).returning();
  return profile!;
}

async function makePhotographer(owner: string, options: { visibility?: "private" | "members" } = {}) {
  counter += 1;
  const [profile] = await db.insert(schema.photographerProfiles).values({
    userId: owner,
    professionalName: `Sample Photographer ${counter}`,
    country: "FR",
    city: "Paris",
    portfolioUrl: `https://portfolio-${counter}.example.test`,
    visibility: options.visibility ?? "members",
  }).returning();
  return profile!;
}

describe("brand member directory", () => {
  test("search returns full gated fields only for active, non-suspended brands", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    const visible = await makeBrand(owner, { name: "Visible Brand", country: "ES" });

    const rolelessOwner = await makeUser();
    await makeBrand(rolelessOwner, { name: "Roleless Brand" });

    const suspendedOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(suspendedOwner, { name: "Suspended Brand" });
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedOwner));

    const revokedOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(revokedOwner, { name: "Revoked Brand" });
    await db.update(schema.userRoles).set({ revokedAt: new Date() })
      .where(and(eq(schema.userRoles.userId, revokedOwner), eq(schema.userRoles.role, "brand_client")));

    const settings = await loadSettings(db);
    const actor = await actorFor(await makeUser({ roles: ["mother_agency"] }));
    const result = await searchBrands(db, actor, settings, { page: 1 });

    expect(result.total).toBe(1);
    expect(result.rows).toEqual([{
      userId: owner,
      companyName: "Visible Brand",
      country: "ES",
      website: visible.website,
      representativeName: visible.representativeName,
      position: "Director",
      profileImageFileId: null,
      archived: false,
      createdAt: visible.createdAt,
    }]);
    expect(Object.keys(result.rows[0]!).sort()).toEqual([
      "archived", "companyName", "country", "createdAt", "position", "profileImageFileId", "representativeName", "userId", "website",
    ]);
  });

  test("search filters by name and country, sorts and paginates", async () => {
    const firstOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(firstOwner, { name: "Alpha Brand", country: "IT" });
    await db.update(schema.brandClientProfiles).set({ createdAt: new Date("2026-01-01T00:00:00Z") }).where(eq(schema.brandClientProfiles.userId, firstOwner));
    const secondOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(secondOwner, { name: "Beta Brand", country: "FR" });
    await db.update(schema.brandClientProfiles).set({ createdAt: new Date("2026-06-01T00:00:00Z") }).where(eq(schema.brandClientProfiles.userId, secondOwner));

    const settings = await loadSettings(db);
    const actor = await actorFor(await makeUser({ roles: ["represented_model"] }));

    expect((await searchBrands(db, actor, settings, { q: "alpha", page: 1 })).rows.map((row) => row.userId)).toEqual([firstOwner]);
    expect((await searchBrands(db, actor, settings, { country: "FR", page: 1 })).rows.map((row) => row.userId)).toEqual([secondOwner]);
    expect((await searchBrands(db, actor, settings, { q: "alpha", country: "FR", page: 1 })).total).toBe(0);
    expect((await searchBrands(db, actor, settings, { q: "%", page: 1 })).total).toBe(0);
    expect((await searchBrands(db, actor, settings, { sort: "newest", page: 1 })).rows.map((row) => row.userId)).toEqual([secondOwner, firstOwner]);
  });

  test("brandByUserId returns the full profile and hides invisible brands", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    const { archivedAt: _archivedAt, claimable: _claimable, visibility: _visibility, publicListing: _publicListing, ...visible } = await makeBrand(owner);
    const rolelessOwner = await makeUser();
    await makeBrand(rolelessOwner);
    const suspendedOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(suspendedOwner);
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedOwner));
    const revokedOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(revokedOwner);
    await db.update(schema.userRoles).set({ revokedAt: new Date() })
      .where(and(eq(schema.userRoles.userId, revokedOwner), eq(schema.userRoles.role, "brand_client")));

    const settings = await loadSettings(db);
    const actor = await actorFor(await makeUser({ roles: ["photographer"] }));

    expect(await brandByUserId(db, actor, settings, owner)).toMatchObject(visible);
    expect(await brandByUserId(db, actor, settings, rolelessOwner)).toBeNull();
    expect(await brandByUserId(db, actor, settings, suspendedOwner)).toBeNull();
    expect(await brandByUserId(db, actor, settings, revokedOwner)).toBeNull();
    expect(await brandByUserId(db, actor, settings, "no-such-user")).toBeNull();
  });

  test("country options include only visible brands", async () => {
    await makeBrand(await makeUser({ roles: ["brand_client"] }), { country: "NL" });
    await makeBrand(await makeUser(), { country: "BE" });
    const revokedOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(revokedOwner, { country: "SE" });
    await db.update(schema.userRoles).set({ revokedAt: new Date() })
      .where(and(eq(schema.userRoles.userId, revokedOwner), eq(schema.userRoles.role, "brand_client")));

    expect(await listedBrandCountries(db)).toEqual(["NL"]);
  });

  test("unpaid and unapproved accounts are refused with the matching code", async () => {
    const owner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(owner);
    const settings = await loadSettings(db);
    const unpaid = await actorFor(await makeUser({ roles: ["brand_client"], paid: false }));
    const unapproved = await actorFor(await makeUser());

    expect(await outcome(searchBrands(db, unpaid, settings, { page: 1 }))).toBe("membership_inactive");
    expect(await outcome(brandByUserId(db, unpaid, settings, owner))).toBe("membership_inactive");
    expect(await outcome(searchBrands(db, unapproved, settings, { page: 1 }))).toBe("not_approved");
    expect(await outcome(brandByUserId(db, unapproved, settings, owner))).toBe("not_approved");
  });

  test("brand filter schema defaults, trims and validates", () => {
    expect(brandFilterSchema.parse({})).toEqual({ sort: "name", page: 1 });
    expect(brandFilterSchema.parse({ q: "  brand ", country: "DE", sort: "newest", page: "2" })).toEqual({ q: "brand", country: "DE", sort: "newest", page: 2 });
    expect(brandFilterSchema.safeParse({ country: "DEU" }).success).toBe(false);
    expect(brandFilterSchema.safeParse({ page: 0 }).success).toBe(false);
    expect(brandFilterSchema.safeParse({ sort: "place" }).success).toBe(false);
  });
});

describe("symmetric member browsing", () => {
  test("every role with active membership can browse brands, photographers, models and agencies", async () => {
    const brandOwner = await makeUser({ roles: ["brand_client"] });
    await makeBrand(brandOwner);
    await makePhotographer(await makeUser({ roles: ["photographer"] }));
    await makeModel(await makeUser({ roles: ["represented_model"] }));
    await makeAgency("mother");
    const settings = await loadSettings(db);

    for (const role of MEMBER_ROLES) {
      const actor = await actorFor(await makeUser({ roles: [role] }));
      expect(await outcome(searchBrands(db, actor, settings, { page: 1 })), `${role} brands`).toBe("ok");
      expect(await outcome(searchPhotographers(db, actor, settings, { page: 1 })), `${role} photographers`).toBe("ok");
      expect(await outcome(searchModels(db, actor, settings, { page: 1 })), `${role} models`).toBe("ok");
      expect(await outcome(searchAgencies(db, agencyFilterSchema.parse({ page: 1 }), settings)), `${role} agencies`).toBe("ok");
      expect(await outcome((async () => authorize(actor, "browse_directory", settings))()), `${role} agency access`).toBe("ok");
    }
  });

  test("unpaid members are refused browsing with membership_inactive", async () => {
    const settings = await loadSettings(db);
    for (const role of MEMBER_ROLES) {
      const actor = await actorFor(await makeUser({ roles: [role], paid: false }));
      expect(await outcome(searchBrands(db, actor, settings, { page: 1 })), `${role} brands`).toBe("membership_inactive");
      expect(await outcome(searchPhotographers(db, actor, settings, { page: 1 })), `${role} photographers`).toBe("membership_inactive");
      expect(await outcome(searchModels(db, actor, settings, { page: 1 })), `${role} models`).toBe("membership_inactive");
      expect(await outcome((async () => authorize(actor, "browse_directory", settings))()), `${role} agency access`).toBe("membership_inactive");
    }
  });
});
