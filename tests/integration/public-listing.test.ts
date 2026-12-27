import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { openImage } from "@/lib/domain/files";
import { publicSummary, searchPublicDirectory } from "@/lib/domain/public-directory";
import { loadSettings } from "@/lib/domain/settings";
import { actorFor, call, db, makeModel, makeUser, outcome, reset, uploadImage } from "./setup";

beforeEach(reset);

const hide = (userId: string, profile: "model" | "photographer" | "brand") =>
  call(userId, "POST", "/profiles/me/public-listing", { profile, listed: false });
const show = (userId: string, profile: "model" | "photographer" | "brand") =>
  call(userId, "POST", "/profiles/me/public-listing", { profile, listed: true });

async function member() {
  return actorFor(await makeUser({ roles: ["mother_agency"], paid: true }));
}

describe("public directory opt-out", () => {
  test("a model can leave the public directory and stays visible to members", async () => {
    const owner = await makeUser({ roles: ["represented_model"] });
    const model = await makeModel(owner, "1990-01-01");
    const image = await uploadImage(owner, "profile_image");
    await db.update(schema.modelProfiles).set({ profileImageFileId: image }).where(eq(schema.modelProfiles.id, model.id));
    const settings = await loadSettings(db);

    expect((await searchPublicDirectory(db, "model", { page: 1 })).total).toBe(1);
    expect((await openImage(db, null, settings, image))?.isPublic).toBe(true);

    await hide(owner, "model");
    const [row] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, model.id));
    expect(row!.publicListing).toBe(false);
    expect(row!.visibility).toBe("members");
    expect((await searchPublicDirectory(db, "model", { page: 1 })).total).toBe(0);
    expect(await publicSummary(db, "model", model.slug)).toBeNull();
    expect(await openImage(db, null, settings, image)).toBeNull();
    const forMember = await openImage(db, await member(), settings, image);
    expect(forMember?.isPublic).toBe(false);

    await show(owner, "model");
    expect((await searchPublicDirectory(db, "model", { page: 1 })).total).toBe(1);
    const [log] = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "model.public_listing"));
    expect(log).toBeDefined();
  });

  test("photographers and brands can leave the public directory", async () => {
    const settings = await loadSettings(db);
    const photographer = await makeUser({ roles: ["photographer"] });
    const photographerImage = await uploadImage(photographer, "profile_image");
    await db.insert(schema.photographerProfiles).values({
      userId: photographer, professionalName: "Listed Photographer", country: "BG", portfolioUrl: "https://portfolio.example.test", profileImageFileId: photographerImage,
    });
    const brand = await makeUser({ roles: ["brand_client"] });
    const brandImage = await uploadImage(brand, "profile_image");
    await db.insert(schema.brandClientProfiles).values({
      userId: brand, companyName: "Listed Brand", country: "DE", representativeName: "Representative", position: "Director", profileImageFileId: brandImage,
    });

    await hide(photographer, "photographer");
    await hide(brand, "brand");
    expect((await searchPublicDirectory(db, "photographer", { page: 1 })).total).toBe(0);
    expect((await searchPublicDirectory(db, "brand", { page: 1 })).total).toBe(0);
    expect(await publicSummary(db, "photographer", photographer)).toBeNull();
    expect(await publicSummary(db, "brand", brand)).toBeNull();
    expect(await openImage(db, null, settings, photographerImage)).toBeNull();
    expect(await openImage(db, null, settings, brandImage)).toBeNull();
    const viewer = await member();
    expect((await openImage(db, viewer, settings, photographerImage))?.isPublic).toBe(false);
    expect((await openImage(db, viewer, settings, brandImage))?.isPublic).toBe(false);

    await show(photographer, "photographer");
    expect((await searchPublicDirectory(db, "photographer", { page: 1 })).total).toBe(1);
  });

  test("a member without that profile gets not_found", async () => {
    const user = await makeUser({ roles: ["photographer"] });
    expect(await outcome(hide(user, "model"))).toBe("not_found");
    expect(await outcome(hide(user, "photographer"))).toBe("not_found");
    expect(await outcome(hide(user, "brand"))).toBe("not_found");
  });
});
