import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, notLike } from "drizzle-orm";
import Stripe from "stripe";
import { schema } from "@/lib/db";
import { handleWebhook, subscribedPrice } from "@/lib/domain/billing";
import { DEFAULT_PRICES, lookupKey, PRODUCTS } from "@/lib/domain/constants";
import { contractMail } from "@/lib/domain/contract-confirmation";
import { codeWorksLater, lookUpCodeForPage } from "@/lib/domain/code-lookup";
import { discountCodeList, findDiscountCode } from "@/lib/domain/discount-codes";
import { registerSale } from "@/lib/domain/sales";
import { setStripe } from "@/lib/stripe";
import { FakeStripe } from "../fake-stripe";
import { actorFor, call, db, makeUser, outcome, reset, setSetting } from "./setup";

const PORT = 12996;
const DAY = 86_400_000;
const fake = new FakeStripe({ port: PORT, secret: "whsec_synthetic" });
beforeAll(() => fake.listen());
afterAll(async () => {
  setStripe(null);
  await fake.close();
});
beforeEach(async () => {
  await reset();
  fake.prices = [];
  fake.promotionCodes = [];
  fake.coupons.clear();
  fake.invoices = [];
  fake.sessions.clear();
  for (const product of PRODUCTS) if (DEFAULT_PRICES[product]) fake.addPrice(lookupKey(product), DEFAULT_PRICES[product]!);
  setStripe(new Stripe("sk_test_synthetic", { host: "localhost", port: PORT, protocol: "http" }));
});

const model = () => makeUser({ roles: ["represented_model"], paid: false });
const checkout = (user: string, code: string, startNow = false) => call<{ url: string }>(user, "POST", "/billing/checkout", { product: "represented_model", code, startNow });
const membershipOf = async (user: string) => (await db.select().from(schema.memberships).where(eq(schema.memberships.userId, user)))[0];
const subscriptionOf = (user: string) => [...fake.subscriptions.values()].find((item) => (item.metadata as { userId: string }).userId === user)!;
const deliver = (type: string, object: Record<string, unknown>) => {
  const { body, signature } = fake.sign(type, object);
  return handleWebhook(db, body, signature);
};
const single = { max_redemptions: 1 };

describe("creating codes", () => {
  const batch = { percent: 100, months: "3", kind: "single", count: 12, note: "Synthetic launch" };
  test("a batch gives every person a different code that works once", async () => {
    const staff = await makeUser({ staff: ["billing_admin"] });
    await call(staff, "POST", "/admin/discount-codes", batch);
    await call(staff, "POST", "/admin/discount-codes", { ...batch, count: 1 });
    expect(new Set(fake.promotionCodes.map((item) => item.code)).size).toBe(13);
    expect(fake.promotionCodes.every((item) => /^[2-9A-HJKMNP-Z]{6}$/.test(String(item.code)))).toBe(true);
    expect(fake.promotionCodes.every((item) => item.max_redemptions === 1)).toBe(true);
    expect([...fake.coupons.values()].map((coupon) => [coupon.percent_off, coupon.duration_in_months])).toEqual([[100, 3]]);
    const list = (await discountCodeList(db))!;
    expect(list.rows[0]).toMatchObject({ percent: 100, months: 3, state: "ready", note: "Synthetic launch", maxUses: 1, uses: 0 });
  });
  test("a shared code keeps its own name, and the name can be taken only once", async () => {
    const staff = await makeUser({ staff: ["billing_admin"] });
    const shared = { percent: 25, months: "none", kind: "shared", code: "spring25", maxUses: 40 };
    await call(staff, "POST", "/admin/discount-codes", shared);
    expect(await findDiscountCode(" Spring25 ")).toMatchObject({ code: "SPRING25", percent: 25, months: null });
    expect(await outcome(call(staff, "POST", "/admin/discount-codes", shared))).toBe("invalid:code=code_taken");
  });
  test("is only for billing staff, within limits", async () => {
    const staff = await makeUser({ staff: ["billing_admin"] });
    expect(await outcome(call(await makeUser({ staff: ["membership_reviewer"] }), "POST", "/admin/discount-codes", batch))).toBe("staff_only");
    expect(await outcome(call(staff, "POST", "/admin/discount-codes", { ...batch, percent: 95 }))).toBe("invalid:percent=bad_percent");
    expect(await outcome(call(staff, "POST", "/admin/discount-codes", { ...batch, count: 51 }))).toBe("invalid:count=bad_number");
    expect(await outcome(call(staff, "POST", "/admin/discount-codes", { ...batch, lastDay: "2020-01-01" }))).toBe("invalid:lastDay=date_in_past");
  });
  test("a code that is switched off stops working", async () => {
    const staff = await makeUser({ staff: ["billing_admin"] });
    const promotion = fake.addPromotionCode("OFF-SOON", 50, 3);
    await call(staff, "POST", `/admin/discount-codes/${String(promotion.id)}/switch-off`);
    expect(await outcome(checkout(await model(), "OFF-SOON", true))).toBe("code_unknown");
    expect((await discountCodeList(db))!.rows[0]!.state).toBe("off");
  });
});

describe("a completely free code", () => {
  test("starts the membership without a card and stops when the free time is over", async () => {
    const promotion = fake.addPromotionCode("MAD-AAAA-BBBB-CCCC", 100, 3, single);
    const user = await model();
    expect((await checkout(user, "mad aaaa bbbb cccc")).url).toContain("/app/agencies?checkout=done");
    expect(fake.sessions.size).toBe(0);
    expect((await actorFor(user)).activeRoles).toEqual(["represented_model"]);
    const membership = (await membershipOf(user))!;
    expect([membership.status, membership.cancelAtPeriodEnd]).toEqual(["active", true]);
    const subscription = subscriptionOf(user);
    const [discount] = subscription.discounts as Array<{ end: number }>;
    expect(subscription.cancel_at).toBe(discount!.end);
    expect(await subscribedPrice(db, membership.id)).toEqual({ full: 1200, now: 0, discountEndsAt: new Date(discount!.end * 1000) });
    const list = (await discountCodeList(db))!;
    expect([list.rows[0]!.state, list.rows[0]!.usedBy?.email]).toEqual(["used", (await actorFor(user)).email]);
    expect(promotion.times_redeemed).toBe(1);

    Object.assign(subscription, { status: "canceled", cancellation_details: { reason: "cancellation_requested" } });
    await deliver("customer.subscription.deleted", subscription);
    expect((await actorFor(user)).activeRoles).toEqual([]);
  });
  test("works for one person only", async () => {
    fake.addPromotionCode("MAD-AAAA-BBBB-CCCC", 100, 3, single);
    const [first, second] = [await model(), await model()];
    const results = await Promise.all([outcome(checkout(first, "MAD-AAAA-BBBB-CCCC")), outcome(checkout(second, "MAD-AAAA-BBBB-CCCC"))]);
    expect(results.sort()).toEqual(["code_unknown", "ok"]);
  });
  test("the member can undo the end, and it stays undone", async () => {
    fake.addPromotionCode("FREE", 100, 3);
    const user = await model();
    await checkout(user, "FREE");
    const subscription = subscriptionOf(user);
    subscription.cancel_at = null;
    await deliver("customer.subscription.updated", subscription);
    expect(subscription.cancel_at).toBeNull();
    expect((await membershipOf(user))!.cancelAtPeriodEnd).toBe(false);
  });
  test("without an end it runs on, and needs approval like any other membership", async () => {
    fake.addPromotionCode("ALWAYS", 100, null);
    expect(await outcome(checkout(await makeUser(), "ALWAYS"))).toBe("not_approved");
    const user = await model();
    await checkout(user, "ALWAYS");
    expect(subscriptionOf(user).cancel_at).toBeNull();
    expect((await membershipOf(user))!.cancelAtPeriodEnd).toBe(false);
  });
  test("confirms the agreement by email once, and staff can end it without a refund", async () => {
    fake.addPromotionCode("FREE", 100, 3);
    const user = await model();
    await checkout(user, "FREE");
    for (let time = 0; time < 2; time += 1) await deliver("customer.subscription.created", subscriptionOf(user));
    const confirmed = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "billing.contract_confirmed"));
    expect(confirmed).toHaveLength(1);
    const before = fake.refunds.length;
    await call(await makeUser({ staff: ["billing_admin"] }), "POST", `/admin/memberships/${(await membershipOf(user))!.id}/refund`, { reason: "Synthetic early end" });
    expect(fake.refunds).toHaveLength(before);
    expect((await actorFor(user)).activeRoles).toEqual([]);
  });
});

describe("a partial discount", () => {
  test("goes through checkout, states both prices, and is stored with the subscription", async () => {
    const promotion = fake.addPromotionCode("HALF", 50, 3);
    const user = await model();
    expect(await outcome(checkout(user, "HALF"))).toBe("invalid:startNow=must_agree");
    await checkout(user, "HALF", true);
    const session = [...fake.sessions.values()].at(-1)!;
    expect((session.discounts as Record<string, unknown>)["0"]).toEqual({ promotion_code: promotion.id });
    expect((session.custom_text as { submit: { message: string } }).submit.message).toBe("You will pay €6.00 every month for 3 months, then €12.00 every month, including VAT where it applies, until you cancel.");
  });
  test("one person can use a shared code once", async () => {
    fake.addPromotionCode("HALF", 100, 1);
    const user = await model();
    await checkout(user, "HALF");
    Object.assign(subscriptionOf(user), { status: "canceled" });
    await deliver("customer.subscription.deleted", subscriptionOf(user));
    expect(await outcome(checkout(user, "HALF"))).toBe("code_used");
    expect(await outcome(call(user, "POST", "/billing/code", { code: "HALF" }))).toBe("invalid:code=code_used");
    expect(await outcome(checkout(await model(), "HALF"))).toBe("ok");
  });
});

describe("the code field", () => {
  test("leads to the offer, for oneself or for a young member, and refuses unknown codes", async () => {
    fake.addPromotionCode("HALF", 50, 3);
    const user = await model();
    expect((await call<{ url: string }>(user, "POST", "/billing/code", { code: "half" })).url).toEndWith("/app/membership?code=HALF");
    expect(await outcome(call(user, "POST", "/billing/code", { code: "nothing" }))).toBe("invalid:code=code_unknown");
    expect(await outcome(call(user, "POST", "/billing/code", { code: "HALF", forUserId: await model() }))).toBe("not_found");
  });
});

describe("a code opened during a running membership", () => {
  test("is kept for later, unless this person used it already or it does not work", async () => {
    fake.addPromotionCode("SHARED", 100, 3);
    fake.addPromotionCode("LATER", 50, 3);
    const user = await model();
    await checkout(user, "SHARED");
    expect(await codeWorksLater(db, user, user, "later")).toBe(true);
    expect(await codeWorksLater(db, user, user, "SHARED")).toBe(false);
    expect(await codeWorksLater(db, user, user, "NOTHING")).toBe(false);
    expect(await outcome(checkout(user, "LATER"))).toBe("already_active");
    expect(fake.promotionCodes.find((item) => item.code === "LATER")!.times_redeemed).toBe(0);
  });
});

describe("the confirmation email", () => {
  const base = { product: "represented_model", concludedAt: new Date("2027-01-05T10:00:00Z"), startNow: false, forWard: false } as const;
  const until = new Date("2027-04-05T10:00:00Z");
  test("states what is really paid", () => {
    expect(contractMail({ ...base, price: { full: 1200, now: 0, discountEndsAt: until }, stops: true }).body).toContain("free until 2027-04-05. The membership then stops by itself");
    expect(contractMail({ ...base, price: { full: 1200, now: 600, discountEndsAt: until }, stops: false }).body).toContain("€6.00 every month until 2027-04-05, then €12.00 every month");
    expect(contractMail({ ...base, price: { full: 1200, now: 0, discountEndsAt: null }, stops: false }).body).toContain("free, with no end date");
  });
});

describe("sale documents", () => {
  test("a free month has none, a discounted one shows the discount, and the numbers stay in order", async () => {
    await setSetting("sales.shop_number", "RF0000001");
    fake.addPromotionCode("FREE", 100, 3);
    const user = await model();
    await checkout(user, "FREE");
    const subscription = subscriptionOf(user);
    await registerSale(db, String(fake.invoices[0]!.id));
    expect(await db.select().from(schema.sales)).toHaveLength(0);
    expect(await db.select().from(schema.saleExceptions)).toHaveLength(0);
    for (const [amount, day] of [[900, 1], [1200, 2]] as const) {
      const invoice = fake.addInvoice(subscription, { amount, subtotal: 1200, paidAt: new Date(Date.now() - DAY + day * 1000) });
      await registerSale(db, String(invoice.id));
    }
    const sold = await db.select().from(schema.sales).orderBy(schema.sales.documentNumber);
    expect(sold.map((sale) => [sale.documentNumber, sale.listAmount, sale.amount])).toEqual([[1, 1200, 900], [2, 1200, 1200]]);
  });
});

describe("guessing codes", () => {
  const enter = (user: string, code: string) => outcome(call(user, "POST", "/billing/code", { code }));
  const claim = (user: string, code: string) => outcome(call(user, "POST", "/free-passes/claim", { code }));
  const freshRequests = () => db.delete(schema.rateLimits).where(notLike(schema.rateLimits.key, "wrong-code%"));

  test("wrong codes add up across every way to enter one, and then even a right code is refused", async () => {
    fake.addPromotionCode("RIGHT2", 100, 3, single);
    const [user, other] = [await model(), await model()];
    for (let guess = 0; guess < 4; guess += 1) expect(await enter(user, `WRONG${guess}`)).toBe("invalid:code=code_unknown");
    for (let guess = 0; guess < 3; guess += 1) expect(await outcome(checkout(user, `WRONG${guess}`))).toBe("code_unknown");
    for (let guess = 0; guess < 3; guess += 1) expect(await claim(user, "MAD-0000-0000-0000")).toBe("pass_unknown");
    expect(await enter(user, "RIGHT2")).toBe("rate_limited");
    expect(await outcome(checkout(user, "RIGHT2"))).toBe("rate_limited");
    expect(await claim(user, "MAD-0000-0000-0000")).toBe("rate_limited");
    expect(await enter(other, "RIGHT2")).toBe("ok");
  });
  test("right codes never count, however often they are checked", async () => {
    fake.addPromotionCode("RIGHT3", 50, 3);
    const user = await model();
    for (let round = 0; round < 25; round += 1) {
      if (round % 8 === 0) await freshRequests();
      expect(await enter(user, "RIGHT3")).toBe("ok");
    }
  });
  test("guesses sent at the same moment cannot pass the limit together", async () => {
    const user = await model();
    const results = await Promise.all(Array.from({ length: 40 }, (_, guess) => lookUpCodeForPage(db, user, `BURST${guess}`)));
    expect(results.filter((result) => result === null)).toHaveLength(10);
    expect(results.filter((result) => result === "limited")).toHaveLength(30);
  });
});
