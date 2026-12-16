import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac, createVerify, generateKeyPairSync, sign } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { appleClientSecret, enabledProviders, sessionAllowed } from "@/lib/auth/social";
import { db, makeUser, reset } from "./setup";

/** Stands in for Google: our own key signs the tokens and is served where Google's would be. */
const google = generateKeyPairSync("rsa", { modulusLength: 2048 });
const apple = generateKeyPairSync("ec", { namedCurve: "P-256" });
const realFetch = globalThis.fetch;

beforeAll(() => {
  Object.assign(process.env, {
    SITE_URL: "http://localhost:3000", GOOGLE_CLIENT_ID: "synthetic-client", GOOGLE_CLIENT_SECRET: "synthetic-secret",
    APPLE_CLIENT_ID: "com.example.synthetic", APPLE_TEAM_ID: "TEAM", APPLE_KEY_ID: "KEY",
    APPLE_PRIVATE_KEY: apple.privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n"),
  });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("googleapis.com")) return Response.json({ keys: [{ ...google.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
    return realFetch(input, init);
  }) as typeof fetch;
});
afterAll(() => { globalThis.fetch = realFetch; });
beforeEach(reset);

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
function token(email: string, options: { sub?: string; verified?: boolean; audience?: string } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "RS256", kid: "k1" })}.${b64({
    iss: "https://accounts.google.com", aud: options.audience ?? "synthetic-client", sub: options.sub ?? `sub-${email}`, email, email_verified: options.verified ?? true,
    name: "Synthetic Person", picture: "https://example.test/face.jpg", iat: now, exp: now + 600,
  })}`;
  return `${body}.${sign("sha256", Buffer.from(body), google.privateKey).toString("base64url")}`;
}

async function post(path: string, body: unknown, cookie = "") {
  const { getAuth } = await import("@/lib/auth/server");
  const response = await getAuth().handler(new Request(`http://localhost:3000/api/auth${path}`, {
    method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body),
  }));
  return { rawCookies: response.headers.getSetCookie(), status: response.status, data: (await response.json().catch(() => null)) as Record<string, string> | null, cookie: response.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ") };
}
const withGoogle = (email: string, extra: object = {}, options?: Parameters<typeof token>[1]) => post("/sign-in/social", { provider: "google", idToken: { token: token(email, options) }, ...extra });
const join = { requestSignUp: true, acceptTerms: true };
const userBy = async (email: string) => (await db.select().from(schema.users).where(eq(schema.users.email, email)))[0];

describe("signing in with Google or Apple", () => {
  test("buttons exist only for providers with credentials", () => {
    expect(enabledProviders()).toEqual(["google", "apple"]);
    const saved = process.env.APPLE_KEY_ID;
    process.env.APPLE_KEY_ID = "";
    expect(enabledProviders()).toEqual(["google"]);
    process.env.APPLE_KEY_ID = saved;
  });

  test("the Apple secret is a token signed with the Apple key, valid for under six months", () => {
    const [head, claims, signature] = appleClientSecret().split(".") as [string, string, string];
    const body = JSON.parse(Buffer.from(claims, "base64url").toString());
    expect(body).toMatchObject({ iss: "TEAM", sub: "com.example.synthetic", aud: "https://appleid.apple.com" });
    expect(body.exp - body.iat).toBeLessThan(15_777_000);
    expect(createVerify("sha256").update(`${head}.${claims}`).verify({ key: apple.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
  });

  test("redirects to each provider with our return address", async () => {
    for (const [provider, host] of [["google", "accounts.google.com"], ["apple", "appleid.apple.com"]]) {
      const { data, rawCookies } = await post("/sign-in/social", { provider, callbackURL: "/app", disableRedirect: true });
      // As promised in the cookie policy.
      expect(rawCookies.map((cookie) => [cookie.split("=")[0], /Max-Age=(\d+)/i.exec(cookie)?.[1]])).toEqual([["mad.state", "300"]]);
      const url = new URL(data!.url!);
      expect(url.hostname).toBe(host!);
      expect(url.searchParams.get("redirect_uri")).toBe(`http://localhost:3000/api/auth/callback/${provider}`);
    }
  });

  test("signing in does not create an account, and creating one needs the terms", async () => {
    expect((await withGoogle("new@example.test")).status).toBe(401);
    expect((await withGoogle("new@example.test", { requestSignUp: true })).data?.code).toBe("TERMS_REQUIRED");
    expect(await userBy("new@example.test")).toBeUndefined();

    expect((await withGoogle("new@example.test", join)).status).toBe(200);
    const user = await userBy("new@example.test");
    expect(user).toMatchObject({ emailVerified: true, name: "Synthetic Person", image: null });
    const consents = await db.select().from(schema.consentRecords).where(eq(schema.consentRecords.userId, user!.id));
    expect(consents.map((row) => row.policySlug).sort()).toEqual(["privacy", "terms"]);
    expect((await withGoogle("new@example.test")).status).toBe(200);
  });

  test("keeps no Google tokens", async () => {
    await withGoogle("new@example.test", join);
    await withGoogle("new@example.test");
    const [account] = await db.select().from(schema.accounts);
    expect(account).toMatchObject({ providerId: "google", accessToken: null, refreshToken: null, idToken: null });
  });

  test("rejects tokens meant for another site", async () => {
    expect((await withGoogle("new@example.test", join, { audience: "another-site" })).status).toBe(401);
  });

  test("joins an existing account only when both sides have confirmed the address", async () => {
    const id = await makeUser();
    const email = `${id}@example.test`;
    expect((await withGoogle(email, {}, { verified: false })).status).toBe(401);
    // Someone registered this address without confirming it: its password must not open the real owner's account.
    await db.update(schema.users).set({ emailVerified: false }).where(eq(schema.users.id, id));
    expect((await withGoogle(email, join)).status).toBe(401);
    await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.id, id));
    expect((await withGoogle(email)).status).toBe(200);
    expect(await db.select().from(schema.users)).toHaveLength(1);
  });

  test("cannot be used to skip the second step or a suspension", async () => {
    const admin = await makeUser({ staff: ["super_admin"] });
    expect((await withGoogle(`${admin}@example.test`)).data?.code).toBe("TWO_FACTOR_REQUIRED");
    const suspended = await makeUser();
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspended));
    expect((await withGoogle(`${suspended}@example.test`)).data?.code).toBe("SUSPENDED");
    expect(await db.select().from(schema.sessions)).toHaveLength(0);
  });

  test("only the password routes may open a session once two-factor is on", () => {
    for (const path of ["/sign-in/email", "/two-factor/verify-totp", "/two-factor/verify-backup-code", "/change-password"]) expect(sessionAllowed(path, true)).toBe(true);
    for (const path of ["/callback/:id", "/sign-in/social", "/verify-email", "/sign-in/email-otp", undefined]) expect(sessionAllowed(path, true)).toBe(false);
    expect(sessionAllowed("/callback/:id", false)).toBe(true);
  });

  test("turning on two-factor signs out devices that never used it", async () => {
    const email = "person@example.test", password = "a long synthetic password";
    await post("/sign-up/email", { name: "Synthetic", email, password, acceptTerms: true });
    await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.email, email));
    await withGoogle(email);
    const { cookie } = await post("/sign-in/email", { email, password });
    expect(await db.select().from(schema.sessions)).toHaveLength(2);

    const setup = await post("/two-factor/enable", { password }, cookie);
    const secret = new URL(setup.data!.totpURI!).searchParams.get("secret")!;
    const verified = await post("/two-factor/verify-totp", { code: totp(secret) }, cookie);
    expect(verified.status).toBe(200);
    const left = await db.select().from(schema.sessions);
    expect(left).toHaveLength(1);
    expect(verified.cookie).toContain(encodeURIComponent(left[0]!.token).slice(0, 20));
    expect((await withGoogle(email)).data?.code).toBe("TWO_FACTOR_REQUIRED");
  });
});

function totp(secret: string): string {
  const bits = [...secret.replace(/=+$/, "")].map((char) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(counter).digest();
  return String((hash.readUInt32BE(hash[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
