import { beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { db, makeUser, reset } from "./setup";

beforeEach(reset);

const AUTH_ORIGIN = "http://localhost:3000";

async function authRequest(path: string, options: { method?: string; body?: unknown; cookie?: string } = {}) {
  const { getAuth } = await import("@/lib/auth/server");
  const headers: Record<string, string> = { origin: AUTH_ORIGIN };
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const response = await getAuth().handler(new Request(`${AUTH_ORIGIN}/api/auth${path}`, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  }));
  const text = await response.text();
  return {
    status: response.status,
    data: text ? JSON.parse(text) as Record<string, unknown> & Array<Record<string, unknown>> : null,
    cookie: response.headers.getSetCookie().map((item) => item.split(";")[0]).join("; "),
  };
}

let accountCounter = 0;
async function newAccount(options: { staff?: "super_admin" } = {}) {
  accountCounter += 1;
  const email = `passkey-user-${accountCounter}@example.test`;
  const password = "a long synthetic password";
  const signup = await authRequest("/sign-up/email", { body: { name: "Synthetic", email, password, acceptTerms: true } });
  expect(signup.status).toBe(200);
  await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.email, email));
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (options.staff) await db.insert(schema.staffRoles).values({ userId: user!.id, role: options.staff, grantedBy: "test" });
  const signedIn = await authRequest("/sign-in/email", { body: { email, password } });
  expect(signedIn.status).toBe(200);
  expect(signedIn.cookie).toContain("mad.session_token=");
  return { email, password, userId: user!.id, cookie: signedIn.cookie };
}

let passkeyCounter = 0;
async function addPasskey(userId: string, name: string | null) {
  passkeyCounter += 1;
  const id = `pk_${passkeyCounter}_${randomUUID().slice(0, 8)}`;
  await db.insert(schema.passkeys).values({
    id, name, publicKey: "public-key", userId, credentialID: `credential-${id}`,
    counter: 0, deviceType: "singleDevice", backedUp: false, transports: "internal", aaguid: "00000000-0000-0000-0000-000000000000",
  });
  return id;
}

const passkeysOf = (userId: string) => db.select().from(schema.passkeys).where(eq(schema.passkeys.userId, userId));

async function removePasskey(cookie: string | null, id: string) {
  const { DELETE } = await import("@/app/api/account/passkeys/[id]/route");
  const request = new Request(`${AUTH_ORIGIN}/api/account/passkeys/${id}`, {
    method: "DELETE",
    headers: cookie ? { cookie } : undefined,
  });
  return DELETE(request, { params: Promise.resolve({ id }) });
}

describe("passkeys", () => {
  test("a passkey is stored and removed with its user", async () => {
    const userId = await makeUser();
    await db.insert(schema.passkeys).values({
      id: "passkey-1", name: "Laptop", publicKey: "public-key", userId, credentialID: "credential-1",
      counter: 0, deviceType: "singleDevice", backedUp: false, transports: "internal", aaguid: "00000000-0000-0000-0000-000000000000",
    });

    const [saved] = await db.select().from(schema.passkeys).where(eq(schema.passkeys.id, "passkey-1"));
    expect(saved).toMatchObject({
      id: "passkey-1", name: "Laptop", publicKey: "public-key", userId, credentialID: "credential-1",
      counter: 0, deviceType: "singleDevice", backedUp: false, transports: "internal", aaguid: "00000000-0000-0000-0000-000000000000",
    });
    expect(saved?.createdAt).toBeInstanceOf(Date);

    await db.delete(schema.users).where(eq(schema.users.id, userId));
    const left = await db.select().from(schema.passkeys).where(eq(schema.passkeys.id, "passkey-1"));
    expect(left).toHaveLength(0);
  });

  test("the passkey plugin is enabled on the auth handler", async () => {
    const { getAuth } = await import("@/lib/auth/server");
    const response = await getAuth().handler(new Request("http://localhost:3000/api/auth/passkey/list-user-passkeys"));
    expect(response.status).toBe(401);
  });

  test("list endpoint returns only the signed-in person's passkeys", async () => {
    const alice = await newAccount();
    const bob = await newAccount();
    const aliceKey = await addPasskey(alice.userId, "Alice laptop");
    const bobKey = await addPasskey(bob.userId, "Bob phone");

    const listed = await authRequest("/passkey/list-user-passkeys", { cookie: alice.cookie });
    expect(listed.status).toBe(200);
    const rows = listed.data as unknown as Array<{ id: string; name: string | null }>;
    expect(rows.map((row) => row.id)).toEqual([aliceKey]);
    expect(rows[0]).toMatchObject({ name: "Alice laptop" });
    expect(rows.some((row) => row.id === bobKey)).toBe(false);
  });

  test("registration options still require a signed-in session", async () => {
    const response = await authRequest("/passkey/generate-register-options");
    expect(response.status).toBe(401);
  });

  test("registration verification requires a signed-in session", async () => {
    const response = await authRequest("/passkey/verify-registration", { body: { response: {} } });
    expect(response.status).toBe(401);
  });

  test("passkey management works from an older authenticated session", async () => {
    const account = await newAccount();
    await db.update(schema.sessions).set({ createdAt: new Date(Date.now() - 60 * 60 * 1000) }).where(eq(schema.sessions.userId, account.userId));

    const options = await authRequest("/passkey/generate-register-options", { cookie: account.cookie });
    expect(options.status).toBe(200);

    const passkeyId = await addPasskey(account.userId, "Old session key");
    const listed = await authRequest("/passkey/list-user-passkeys", { cookie: account.cookie });
    expect(listed.status).toBe(200);
    expect((listed.data as unknown as Array<{ id: string }>).map((row) => row.id)).toEqual([passkeyId]);

    const removed = await removePasskey(account.cookie, passkeyId);
    expect(removed.status).toBe(200);
    expect(await passkeysOf(account.userId)).toHaveLength(0);
  });

  test("staff without TOTP cannot delete their last passkey", async () => {
    const account = await newAccount({ staff: "super_admin" });
    const first = await addPasskey(account.userId, "Only key");

    const blocked = await removePasskey(account.cookie, first);
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toMatchObject({ code: "LAST_PASSKEY_REQUIRES_TOTP" });
    expect(await passkeysOf(account.userId)).toHaveLength(1);

    const direct = await authRequest("/passkey/delete-passkey", { body: { id: first }, cookie: account.cookie });
    expect(direct.status).toBe(400);
    expect(direct.data?.code).toBe("LAST_PASSKEY_REQUIRES_TOTP");
    expect(await passkeysOf(account.userId)).toHaveLength(1);

    const second = await addPasskey(account.userId, "Second key");
    const allowed = await removePasskey(account.cookie, first);
    expect(allowed.status).toBe(200);
    expect((await passkeysOf(account.userId)).map((row) => row.id)).toEqual([second]);

    await db.update(schema.users).set({ twoFactorEnabled: true }).where(eq(schema.users.id, account.userId));
    const withTotp = await removePasskey(account.cookie, second);
    expect(withTotp.status).toBe(200);
    expect(await passkeysOf(account.userId)).toHaveLength(0);
  });

  test("a member can remove their last passkey but not someone else's", async () => {
    const owner = await newAccount();
    const other = await newAccount();
    const own = await addPasskey(owner.userId, "Member key");
    await addPasskey(other.userId, "Other key");

    const anonymous = await removePasskey(null, own);
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({ code: "UNAUTHORIZED" });

    const foreign = await removePasskey(owner.cookie, (await passkeysOf(other.userId))[0]!.id);
    expect(foreign.status).toBe(404);
    expect(await foreign.json()).toMatchObject({ code: "PASSKEY_NOT_FOUND" });
    expect(await passkeysOf(other.userId)).toHaveLength(1);

    const removed = await removePasskey(owner.cookie, own);
    expect(removed.status).toBe(200);
    expect(await passkeysOf(owner.userId)).toHaveLength(0);
  });

  test("an account without a password can manage its passkeys", async () => {
    const account = await newAccount();
    await db.delete(schema.accounts).where(eq(schema.accounts.userId, account.userId));
    const passkeyId = await addPasskey(account.userId, "Social key");

    const listed = await authRequest("/passkey/list-user-passkeys", { cookie: account.cookie });
    expect(listed.status).toBe(200);
    expect((listed.data as unknown as Array<{ id: string }>).map((row) => row.id)).toEqual([passkeyId]);

    const removed = await removePasskey(account.cookie, passkeyId);
    expect(removed.status).toBe(200);
    expect(await passkeysOf(account.userId)).toHaveLength(0);
  });
});
