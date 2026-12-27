import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { call, db, makeAgency, makeModel, makeUser, outcome, reset } from "./setup";

const SITE = "http://localhost:3000";
process.env.SITE_URL = SITE;
beforeEach(reset);

const PASSWORD = "synthetic-password-1";
const IOS = { "x-mad-client": "ios" };

async function auth(path: string, body: unknown, headers: Record<string, string>) {
  const { POST } = await import("@/app/api/auth/[...all]/route");
  return POST(new Request(`${SITE}/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));
}

async function api(method: "GET" | "POST", path: string, headers: Record<string, string>) {
  const { dispatch } = await import("@/lib/api/dispatch");
  const { routes } = await import("@/lib/api/registry");
  const response = await dispatch(
    new Request(`${SITE}/api/v1${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(method === "POST" ? { body: "{}" } : {}) }),
    path.split("?")[0]!.split("/").filter(Boolean), routes);
  return { status: response.status, ...(await response.json()) as { data?: Record<string, unknown>; error?: { code: string } } };
}

async function account(email = "person@example.test") {
  expect((await auth("/sign-up/email", { email, password: PASSWORD, name: "Synthetic Person", acceptTerms: true }, IOS)).status).toBe(200);
  await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.email, email));
  return email;
}

const signIn = async (email: string, headers: Record<string, string>) => auth("/sign-in/email", { email, password: PASSWORD }, headers);

describe("signing in from a mobile app", () => {
  test("the app gets a token that reads and writes, and ending the session stops it at once", async () => {
    const response = await signIn(await account(), IOS);
    expect(response.status).toBe(200);
    const token = response.headers.get("set-auth-token")!;
    const bearer = { authorization: `Bearer ${token}` };

    expect((await api("GET", "/me", bearer)).data).toMatchObject({ name: "Synthetic Person", roles: [], unreadNotifications: 0 });
    expect((await api("POST", "/notifications/read-all", bearer)).status).toBe(200);

    const unsigned = ((await response.json()) as { token: string }).token;
    for (const wrong of [unsigned, `${token.slice(0, -6)}AAAAAA`, "nonsense"]) expect((await api("GET", "/me", { authorization: `Bearer ${wrong}` })).status).toBe(401);

    await db.delete(schema.sessions);
    expect((await api("GET", "/me", bearer)).status).toBe(401);
  });

  test("a browser never receives the token, whatever it claims to be", async () => {
    const email = await account();
    for (const headers of [{ origin: SITE }, { origin: SITE, "sec-fetch-site": "same-origin", ...IOS }] as Record<string, string>[]) {
      const response = await signIn(email, headers);
      expect(response.status).toBe(200);
      expect(response.headers.has("set-auth-token")).toBe(false);
      expect(response.headers.getSetCookie().join()).toContain("mad.session_token=");
    }
  });

  test("a cookie still needs our own pages, even next to a token", async () => {
    const response = await signIn(await account(), IOS);
    const cookie = response.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ");
    const bearer = { authorization: `Bearer ${response.headers.get("set-auth-token")}` };
    expect((await api("POST", "/notifications/read-all", { cookie })).error?.code).toBe("bad_origin");
    expect((await api("POST", "/notifications/read-all", { cookie, ...bearer })).error?.code).toBe("bad_origin");
    expect((await api("POST", "/notifications/read-all", { cookie, ...bearer, origin: "https://elsewhere.example.test" })).error?.code).toBe("bad_origin");
    expect((await api("POST", "/notifications/read-all", { cookie, origin: SITE })).status).toBe(200);
  });
});

describe("what a mobile app can read", () => {
  test("the member directory follows the same permissions as the website", async () => {
    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const agency = await makeAgency();
    const member = await makeUser({ roles: ["photographer"] });
    const unpaid = await makeUser({ roles: ["photographer"], paid: false });

    expect(await call(member, "GET", "/member/models", {})).toMatchObject({ total: 1, rows: [{ slug: model.slug }] });
    const profile = await call(member, "GET", `/member/models/${model.slug}`);
    expect(profile).toMatchObject({ slug: model.slug, campaigns: [] });
    expect(JSON.stringify(profile)).not.toMatch(/1999|dateOfBirth|example\.test/);
    expect(await call(member, "GET", `/member/agencies/${agency.slug}`)).toMatchObject({ slug: agency.slug, saved: false });

    for (const path of ["/member/models", "/member/agencies", "/member/photographers", "/member/brands", "/saved-agencies"]) {
      expect(await outcome(call(null, "GET", path)), path).toBe("not_signed_in");
    }
    expect(await outcome(call(unpaid, "GET", "/member/models"))).toBe("membership_inactive");
    expect(await outcome(call(member, "GET", "/member/models/nobody"))).toBe("not_found");
  });

  test("saved agencies and notifications belong to the person who asks", async () => {
    const agency = await makeAgency();
    const [one, two] = [await makeUser({ roles: ["represented_model"] }), await makeUser({ roles: ["represented_model"] })];
    await call(one, "POST", `/agencies/${agency.id}/save`);
    await db.insert(schema.notifications).values({ userId: one, type: "review_published", href: "/app/reviews" });
    expect(await call(one, "GET", "/saved-agencies")).toMatchObject({ rows: [{ id: agency.id }] });
    expect(await call(two, "GET", "/saved-agencies")).toEqual({ rows: [] });
    expect(await call(one, "GET", "/notifications")).toMatchObject({ total: 1, unread: 1, rows: [{ text: "Your review is published." }] });
    expect(await call(two, "GET", "/notifications")).toEqual({ rows: [], total: 0, unread: 0 });
  });

  test("the public directory shows summaries of adults only", async () => {
    const adult = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await makeModel(await makeUser({ roles: ["represented_model"] }), `${new Date().getFullYear() - 16}-01-01`);
    const page = await call<{ total: number; rows: object[] }>(null, "GET", "/directory", { type: "model" });
    expect(page.total).toBe(1);
    expect(page.rows[0]).toMatchObject({ slug: adult.slug });
    expect(Object.keys(page.rows[0]!)).not.toContain("bio");
    expect(await outcome(call(null, "GET", "/directory"))).toStartWith("invalid");
  });

  test("review periods show the month only", async () => {
    const reviewer = await makeUser({ roles: ["represented_model"] });
    const agency = await makeAgency();
    const [relationship] = await db.insert(schema.professionalRelationships).values({
      userId: reviewer, role: "represented_model", targetAgencyId: agency.id, kind: "representation", startedOn: "2024-03-17", endedOn: "2024-09-23", description: "Synthetic", status: "verified",
    }).returning();
    await db.insert(schema.agencyReviews).values({
      reviewerId: reviewer, reviewerRole: "represented_model", agencyId: agency.id, relationshipId: relationship!.id, title: "Synthetic", body: "Synthetic review", status: "published", publishedAt: new Date(),
    });
    const profile = await call(await makeUser({ roles: ["represented_model"] }), "GET", `/member/agencies/${agency.slug}`);
    expect(profile).toMatchObject({ reviews: [{ startedMonth: "2024-03", endedMonth: "2024-09" }] });
    expect(JSON.stringify(profile)).not.toMatch(/2024-03-17|2024-09-23/);
    expect(JSON.stringify(profile)).not.toContain(reviewer);
  });
});

describe("push notifications", () => {
  test("a phone is tied to its session and goes when the session does", async () => {
    const token = (await signIn(await account(), IOS)).headers.get("set-auth-token")!;
    const { dispatch } = await import("@/lib/api/dispatch");
    const { routes } = await import("@/lib/api/registry");
    const response = await dispatch(new Request(`${SITE}/api/v1/devices`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ platform: "ios", token: "synthetic-device-token" }),
    }), ["devices"], routes);
    expect(response.status).toBe(200);
    expect(await db.select().from(schema.pushDevices)).toHaveLength(1);
    await db.delete(schema.sessions);
    expect(await db.select().from(schema.pushDevices)).toHaveLength(0);
  });
});
