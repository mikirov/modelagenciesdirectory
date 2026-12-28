import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { signJWT } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { db, reset } from "./setup";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "a long synthetic password";
const savedCheck = process.env.PASSWORD_BREACH_CHECK;
beforeAll(() => { process.env.SITE_URL = ORIGIN; process.env.PASSWORD_BREACH_CHECK = "off"; });
afterAll(() => {
  if (savedCheck === undefined) delete process.env.PASSWORD_BREACH_CHECK;
  else process.env.PASSWORD_BREACH_CHECK = savedCheck;
});
beforeEach(reset);

async function signUp(email: string, extra: object = {}) {
  const { getAuth } = await import("@/lib/auth/server");
  const response = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
    method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ name: "Synthetic", email, password: PASSWORD, acceptTerms: true, ...extra }),
  }));
  return response.status;
}
async function confirm(email: string, userId: string) {
  const { getAuth } = await import("@/lib/auth/server");
  const token = await signJWT({ email, userId }, process.env.BETTER_AUTH_SECRET!, 3600);
  return getAuth().handler(new Request(`${ORIGIN}/api/auth/verify-email?token=${encodeURIComponent(token)}`));
}
const userBy = async (email: string) => (await db.select().from(schema.users).where(eq(schema.users.email, email)))[0];

describe("correcting a mistyped address at sign-up", () => {
  test("the first account goes away and its link opens nothing", async () => {
    await signUp("wrogn@example.test");
    const first = await userBy("wrogn@example.test");
    expect(await signUp("right@example.test", { replaces: { email: " Wrogn@example.test ", password: PASSWORD } })).toBe(200);
    expect(await userBy("wrogn@example.test")).toBeUndefined();
    expect(await userBy("right@example.test")).toBeDefined();
    expect((await confirm("wrogn@example.test", first!.id)).status).toBeGreaterThanOrEqual(400);
    expect(await db.select().from(schema.sessions)).toHaveLength(0);
  });

  test("the same address can be entered again with other details", async () => {
    await signUp("same@example.test");
    const first = await userBy("same@example.test");
    await signUp("same@example.test", { name: "Corrected Name", replaces: { email: "same@example.test", password: PASSWORD } });
    const second = await userBy("same@example.test");
    expect(second!.name).toBe("Corrected Name");
    expect(second!.id).not.toBe(first!.id);
  });

  test("nobody can remove an account without its password, and the answer does not tell", async () => {
    await signUp("other@example.test");
    expect(await signUp("a@example.test", { replaces: { email: "other@example.test", password: "a different password" } })).toBe(200);
    expect(await signUp("b@example.test", { replaces: { email: "nobody@example.test", password: PASSWORD } })).toBe(200);
    expect(await userBy("other@example.test")).toBeDefined();
  });

  test("a confirmed account stays, even with the right password", async () => {
    await signUp("confirmed@example.test");
    await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.email, "confirmed@example.test"));
    await signUp("a@example.test", { replaces: { email: "confirmed@example.test", password: PASSWORD } });
    expect(await userBy("confirmed@example.test")).toBeDefined();
  });

  test("an older sign-up and one that holds records both stay", async () => {
    await signUp("older@example.test");
    await db.update(schema.users).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(schema.users.email, "older@example.test"));
    await signUp("a@example.test", { replaces: { email: "older@example.test", password: PASSWORD } });
    expect(await userBy("older@example.test")).toBeDefined();

    await signUp("holder@example.test");
    const holder = await userBy("holder@example.test");
    await db.insert(schema.applications).values({ userId: holder!.id, role: "photographer" });
    expect(await signUp("b@example.test", { replaces: { email: "holder@example.test", password: PASSWORD } })).toBe(200);
    expect(await userBy("holder@example.test")).toBeDefined();
    expect(await db.select().from(schema.consentRecords).where(eq(schema.consentRecords.userId, holder!.id))).toHaveLength(2);
  });
});
