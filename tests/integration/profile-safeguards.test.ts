import { beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { today } from "@/lib/domain/dates";
import { openImage } from "@/lib/domain/files";
import { searchPhotographers } from "@/lib/domain/photographers";
import { publicSummary, searchPublicDirectory } from "@/lib/domain/public-directory";
import { loadSettings } from "@/lib/domain/settings";
import { actorFor, call, db, makeModel, makeUser, outcome, reset, uploadImage } from "./setup";

beforeEach(reset);

const minorBirth = () => `${Number(today().slice(0, 4)) - 15}-01-01`;

async function makePhotographerProfile(owner: string) {
  const image = await uploadImage(owner, "profile_image");
  await db.insert(schema.photographerProfiles).values({
    userId: owner, professionalName: "Young Photographer", country: "BG", city: "Sofia", portfolioUrl: "https://example.test", visibility: "members", profileImageFileId: image,
  });
  return image;
}

describe("a minor whose role is photographer", () => {
  test("with a model profile from before is hidden from both photographer directories and their portrait is not public", async () => {
    const minor = await makeUser({ roles: ["photographer"] });
    const model = await makeModel(minor, minorBirth());
    // The guardian hid the model profile; the photographer profile was left visible.
    await db.update(schema.modelProfiles).set({ visibility: "private" }).where(eq(schema.modelProfiles.id, model.id));
    const image = await makePhotographerProfile(minor);
    const adult = await makeUser({ roles: ["photographer"] });
    await makePhotographerProfile(adult);

    const settings = await loadSettings(db);
    const publicList = await searchPublicDirectory(db, "photographer", { page: 1 });
    expect(publicList.rows.map((row) => row.id)).toEqual([adult]);
    expect(await publicSummary(db, "photographer", minor)).toBeNull();

    const browser = await actorFor(await makeUser({ roles: ["mother_agency"] }));
    const memberList = await searchPhotographers(db, browser, settings, { page: 1 });
    expect(memberList.rows.map((row) => row.userId)).toEqual([adult]);

    expect(await openImage(db, null, settings, image)).toBeNull();
    expect(await openImage(db, browser, settings, image)).toBeNull();
  });

  test("an age recorded only on an application counts too", async () => {
    const minor = await makeUser({ roles: ["photographer"] });
    await db.insert(schema.applications).values({ userId: minor, role: "freelance_model", dateOfBirth: minorBirth(), status: "draft" } as typeof schema.applications.$inferInsert);
    await makePhotographerProfile(minor);
    expect((await searchPublicDirectory(db, "photographer", { page: 1 })).total).toBe(0);
  });
});

describe("a model whose role was revoked", () => {
  test("is not listed and cannot show the profile again", async () => {
    const owner = await makeUser({ roles: ["represented_model"] });
    const model = await makeModel(owner, "1990-01-01");
    expect((await searchPublicDirectory(db, "model", { page: 1 })).total).toBe(1);

    await db.update(schema.userRoles).set({ revokedAt: new Date() }).where(and(eq(schema.userRoles.userId, owner), eq(schema.userRoles.role, "represented_model")));
    expect((await searchPublicDirectory(db, "model", { page: 1 })).total).toBe(0);
    expect(await publicSummary(db, "model", model.slug)).toBeNull();

    await db.update(schema.modelProfiles).set({ visibility: "private" }).where(eq(schema.modelProfiles.id, model.id));
    expect(await outcome(call(owner, "POST", "/models/me/visibility", { visibility: "members" }))).toBe("role_not_allowed");
    expect(await outcome(call(owner, "POST", "/models/me/visibility", { visibility: "private" }))).toBe("ok");
  });
});
