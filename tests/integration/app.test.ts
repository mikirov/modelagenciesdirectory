import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";
import postgres from "postgres";
import { backupKey, seal, unseal } from "@/lib/backup/archive";
import { readDatabase, writeDatabase } from "@/lib/backup/database";
import { schema } from "@/lib/db";
import type { StoreSubscription } from "@/lib/stores/types";
import { call, db, makeAgency, makeModel, makeUser, outcome, reset } from "./setup";

beforeEach(reset);

const ENV = { APPLE_IAP_ISSUER_ID: "synthetic", APPLE_IAP_KEY_ID: "synthetic", APPLE_IAP_PRIVATE_KEY: "synthetic", APPLE_IAP_BUNDLE_ID: "net.example.mad" };
const saved = Object.fromEntries(Object.keys(ENV).map((name) => [name, process.env[name]]));
Object.assign(process.env, ENV);
afterAll(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

type Search = { models: { rows: Array<{ id: string }>; total: number } | null; agencies: { total: number } | null };

describe("blocking", () => {
  async function pair() {
    const viewer = await makeUser({ roles: ["represented_model"] });
    const other = await makeUser({ roles: ["represented_model"] });
    return { viewer, other, mine: await makeModel(viewer), theirs: await makeModel(other) };
  }
  const found = async (userId: string) => (await call<Search>(userId, "GET", "/search", { q: "Sample Model" })).models!.rows.map((row) => row.id);

  test("works both ways, and unblocking restores it", async () => {
    const { viewer, other, mine, theirs } = await pair();
    expect(await found(viewer)).toContain(theirs.id);
    const { id } = await call<{ id: string }>(viewer, "POST", "/blocks", { type: "model", id: theirs.id, report: true });
    expect(await found(viewer)).not.toContain(theirs.id);
    expect(await found(other)).not.toContain(mine.id);
    expect(await outcome(call(other, "GET", `/member/models/${mine.slug}`))).toBe("not_found");
    expect(await db.select().from(schema.abuseReports)).toHaveLength(1);
    expect((await call<{ rows: unknown[] }>(viewer, "GET", "/blocks")).rows).toMatchObject([{ id, type: "model", name: theirs.professionalName }]);
    expect((await call<{ rows: unknown[] }>(other, "GET", "/blocks")).rows).toEqual([]);
    expect(await outcome(call(other, "DELETE", `/blocks/${id}`))).toBe("not_found");
    await call(viewer, "DELETE", `/blocks/${id}`);
    expect(await found(viewer)).toContain(theirs.id);
  });

  test("hides an agency, and nobody can block themselves", async () => {
    const viewer = await makeUser({ roles: ["represented_model"] });
    const agency = await makeAgency();
    await call(viewer, "POST", "/blocks", { type: "agency", id: agency.id });
    expect((await call<Search>(viewer, "GET", "/search", { q: "Sample Agency" })).agencies!.total).toBe(0);
    const own = await makeModel(viewer);
    expect(await outcome(call(viewer, "POST", "/blocks", { type: "model", id: own.id }))).toBe("cannot_block_self");
  });
});

describe("reading your own records", () => {
  test("answers for a new member with empty lists", async () => {
    const member = await makeUser({ roles: ["represented_model"] });
    for (const path of ["/me/applications", "/me/relationships", "/guardian/wards"]) expect(await call<{ rows: unknown[] }>(member, "GET", path)).toEqual({ rows: [] });
    expect(await call(member, "GET", "/me/reviews")).toEqual({ written: [], about: [] });
    expect((await call<{ rows: unknown[] }>(member, "GET", "/me/memberships")).rows).toMatchObject([{ status: "active", store: null }]);
  });
});

describe("in-app purchases", () => {
  const subscription = (accountToken: string, changes: Partial<StoreSubscription> = {}): StoreSubscription => ({
    externalId: "100000000001", productId: "mad.represented_model.monthly", accountToken, status: "active",
    expiresAt: new Date(Date.now() + 30 * 86_400_000), willRenew: true, ...changes,
  });
  const membershipOf = async (userId: string) => (await db.select().from(schema.memberships).where(eq(schema.memberships.userId, userId)))[0];

  test("activates for the member the purchase was prepared for, and ends when the store says so", async () => {
    const { syncStorePurchase } = await import("@/lib/domain/store-billing");
    const member = await makeUser({ roles: ["represented_model"], paid: false });
    const { accountToken, productId } = await call<{ accountToken: string; productId: string }>(member, "POST", "/billing/store/prepare", { store: "app_store", product: "represented_model" });
    expect(productId).toBe("mad.represented_model.monthly");
    await syncStorePurchase(db, "app_store", "1", async () => subscription(accountToken));
    expect(await membershipOf(member)).toMatchObject({ status: "active", store: "app_store" });
    await syncStorePurchase(db, "app_store", "1", async () => subscription(accountToken, { status: "expired", willRenew: false }));
    expect(await membershipOf(member)).toMatchObject({ status: "expired" });
  });

  test("ignores an unknown account, and never ends a membership paid elsewhere", async () => {
    const { syncStorePurchase } = await import("@/lib/domain/store-billing");
    expect(await syncStorePurchase(db, "app_store", "1", async () => subscription(crypto.randomUUID()))).toBeNull();
    const member = await makeUser({ roles: ["represented_model"] });
    await db.insert(schema.storeAccounts).values({ userId: member });
    const [account] = await db.select().from(schema.storeAccounts);
    await syncStorePurchase(db, "app_store", "1", async () => subscription(account!.token, { status: "expired" }));
    expect(await membershipOf(member)).toMatchObject({ status: "active", store: null });
  });

  test("refuses to start a second payment, a product that was not approved, and a store that is not set up", async () => {
    const paying = await makeUser({ roles: ["represented_model"] });
    const prepare = (userId: string, body: object) => outcome(call(userId, "POST", "/billing/store/prepare", { store: "app_store", product: "represented_model", ...body }));
    expect(await prepare(paying, {})).toBe("already_active");
    expect(await prepare(paying, { product: "photographer" })).toBe("not_approved");
    expect(await prepare(paying, { store: "play_store" })).toBe("billing_unavailable");
  });
});

describe("backup", () => {
  test("everything comes back after a restore, and only with the right key", async () => {
    const member = await makeUser({ roles: ["represented_model"], name: "Tab\tNew\nLine \\ Ünicode" });
    await makeModel(member);
    await db.insert(schema.auditLogs).values({ action: "test.one", entityType: "test", entityId: "1" });
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
    try {
      const key = backupKey(Buffer.alloc(32, 3).toString("base64"));
      const sealed = seal(await readDatabase(sql), key);
      expect(() => unseal(sealed, backupKey(Buffer.alloc(32, 4).toString("base64")))).toThrow();
      await reset();
      await writeDatabase(sql, unseal(sealed, key));
      expect((await db.select().from(schema.users))[0]!.name).toBe("Tab\tNew\nLine \\ Ünicode");
      expect(await db.select().from(schema.modelProfiles)).toHaveLength(1);
      await db.insert(schema.auditLogs).values({ action: "test.two", entityType: "test", entityId: "2" });
      expect(await db.select().from(schema.auditLogs)).toHaveLength(2);
    } finally {
      await sql.end({ timeout: 5 });
    }
  });
});

describe("what a fault reveals, and what the daily job removes", () => {
  test("a failing request is logged by its route pattern, never its address", async () => {
    const { compile, dispatch } = await import("@/lib/api/dispatch");
    const { op } = await import("@/lib/api/define");
    const { emptyDto } = await import("@/lib/api/dto");
    const routes = compile([op({ method: "GET", path: "/invitations/:code", tag: "Test", summary: "Test", auth: "public", output: emptyDto, handler: async () => { throw new Error("secret text"); } })]);
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await dispatch(new Request("http://localhost/api/v1/invitations/jane-doe"), ["invitations", "jane-doe"], routes);
      expect(response.status).toBe(500);
      const text = JSON.stringify(logged.mock.calls);
      expect(text).toContain("/invitations/:code");
      expect(text).not.toContain("jane-doe");
    } finally {
      logged.mockRestore();
    }
  });

  test("an expired session is deleted, and its phone with it", async () => {
    const { runDaily } = await import("@/lib/domain/daily");
    const member = await makeUser();
    for (const [name, expiresAt] of [["old", new Date(Date.now() - 1000)], ["live", new Date(Date.now() + 86_400_000)]] as const) {
      await db.insert(schema.sessions).values({ id: name, token: name, userId: member, expiresAt });
      await db.insert(schema.pushDevices).values({ userId: member, sessionId: name, platform: "ios", token: `synthetic-device-${name}` });
    }
    expect((await runDaily(db)).sessionsDeleted).toBe(1);
    expect((await db.select().from(schema.pushDevices)).map((row) => row.sessionId)).toEqual(["live"]);
  });
});
