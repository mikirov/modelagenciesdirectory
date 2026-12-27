import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { receivedAt, statementOf } from "@/lib/domain/withdrawals";
import { call, db, makeUser, outcome, reset } from "./setup";

beforeEach(reset);

const emailOf = async (userId: string) => (await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId)))[0]!.email;
const rows = () => db.select().from(schema.withdrawalRequests);

describe("online withdrawal", () => {
  test("works without signing in, links the account by its address and acknowledges at once", async () => {
    const member = await makeUser({ roles: ["represented_model"] });
    const answer = await call<{ id: string; receivedAt: string; acknowledged: boolean }>(null, "POST", "/withdrawals", {
      name: "Synthetic Person", accountEmail: (await emailOf(member)).toUpperCase(), product: "represented_model", subscribedOn: "2026-12-10",
    });
    expect(answer.acknowledged).toBe(true);
    expect(Object.keys(answer).sort()).toEqual(["acknowledged", "id", "receivedAt"]);
    const [row] = await rows();
    expect(row).toMatchObject({ id: answer.id, userId: member, product: "represented_model", subscribedOn: "2026-12-10", confirmationEmail: await emailOf(member) });
    expect(row!.acknowledgedAt).not.toBeNull();
    const [log] = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.entityId, answer.id));
    expect(log!.action).toBe("withdrawal.received");
    expect(JSON.stringify(log!.details)).not.toContain("Synthetic Person");
  });

  test("the acknowledgment repeats the statement with the date and time", async () => {
    const statement = statementOf({ name: "Synthetic Person", accountEmail: "person@example.test", product: "verified_agency", subscribedOn: null });
    expect(statement).toContain("Verified Agency membership");
    expect(statement).toContain("Synthetic Person");
    expect(statement).toContain("person@example.test");
    expect(statement).toContain("not given");
    expect(receivedAt(new Date("2026-12-16T05:07:00Z"))).toBe("2026-12-16 05:07 UTC");
  });

  test("a signed-in member is linked to their own account, and may send the confirmation elsewhere", async () => {
    const member = await makeUser({ roles: ["freelance_model"] });
    await call(member, "POST", "/withdrawals", { name: "Synthetic Person", accountEmail: "someone-else@example.test", confirmationEmail: "copy@example.test" });
    const [row] = await rows();
    expect(row).toMatchObject({ userId: member, product: null, confirmationEmail: "copy@example.test" });
  });

  test("an address without an account is still recorded", async () => {
    await call(null, "POST", "/withdrawals", { name: "Synthetic Person", accountEmail: "nobody@example.test" });
    expect((await rows())[0]!.userId).toBeNull();
  });

  test("checks the answers", async () => {
    expect(await outcome(call(null, "POST", "/withdrawals", { accountEmail: "nobody@example.test" }))).toBe("invalid:name=required");
    expect(await outcome(call(null, "POST", "/withdrawals", { name: "Synthetic Person", accountEmail: "not an address" }))).toBe("invalid:accountEmail=bad_email");
    expect(await outcome(call(null, "POST", "/withdrawals", { name: "Synthetic Person", accountEmail: "nobody@example.test", subscribedOn: "2999-01-01" }))).toBe("invalid:subscribedOn=date_in_future");
    expect(await rows()).toHaveLength(0);
  });

  test("cannot be used to send many emails", async () => {
    for (let i = 0; i < 5; i++) await call(null, "POST", "/withdrawals", { name: "Synthetic Person", accountEmail: `n${i}@example.test` });
    expect(await outcome(call(null, "POST", "/withdrawals", { name: "Synthetic Person", accountEmail: "n6@example.test" }))).toBe("rate_limited");
  });

  test("sends one address only a few emails, but still records every withdrawal", async () => {
    const send = (accountEmail: string) => call<{ acknowledged: boolean }>(null, "POST", "/withdrawals", { name: "Synthetic Person", accountEmail, confirmationEmail: "target@example.test" });
    for (let i = 0; i < 3; i++) expect((await send(`a${i}@example.test`)).acknowledged).toBe(true);
    expect((await send("a4@example.test")).acknowledged).toBe(false);
    const recorded = await rows();
    expect(recorded).toHaveLength(4);
    expect(recorded.filter((row) => row.acknowledgedAt === null)).toHaveLength(1);
  });

  test("refuses a name that carries a link", async () => {
    for (const name of ["Visit https://evil.example", "Win at evil.com now", "<b>Person</b>", "x@evil.example"]) {
      expect(await outcome(call(null, "POST", "/withdrawals", { name, accountEmail: "nobody@example.test" }))).toBe("invalid:name=no_links");
    }
    expect(await outcome(call(null, "POST", "/withdrawals", { name: "J. R. O'Neil-Smith", accountEmail: "nobody@example.test" }))).toBe("ok");
  });

  test("over the daily limit, records the withdrawal and leaves the email to staff", async () => {
    await db.insert(schema.rateLimits).values({ key: "withdrawal-mail all", count: 200, resetAt: new Date(Date.now() + 3_600_000) });
    const answer = await call<{ acknowledged: boolean }>(null, "POST", "/withdrawals", { name: "Synthetic Person", accountEmail: "nobody@example.test" });
    expect(answer.acknowledged).toBe(false);
    const [row] = await rows();
    expect(row!.acknowledgedAt).toBeNull();
  });
});

describe("handling a withdrawal", () => {
  const submit = async (userId: string | null = null) => {
    await call(userId, "POST", "/withdrawals", { name: "Synthetic Person", accountEmail: "nobody@example.test" });
    return (await rows())[0]!.id;
  };

  test("only billing staff, once, with a note", async () => {
    const id = await submit();
    expect(await outcome(call(await makeUser({ roles: ["represented_model"] }), "POST", `/admin/withdrawals/${id}/handled`, { reason: "Refunded in full." }))).toBe("staff_only");
    expect(await outcome(call(await makeUser({ staff: ["content_moderator"] }), "POST", `/admin/withdrawals/${id}/handled`, { reason: "Refunded in full." }))).toBe("staff_only");
    const billing = await makeUser({ staff: ["billing_admin"] });
    expect(await outcome(call(billing, "POST", `/admin/withdrawals/${id}/handled`, {}))).toBe("invalid:reason=required");
    expect(await outcome(call(billing, "POST", `/admin/withdrawals/${id}/handled`, { reason: "Refunded in full, membership ended." }))).toBe("ok");
    expect((await rows())[0]).toMatchObject({ handledBy: billing });
    expect(await outcome(call(billing, "POST", `/admin/withdrawals/${id}/handled`, { reason: "Refunded in full, membership ended." }))).toBe("wrong_state");
    expect(await outcome(call(billing, "POST", "/admin/withdrawals/not-a-uuid/handled", { reason: "Refunded in full." }))).toBe("not_found");
  });

  test("not by the person who withdrew", async () => {
    const billing = await makeUser({ staff: ["billing_admin"] });
    const id = await submit(billing);
    expect(await outcome(call(billing, "POST", `/admin/withdrawals/${id}/handled`, { reason: "Refunded in full." }))).toBe("conflict_of_interest");
    expect((await rows())[0]!.handledAt).toBeNull();
  });

  test("the acknowledgment can be sent again", async () => {
    const id = await submit();
    expect(await outcome(call(await makeUser({ staff: ["billing_admin"] }), "POST", `/admin/withdrawals/${id}/acknowledge`))).toBe("ok");
  });
});
