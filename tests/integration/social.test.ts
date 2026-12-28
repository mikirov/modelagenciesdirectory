import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash, createHmac, createVerify, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { signJWT } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { appleClientSecret, createsStrongSession, enabledProviders, sessionAllowed } from "@/lib/auth/social";
import { db, makeUser, reset } from "./setup";

/** Stands in for Google: our own key signs the tokens and is served where Google's would be. */
const google = generateKeyPairSync("rsa", { modulusLength: 2048 });
const apple = generateKeyPairSync("ec", { namedCurve: "P-256" });
const realFetch = globalThis.fetch;

beforeAll(() => {
  Object.assign(process.env, {
    SITE_URL: "http://localhost:3000", GOOGLE_SIGN_IN_ENABLED: "true", GOOGLE_CLIENT_ID: "synthetic-client", GOOGLE_CLIENT_SECRET: "synthetic-secret",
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

/** The shared instance keeps the providers of its first use, which another test file may have caused. */
let ownAuth: ReturnType<typeof import("@/lib/auth/server").createAuth> | null = null;
const socialAuth = async () => (ownAuth ??= (await import("@/lib/auth/server")).createAuth());

async function authRequest(path: string, options: { method?: string; body?: unknown; cookie?: string } = {}) {
  const response = await (await socialAuth()).handler(new Request(`http://localhost:3000/api/auth${path}`, {
    method: options.method ?? "POST",
    headers: { origin: "http://localhost:3000", ...(options.cookie ? { cookie: options.cookie } : {}), ...(options.body !== undefined ? { "content-type": "application/json" } : {}) },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  }));
  return { rawCookies: response.headers.getSetCookie(), status: response.status, data: (await response.json().catch(() => null)) as Record<string, string> | null, cookie: response.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ") };
}
const post = (path: string, body: unknown, cookie = "") => authRequest(path, { body, cookie });
const withGoogle = (email: string, extra: object = {}, options?: Parameters<typeof token>[1]) => post("/sign-in/social", { provider: "google", idToken: { token: token(email, options) }, ...extra });
const join = { requestSignUp: true, acceptTerms: true };
const userBy = async (email: string) => (await db.select().from(schema.users).where(eq(schema.users.email, email)))[0];

describe("signing in with Google or Apple", () => {
  test("buttons exist only for providers with credentials and when enabled", () => {
    expect(enabledProviders()).toEqual(["google", "apple"]);
    const saved = process.env.APPLE_KEY_ID;
    process.env.APPLE_KEY_ID = "";
    expect(enabledProviders()).toEqual(["google"]);
    process.env.APPLE_KEY_ID = saved;

    const enabled = process.env.GOOGLE_SIGN_IN_ENABLED;
    process.env.GOOGLE_SIGN_IN_ENABLED = "";
    expect(enabledProviders()).toEqual(["apple"]);
    process.env.GOOGLE_SIGN_IN_ENABLED = "false";
    expect(enabledProviders()).toEqual(["apple"]);
    process.env.GOOGLE_SIGN_IN_ENABLED = enabled;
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
    for (const role of ["super_admin", "membership_reviewer"] as const) {
      const staff = await makeUser({ staff: [role] });
      expect((await withGoogle(`${staff}@example.test`)).data?.code).toBe("TWO_FACTOR_REQUIRED");
    }
    const staffWithPasskey = await makeUser({ staff: ["super_admin"] });
    await db.insert(schema.passkeys).values({
      id: `pk_${randomBytes(8).toString("hex")}`, name: "Step-up key", userId: staffWithPasskey,
      publicKey: "cose-key", credentialID: randomBytes(16).toString("base64url"), counter: 0,
      deviceType: "singleDevice", backedUp: false, transports: "internal", aaguid: "00000000-0000-0000-0000-000000000000",
    });
    const stepUp = await withGoogle(`${staffWithPasskey}@example.test`);
    expect(stepUp.status).toBe(200);
    const stepUpSessions = await db.select().from(schema.sessions).where(eq(schema.sessions.userId, staffWithPasskey));
    expect(stepUpSessions).toHaveLength(1);
    expect(stepUpSessions[0]!.secondFactorVerifiedAt).toBeNull();
    await db.delete(schema.sessions);
    const suspended = await makeUser();
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspended));
    expect((await withGoogle(`${suspended}@example.test`)).data?.code).toBe("SUSPENDED");
    expect(await db.select().from(schema.sessions)).toHaveLength(0);
  });

  test("session creation follows the two-factor policy for staff and members", () => {
    for (const path of ["/sign-in/email", "/two-factor/verify-totp", "/two-factor/verify-backup-code", "/two-factor/enable", "/change-password", "/passkey/verify-authentication"]) {
      expect(sessionAllowed(path, true)).toBe(true);
      expect(sessionAllowed(path, true, false)).toBe(true);
      expect(sessionAllowed(path, true, true)).toBe(true);
      expect(sessionAllowed(path, false, true)).toBe(true);
    }
    for (const path of ["/sign-in/social", "/callback/google", "/callback/:id"]) {
      expect(sessionAllowed(path, true)).toBe(true);
      expect(sessionAllowed(path, true, false)).toBe(true);
      expect(sessionAllowed(path, true, true)).toBe(false);
      expect(sessionAllowed(path, true, true, true)).toBe(true);
      expect(sessionAllowed(path, false, true)).toBe(true);
    }
    for (const path of ["/verify-email", "/sign-in/email-otp", "/unknown", undefined]) {
      expect(sessionAllowed(path, true)).toBe(false);
      expect(sessionAllowed(path, true, true)).toBe(false);
      expect(sessionAllowed(path, false)).toBe(true);
    }
  });

  test("only completing a second factor creates a strong session", () => {
    for (const path of ["/two-factor/verify-totp", "/two-factor/verify-backup-code", "/passkey/verify-authentication"]) expect(createsStrongSession(path)).toBe(true);
    for (const path of [
      "/sign-in/email", "/sign-in/social", "/callback/google", "/verify-email", "/two-factor/enable",
      "/passkey/verify-registration", "/passkey/list-user-passkeys", undefined,
    ]) expect(createsStrongSession(path)).toBe(false);
  });

  test("ordinary members with two-factor on can sign in with Google, without making the session strong", async () => {
    const email = "person@example.test", password = "a long synthetic password";
    await post("/sign-up/email", { name: "Synthetic", email, password, acceptTerms: true });
    await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.email, email));
    const google = await withGoogle(email);
    const signedIn = await post("/sign-in/email", { email, password });
    expect(signedIn.status).toBe(200);
    expect(await db.select().from(schema.sessions)).toHaveLength(2);

    const user = await userBy(email);
    const setup = await post("/two-factor/enable", { password }, google.cookie);
    const secret = new URL(setup.data!.totpURI!).searchParams.get("secret")!;
    const verified = await post("/two-factor/verify-totp", { code: totp(secret) }, google.cookie);
    expect(verified.status).toBe(200);
    const left = await db.select().from(schema.sessions);
    expect(left).toHaveLength(1);
    expect(verified.cookie).toContain(encodeURIComponent(left[0]!.token).slice(0, 20));
    expect(left[0]!.secondFactorVerifiedAt).toBeInstanceOf(Date);

    const passwordChallenge = await post("/sign-in/email", { email, password });
    expect(passwordChallenge.status).toBe(200);
    expect(passwordChallenge.data).toMatchObject({ twoFactorRedirect: true });
    expect(await db.select().from(schema.sessions)).toHaveLength(1);

    const googleAgain = await withGoogle(email);
    expect(googleAgain.status).toBe(200);
    const sessions = await db.select().from(schema.sessions).where(eq(schema.sessions.userId, user!.id));
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((session) => session.secondFactorVerifiedAt instanceof Date)).toHaveLength(1);
    expect(sessions.filter((session) => session.secondFactorVerifiedAt === null)).toHaveLength(1);
  });

  test("signing in with password and TOTP creates a strong session", async () => {
    const email = "totp-signin@example.test", password = "a long synthetic password";
    await post("/sign-up/email", { name: "Synthetic", email, password, acceptTerms: true });
    await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.email, email));
    const first = await post("/sign-in/email", { email, password });
    const setup = await post("/two-factor/enable", { password }, first.cookie);
    const secret = new URL(setup.data!.totpURI!).searchParams.get("secret")!;
    await post("/two-factor/verify-totp", { code: totp(secret) }, first.cookie);
    await db.delete(schema.sessions);

    const challenge = await post("/sign-in/email", { email, password });
    expect(challenge.status).toBe(200);
    expect(challenge.data).toMatchObject({ twoFactorRedirect: true });
    expect(await db.select().from(schema.sessions)).toHaveLength(0);
    const verified = await post("/two-factor/verify-totp", { code: totp(secret) }, challenge.cookie);
    expect(verified.status).toBe(200);
    const sessions = await db.select().from(schema.sessions);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.secondFactorVerifiedAt).toBeInstanceOf(Date);
  });

  test("staff repeat the second step after twelve hours, on the same session", async () => {
    const { sessionSecondFactorVerified, SECOND_FACTOR_LASTS_MS } = await import("@/lib/auth/session");
    const email = "totp-again@example.test", password = "a long synthetic password";
    await post("/sign-up/email", { name: "Synthetic", email, password, acceptTerms: true });
    await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.email, email));
    const first = await post("/sign-in/email", { email, password });
    const setup = await post("/two-factor/enable", { password }, first.cookie);
    const secret = new URL(setup.data!.totpURI!).searchParams.get("secret")!;
    await post("/two-factor/verify-totp", { code: totp(secret) }, first.cookie);
    await db.delete(schema.sessions);
    const challenge = await post("/sign-in/email", { email, password });
    const verified = await post("/two-factor/verify-totp", { code: totp(secret) }, challenge.cookie);
    await db.update(schema.sessions).set({ secondFactorVerifiedAt: new Date(Date.now() - SECOND_FACTOR_LASTS_MS - 1000) });
    const [old] = await db.select().from(schema.sessions);
    expect(await sessionSecondFactorVerified(db, old!.id)).toBe(false);
    expect((await post("/two-factor/verify-totp", { code: totp(secret) }, verified.cookie)).status).toBe(200);
    expect(await sessionSecondFactorVerified(db, old!.id)).toBe(true);
  });

  test("a filled-in hidden field stops an automated sign-up", async () => {
    const attempt = await post("/sign-up/email", { name: "Synthetic", email: "bot@example.test", password: "a long synthetic password", acceptTerms: true, website: "http://spam.example" });
    expect(attempt.data).toMatchObject({ code: "SIGN_UP_REFUSED" });
    expect(await userBy("bot@example.test")).toBeUndefined();
  });

  test("completing passkey sign-in creates a strong session", async () => {
    const userId = await makeUser({ staff: ["super_admin"] });
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
    const x = Buffer.from(jwk.x, "base64url");
    const y = Buffer.from(jwk.y, "base64url");
    const credentialID = randomBytes(16).toString("base64url");
    const cose = Buffer.concat([
      Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]), x,
      Buffer.from([0x22, 0x58, 0x20]), y,
    ]);
    await db.insert(schema.passkeys).values({
      id: `pk_${randomBytes(8).toString("hex")}`, name: "Integration key", userId,
      publicKey: cose.toString("base64"), credentialID, counter: 0, deviceType: "singleDevice", backedUp: false, transports: "internal",
      aaguid: "00000000-0000-0000-0000-000000000000",
    });
    await db.insert(schema.sessions).values({
      id: "weak-social", token: "weak-social-token", userId, expiresAt: new Date(Date.now() + 3_600_000),
    });

    const options = await authRequest("/passkey/generate-authenticate-options", { method: "GET" });
    expect(options.status).toBe(200);
    const challenge = options.data!.challenge as string;
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: "http://localhost:3000", crossOrigin: false }));
    const authenticatorData = Buffer.concat([
      createHash("sha256").update("localhost").digest(),
      Buffer.from([0x05]),
      Buffer.from([0, 0, 0, 1]),
    ]);
    const signature = sign("sha256", Buffer.concat([authenticatorData, createHash("sha256").update(clientData).digest()]), privateKey);
    const verified = await authRequest("/passkey/verify-authentication", {
      cookie: options.cookie,
      body: {
        response: {
          id: credentialID, rawId: credentialID, type: "public-key", authenticatorAttachment: "platform",
          clientExtensionResults: {},
          response: {
            clientDataJSON: clientData.toString("base64url"),
            authenticatorData: authenticatorData.toString("base64url"),
            signature: signature.toString("base64url"),
            userHandle: null,
          },
        },
      },
    });
    expect(verified.status).toBe(200);
    expect(verified.cookie).toContain("mad.session_token=");
    const sessions = await db.select().from(schema.sessions).where(eq(schema.sessions.userId, userId));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.secondFactorVerifiedAt).toBeInstanceOf(Date);
  });

  test("password sign-in and email confirmation do not create a strong session", async () => {
    const email = "password@example.test", password = "a long synthetic password";
    await post("/sign-up/email", { name: "Synthetic", email, password, acceptTerms: true });
    await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.email, email));
    const signedIn = await post("/sign-in/email", { email, password });
    expect(signedIn.status).toBe(200);
    const afterPassword = await db.select().from(schema.sessions);
    expect(afterPassword).toHaveLength(1);
    expect(afterPassword[0]!.secondFactorVerifiedAt).toBeNull();
    await db.delete(schema.sessions);

    const confirmingEmail = "confirm@example.test";
    await post("/sign-up/email", { name: "Synthetic", email: confirmingEmail, password, acceptTerms: true });
    const confirming = await userBy(confirmingEmail);
    const token = await signJWT({ email: confirmingEmail, userId: confirming!.id }, process.env.BETTER_AUTH_SECRET!, 3600);
    const response = await (await socialAuth()).handler(new Request(`http://localhost:3000/api/auth/verify-email?token=${encodeURIComponent(token)}`, { method: "GET" }));
    expect(response.status).toBe(200);
    const afterConfirm = await db.select().from(schema.sessions);
    expect(afterConfirm).toHaveLength(1);
    expect(afterConfirm[0]!.secondFactorVerifiedAt).toBeNull();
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
