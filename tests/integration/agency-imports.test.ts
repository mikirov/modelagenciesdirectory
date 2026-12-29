import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { agencyBySlug, searchAgenciesForStaff } from "@/lib/domain/agencies";
import { ESTABLISHED, INTERNATIONAL, OUTSIDE_FASHION } from "@/lib/domain/agency-importance";
import { agencySources, awaitingApprovalCount } from "@/lib/domain/agency-imports";
import { searchPublicDirectory } from "@/lib/domain/public-directory";
import { loadSettings } from "@/lib/domain/settings";
import listings from "../../scripts/agency-listings.json";
import { call, db, makeUser, outcome, reset } from "./setup";

let reviewer: string, usersAdmin: string, member: string;
beforeEach(async () => {
  await reset();
  reviewer = await makeUser({ staff: ["verification_reviewer"] });
  usersAdmin = await makeUser({ staff: ["membership_reviewer"] });
  member = await makeUser({ roles: ["represented_model"] });
});

const source = { sourceName: "Synthetic Register", sourceUrl: "https://register.example.test/members", checkedOn: "2026-12-29" };
async function imported(name: string, details: Record<string, unknown> = source) {
  const [agency] = await db.insert(schema.agencyProfiles).values({ slug: name.toLowerCase().replaceAll(" ", "-"), name, kind: "mother", country: "IT", city: "Milan" }).returning();
  await db.insert(schema.auditLogs).values({ actorId: null, action: "agency.import", entityType: "agency", entityId: agency!.id, details });
  return agency!;
}
const listed = async (id: string) => (await db.select({ listed: schema.agencyProfiles.listed }).from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, id)))[0]!.listed;
const approve = (userId: string, ids: string[]) => call(userId, "POST", "/admin/agencies/approve", { ids });
const waiting = async () => (await searchAgenciesForStaff(db, { approval: "waiting" })).rows.map((row) => row.name);

describe("imported agencies", () => {
  test("stay out of the directory until staff approve them, without any verified badge", async () => {
    const agency = await imported("Synthetic Import");
    const settings = await loadSettings(db);
    expect(await agencyBySlug(db, agency.slug, settings)).toBeNull();
    expect((await searchPublicDirectory(db, "agency", { page: 1 })).rows).toHaveLength(0);
    expect(await waiting()).toEqual(["Synthetic Import"]);

    await approve(reviewer, [agency.id]);
    expect(await agencyBySlug(db, agency.slug, settings)).toMatchObject({ name: "Synthetic Import" });
    expect((await searchPublicDirectory(db, "agency", { page: 1 })).rows.map((row) => row.id)).toEqual([agency.id]);
    expect(await waiting()).toEqual([]);
    const [row] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agency.id));
    expect(row).toMatchObject({ claimedAt: null, businessVerifiedAt: null, bookingModelVerifiedAt: null });
    expect(await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "agency.approve"))).toMatchObject([{ actorId: reviewer, asStaff: true, entityId: agency.id }]);
  });

  test("are listed for approval with the best-known fashion agencies first, unless another order is chosen", async () => {
    const place = (id: string, country: string, city: string) => db.update(schema.agencyProfiles).set({ country, city }).where(eq(schema.agencyProfiles.id, id));
    await place((await imported("Kids London")).id, "GB", "London");
    await place((await imported("A Small Agency")).id, "BG", "Sofia");
    await place((await imported("Smaller Agency")).id, "FR", "Paris");
    await place((await imported("Metro Models")).id, "CH", "Zurich");
    await place((await imported("Elite Barcelona")).id, "ES", "Barcelona");
    await place((await imported("Women Management Paris")).id, "FR", "Paris");
    expect(await waiting()).toEqual(["Women Management Paris", "Elite Barcelona", "Metro Models", "Smaller Agency", "A Small Agency", "Kids London"]);
    expect((await searchAgenciesForStaff(db, { approval: "waiting", sort: "name" })).rows[0]!.name).toBe("A Small Agency");
  });

  test("every ranked name is an imported agency, ranked once", () => {
    const known = new Set(listings.map((row) => `${row.country}:${row.name}`));
    const ranked = [INTERNATIONAL, ESTABLISHED, OUTSIDE_FASHION].flatMap((group) => Object.entries(group).flatMap(([country, names]) => names.map((name) => `${country}:${name}`)));
    expect(ranked.filter((key) => !known.has(key))).toEqual([]);
    expect(new Set(ranked).size).toBe(ranked.length);
  });

  test("several can be approved together, and none are when one is not waiting", async () => {
    const [first, second, archived] = [await imported("First Import"), await imported("Second Import"), await imported("Archived Import")];
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, archived.id));
    expect(await awaitingApprovalCount(db)).toBe(2);
    expect(await outcome(approve(reviewer, [first.id, archived.id]))).toBe("wrong_state");
    expect(await listed(first.id)).toBe(false);
    await approve(reviewer, [first.id, second.id, first.id]);
    expect([await listed(first.id), await listed(second.id), await listed(archived.id)]).toEqual([true, true, false]);
    expect(await outcome(approve(reviewer, [first.id]))).toBe("wrong_state");
  });

  test("an agency hidden on purpose is not offered for approval", async () => {
    const [hidden] = await db.insert(schema.agencyProfiles).values({ slug: "hidden", name: "Hidden", kind: "mother", country: "IT", city: "Milan" }).returning();
    const agency = await imported("Hidden Again");
    await approve(reviewer, [agency.id]);
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, agency.id));
    expect(await waiting()).toEqual([]);
    expect(await outcome(approve(reviewer, [hidden!.id]))).toBe("wrong_state");
    expect(await listed(hidden!.id)).toBe(false);
  });

  test("only staff who handle agencies can approve", async () => {
    const agency = await imported("Guarded Import");
    for (const userId of [member, usersAdmin]) expect(await outcome(approve(userId, [agency.id]))).not.toBe("ok");
    expect(await listed(agency.id)).toBe(false);
  });

  test("staff see where each agency came from, and an unsafe address is left out", async () => {
    const good = await imported("Good Source");
    const unsafe = await imported("Unsafe Source", { ...source, sourceUrl: "javascript:alert(1)" });
    const sources = await agencySources(db, [good.id, unsafe.id]);
    expect(sources.get(good.id)).toEqual({ name: "Synthetic Register", url: source.sourceUrl, checkedOn: "2026-12-29" });
    expect(sources.get(unsafe.id)).toMatchObject({ name: "Synthetic Register", url: null });
  });
});
