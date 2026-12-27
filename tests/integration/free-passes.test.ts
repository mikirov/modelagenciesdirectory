import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { activateFreePass, addMonths, endFreeAccess, findFreePass, normalizeFreePassCode } from "@/lib/domain/free-passes";
import { actorFor, call, db, makeUser, outcome, reset } from "./setup";

beforeEach(reset);

const claim = (userId: string, code: string) => call<{ url: string }>(userId, "POST", "/free-passes/claim", { code });
const membershipOf = async (userId: string) => (await db.select().from(schema.memberships).where(eq(schema.memberships.userId, userId)))[0];

async function invite(months = "12", recipient?: string) {
  const staff = await makeUser({ staff: ["billing_admin"] });
  const { id } = await call<{ id: string }>(staff, "POST", "/admin/free-passes", { months, recipient });
  const [pass] = await db.select().from(schema.freePasses).where(eq(schema.freePasses.id, id));
  return { staff, pass: pass! };
}

describe("codes", () => {
  test("accept what people type or paste", () => {
    for (const typed of ["MAD-7K3F-9QXP-2M4T", " mad 7k3f 9qxp 2m4t ", "7K3F9QXP2M4T", "https://example.test/invited/MAD-7K3F-9QXP-2M4T"]) {
      expect(normalizeFreePassCode(typed), typed).toBe("MAD-7K3F-9QXP-2M4T");
    }
    expect(normalizeFreePassCode("mad-oil0-0000-0000")).toBe("MAD-0110-0000-0000");
    for (const wrong of ["", "MAD-7K3F", "MAD-7K3F-9QXP-2M4U", "x".repeat(300)]) expect(normalizeFreePassCode(wrong), wrong).toBeNull();
  });
  test("months end on the same day, or the last day of a shorter month", () => {
    expect(addMonths(new Date("2027-01-31T10:00:00Z"), 1).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(addMonths(new Date("2026-12-27T10:00:00Z"), 12).toISOString()).toBe("2027-12-27T10:00:00.000Z");
  });
});

describe("creating", () => {
  test("only billing staff can invite and withdraw", async () => {
    const { pass } = await invite();
    const reviewer = await makeUser({ staff: ["membership_reviewer"] });
    for (const user of [reviewer, await makeUser()]) {
      expect(await outcome(call(user, "POST", "/admin/free-passes", { months: "12" }))).toBe("staff_only");
      expect(await outcome(call(user, "POST", `/admin/free-passes/${pass.id}/withdraw`))).toBe("staff_only");
    }
  });
  test("only the offered lengths are possible", async () => {
    const staff = await makeUser({ staff: ["billing_admin"] });
    expect(await outcome(call(staff, "POST", "/admin/free-passes", { months: "120" }))).toBe("invalid:months=bad_choice");
  });
});

describe("accepting", () => {
  test("before approval it waits, and the approval starts the membership", async () => {
    const { pass } = await invite("3");
    const user = await makeUser();
    expect((await claim(user, pass.code)).url).toEndWith("/app/apply");
    expect(await membershipOf(user)).toBeUndefined();
    await db.insert(schema.userRoles).values({ userId: user, role: "photographer", grantedBy: "test" });
    expect((await actorFor(user)).activeRoles).toEqual([]);
    expect(await db.transaction((tx) => activateFreePass(tx, user, "photographer"))).toBe(true);
    expect((await actorFor(user)).activeRoles).toEqual(["photographer"]);
    const membership = await membershipOf(user);
    expect(membership!.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 85 * 86_400_000);
    expect(await db.transaction((tx) => activateFreePass(tx, user, "photographer"))).toBe(false);
  });
  test("after approval it starts straight away, without an end when none is set", async () => {
    const { pass } = await invite("none");
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    expect((await claim(user, pass.code.toLowerCase())).url).toEndWith("/app/membership");
    expect((await actorFor(user)).activeRoles).toEqual(["represented_model"]);
    expect((await membershipOf(user))!.currentPeriodEnd).toBeNull();
  });
  test("a link works for one person, and opening it again changes nothing", async () => {
    const { pass } = await invite();
    const [first, second] = [await makeUser(), await makeUser()];
    const results = await Promise.all([outcome(claim(first, pass.code)), outcome(claim(second, pass.code))]);
    expect(results.sort()).toEqual(["invite_used", "ok"]);
    const owner = (await findFreePass(db, pass.code))!.claimedBy!;
    expect(await outcome(claim(owner, pass.code))).toBe("ok");
  });
  test("one person cannot collect several, and a paying member keeps theirs unused", async () => {
    const [one, two] = [await invite(), await invite()];
    const user = await makeUser();
    await claim(user, one.pass.code);
    expect(await outcome(claim(user, two.pass.code))).toBe("pass_waiting");
    expect(await outcome(claim(await makeUser({ roles: ["photographer"] }), two.pass.code))).toBe("already_active");
    expect((await findFreePass(db, two.pass.code))!.claimedBy).toBeNull();
  });
  test("expired, withdrawn and unknown codes are refused", async () => {
    const [late, withdrawn] = [await invite(), await invite()];
    await db.update(schema.freePasses).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.freePasses.id, late.pass.id));
    await call(withdrawn.staff, "POST", `/admin/free-passes/${withdrawn.pass.id}/withdraw`);
    const user = await makeUser();
    expect(await outcome(claim(user, late.pass.code))).toBe("invite_expired");
    expect(await outcome(claim(user, withdrawn.pass.code))).toBe("pass_unknown");
    expect(await outcome(claim(user, "MAD-0000-0000-0000"))).toBe("pass_unknown");
    expect(await outcome(call(null, "POST", "/free-passes/claim", { code: late.pass.code }))).toBe("not_signed_in");
  });
});

describe("ending", () => {
  async function member(months = "1") {
    const { staff, pass } = await invite(months);
    const user = await makeUser({ roles: ["photographer"], paid: false });
    await claim(user, pass.code);
    return { staff, pass, user };
  }
  test("the daily job ends access after the last day and tells the member", async () => {
    const { user } = await member();
    const endless = await member("none");
    expect(await endFreeAccess(db)).toBe(0);
    await db.update(schema.memberships).set({ currentPeriodEnd: new Date(Date.now() - 1000) }).where(eq(schema.memberships.userId, user));
    expect(await endFreeAccess(db)).toBe(1);
    expect((await actorFor(user)).activeRoles).toEqual([]);
    expect((await actorFor(endless.user)).activeRoles).toEqual(["photographer"]);
    const notices = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, user));
    expect(notices.map((notice) => notice.type)).toEqual(["membership_ended"]);
  });
  test("staff can end it, and only once", async () => {
    const { staff, pass, user } = await member();
    await call(staff, "POST", `/admin/free-passes/${pass.id}/withdraw`);
    expect((await actorFor(user)).activeRoles).toEqual([]);
    expect(await outcome(call(staff, "POST", `/admin/free-passes/${pass.id}/withdraw`))).toBe("wrong_state");
  });
});
