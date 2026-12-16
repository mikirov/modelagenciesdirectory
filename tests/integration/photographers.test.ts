import { beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { searchPhotographers, listedPhotographerCountries, searchPhotographersForStaff } from "@/lib/domain/photographers";
import { loadSettings } from "@/lib/domain/settings";
import { actorFor, db, makeModel, makeUser, outcome, reset } from "./setup";

beforeEach(reset);

describe("photographer profile defaults", () => {
  test("an approved photographer is visible to members by default", async () => {
    const userId = await makeUser({ roles: ["photographer"] });
    const [row] = await db.insert(schema.photographerProfiles).values({
      userId, professionalName: "Sample Photographer", country: "BG", city: "Sofia", portfolioUrl: "https://portfolio.example.test",
    }).returning();
    expect(row!.visibility).toBe("members");
  });
});

let counter = 0;

async function makePhotographer(options: { visibility?: "private" | "members"; suspended?: boolean; revoked?: boolean; country?: string } = {}) {
  counter += 1;
  const userId = await makeUser({ roles: ["photographer"] });
  const [profile] = await db.insert(schema.photographerProfiles).values({
    userId, professionalName: `Photographer ${counter}`, country: options.country ?? "BG", city: "Sofia",
    portfolioUrl: `https://portfolio-${counter}.example.test`, visibility: options.visibility ?? "members",
  }).returning();
  if (options.suspended) await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, userId));
  if (options.revoked) await db.update(schema.userRoles).set({ revokedAt: new Date() }).where(and(eq(schema.userRoles.userId, userId), eq(schema.userRoles.role, "photographer")));
  return profile!;
}

async function relate(photographerUserId: string, status: "verified" | "pending") {
  const owner = await makeUser({ roles: ["represented_model"] });
  const model = await makeModel(owner);
  await db.insert(schema.professionalRelationships).values({
    userId: photographerUserId, role: "photographer", targetModelId: model.id, kind: "photoshoot",
    startedOn: "2026-01-01", description: "Synthetic photoshoot", status,
  });
}

describe("member search", () => {
  test("members see only listed, non-suspended photographers with a live role", async () => {
    const visible = await makePhotographer();
    await makePhotographer({ visibility: "private" });
    await makePhotographer({ suspended: true });
    await makePhotographer({ revoked: true });
    const settings = await loadSettings(db);
    const { rows } = await searchPhotographers(db, await actorFor(await makeUser({ roles: ["local_agency"] })), settings, { page: 1 });
    expect(rows.map((row) => row.userId)).toEqual([visible.userId]);
  });

  test("the relationship filter and badge count only verified relationships", async () => {
    const [verified, pending, none] = [await makePhotographer(), await makePhotographer(), await makePhotographer()];
    await relate(verified.userId, "verified");
    await relate(pending.userId, "pending");
    const settings = await loadSettings(db);
    const actor = await actorFor(await makeUser({ roles: ["local_agency"] }));
    const withVerified = (await searchPhotographers(db, actor, settings, { relationship: "verified", page: 1 })).rows;
    const withoutVerified = (await searchPhotographers(db, actor, settings, { relationship: "none", page: 1 })).rows;
    expect(withVerified.map((row) => row.userId)).toEqual([verified.userId]);
    expect(new Set(withoutVerified.map((row) => row.userId))).toEqual(new Set([pending.userId, none.userId]));
    expect(withVerified[0]!.hasVerifiedRelationship).toBe(true);
    expect(withoutVerified.every((row) => !row.hasVerifiedRelationship)).toBe(true);
  });

  test("model roles are refused", async () => {
    const settings = await loadSettings(db);
    const modelActor = await actorFor(await makeUser({ roles: ["represented_model"] }));
    expect(await outcome(searchPhotographers(db, modelActor, settings, { page: 1 }))).toBe("role_not_allowed");
  });
});

describe("staff search", () => {
  test("staff see private, suspended and revoked profiles and can filter visibility", async () => {
    const listed = await makePhotographer();
    const privateOne = await makePhotographer({ visibility: "private" });
    await makePhotographer({ suspended: true });
    await makePhotographer({ revoked: true });
    const all = await searchPhotographersForStaff(db, { page: 1 });
    expect(all.total).toBe(4);
    const onlyPrivate = await searchPhotographersForStaff(db, { visibility: "private", page: 1 });
    expect(onlyPrivate.rows.map((row) => row.userId)).toEqual([privateOne.userId]);
    expect(all.rows.some((row) => row.userId === listed.userId)).toBe(true);
  });

  test("staff search matches a photographer by the owner's email", async () => {
    const photographer = await makePhotographer();
    await makePhotographer();
    const [account] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, photographer.userId));
    const found = await searchPhotographersForStaff(db, { q: account!.email, page: 1 });
    expect(found.rows.map((row) => row.userId)).toEqual([photographer.userId]);
    expect(found.total).toBe(1);
  });
});

describe("country options", () => {
  test("country options come only from listed photographers", async () => {
    await makePhotographer();
    await makePhotographer({ visibility: "private", country: "FR" });
    expect(await listedPhotographerCountries(db)).toEqual(["BG"]);
  });
});
