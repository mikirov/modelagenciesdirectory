import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { schema } from "@/lib/db";
import { DEFAULT_PRICES, lookupKey, PRODUCTS } from "@/lib/domain/constants";
import { handleWebhook, statusFrom } from "@/lib/domain/billing";
import { loadSettings } from "@/lib/domain/settings";
import { livePrice, setStripe } from "@/lib/stripe";
import { FakeStripe } from "../fake-stripe";
import { actorFor, call, db, makeUser, outcome, reset, setSetting } from "./setup";

const PORT = 12999;
const fake = new FakeStripe({ port: PORT, secret: "whsec_synthetic" });
beforeAll(() => fake.listen());
afterAll(async () => {
  setStripe(null);
  await fake.close();
});
beforeEach(async () => {
  await reset();
  fake.prices = [];
  fake.refunds = [];
  for (const product of PRODUCTS) if (DEFAULT_PRICES[product]) fake.addPrice(lookupKey(product), DEFAULT_PRICES[product]!);
  setStripe(new Stripe("sk_test_synthetic", { host: "localhost", port: PORT, protocol: "http" }));
});

const deliver = (type: string, object: Record<string, unknown>, eventId?: string) => {
  const { body, signature } = fake.sign(type, object, eventId);
  return handleWebhook(db, body, signature);
};
const statusOf = async (userId: string) => (await db.select().from(schema.memberships).where(eq(schema.memberships.userId, userId)))[0]?.status;

async function subscriber() {
  const user = await makeUser({ roles: ["represented_model"], paid: false });
  await call(user, "POST", "/billing/checkout", { product: "represented_model" });
  const [customer] = await db.select().from(schema.stripeCustomers).where(eq(schema.stripeCustomers.userId, user));
  return { user, subscription: fake.addSubscription(customer!.customerId, { userId: user, product: "represented_model" }) };
}

describe("checkout", () => {
  test("needs approval for exactly that account type", async () => {
    expect(await outcome(call(await makeUser(), "POST", "/billing/checkout", { product: "represented_model" }))).toBe("not_approved");
    expect(await outcome(call(await makeUser({ roles: ["freelance_model"], paid: false }), "POST", "/billing/checkout", { product: "represented_model" }))).toBe("not_approved");
  });
  test("is closed while a price is unconfirmed", async () => {
    await setSetting("pricing.photographer", "closed");
    expect(await outcome(call(await makeUser({ roles: ["photographer"], paid: false }), "POST", "/billing/checkout", { product: "photographer" }))).toBe("price_unconfirmed");
  });
  test("the price comes from Stripe, and only a monthly price in euros can be sold", async () => {
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    const settings = await loadSettings(db);
    const withPrice = async (overrides: Record<string, unknown>, amount = 699) => {
      fake.prices = [];
      fake.addPrice(lookupKey("represented_model"), amount, overrides);
      setStripe(new Stripe("sk_test_synthetic", { host: "localhost", port: PORT, protocol: "http" })); // Forgets the price it read.
    };
    await withPrice({});
    expect(await livePrice(settings, "represented_model")).toBe(699);
    expect(await outcome(call(user, "POST", "/billing/checkout", { product: "represented_model" }))).toBe("ok");
    for (const overrides of [{ recurring: { interval: "year", interval_count: 1 } }, { currency: "usd" }]) {
      await withPrice(overrides);
      expect(await livePrice(settings, "represented_model"), JSON.stringify(overrides)).toBeNull();
      expect(await outcome(call(user, "POST", "/billing/checkout", { product: "represented_model" })), JSON.stringify(overrides)).toBe("price_mismatch");
    }
    // An archived price, or none at all.
    await withPrice({ active: false });
    expect(await livePrice(settings, "represented_model")).toBeNull();
    expect(await outcome(call(user, "POST", "/billing/checkout", { product: "represented_model" }))).toBe("billing_unavailable");
  });
  test("free and closed memberships show no Stripe price", async () => {
    await setSetting("pricing.represented_model", "free");
    await setSetting("pricing.freelance_model", "closed");
    const settings = await loadSettings(db);
    expect(await livePrice(settings, "represented_model")).toBe(0);
    expect(await livePrice(settings, "freelance_model")).toBeNull();
    expect(await livePrice(settings, "mother_agency")).toBe(599);
    expect(await outcome(call(await makeUser({ roles: ["freelance_model"], paid: false }), "POST", "/billing/checkout", { product: "freelance_model" }))).toBe("price_unconfirmed");
  });
  test("opening checkout, or coming back from it, gives no access", async () => {
    const user = await makeUser({ roles: ["mother_agency"], paid: false });
    const { url } = await call<{ url: string }>(user, "POST", "/billing/checkout", { product: "mother_agency" });
    expect(url).toContain("/pay/");
    expect(await statusOf(user)).toBe("pending");
    expect((await actorFor(user)).activeRoles).toEqual([]);
  });
  test("a free account type needs no payment once the price is set to zero", async () => {
    const user = await makeUser({ roles: ["photographer"], paid: false });
    expect((await actorFor(user)).activeRoles).toEqual([]);
    await setSetting("pricing.photographer", "free");
    expect((await actorFor(user)).activeRoles).toEqual(["photographer"]);
  });
});

describe("webhooks", () => {
  test("forged and altered messages are refused", async () => {
    const { subscription, user } = await subscriber();
    const { body, signature } = fake.sign("customer.subscription.updated", subscription);
    expect(await outcome(handleWebhook(db, body, null))).toBe("bad_signature");
    expect(await outcome(handleWebhook(db, body.replace("active", "active "), signature))).toBe("bad_signature");
    const forged = fake.sign("customer.subscription.updated", subscription, undefined, "whsec_attacker");
    expect(await outcome(handleWebhook(db, forged.body, forged.signature))).toBe("bad_signature");
    expect(await statusOf(user)).toBe("pending");
  });

  test("a verified payment opens access, and a repeat changes nothing", async () => {
    const { user, subscription } = await subscriber();
    expect(await deliver("customer.subscription.created", subscription, "evt_1")).toBe("processed");
    expect((await actorFor(user)).activeRoles).toEqual(["represented_model"]);
    expect(await deliver("customer.subscription.created", subscription, "evt_1")).toBe("duplicate");
    const notices = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, user));
    expect(notices.filter((notice) => notice.type === "membership_active")).toHaveLength(1);
  });

  test("late events cannot bring back an old state", async () => {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    const old = structuredClone(subscription);
    Object.assign(subscription, { status: "canceled", cancellation_details: { reason: "cancellation_requested" } });
    await deliver("customer.subscription.deleted", subscription);
    expect(await statusOf(user)).toBe("cancelled");
    await deliver("customer.subscription.updated", old);
    expect(await statusOf(user)).toBe("cancelled");
    expect((await actorFor(user)).activeRoles).toEqual([]);
  });

  test("failed payment closes access, unless a grace period is set", async () => {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    subscription.status = "past_due";
    await deliver("invoice.payment_failed", { id: "in_x", object: "invoice", parent: { subscription_details: { subscription: subscription.id } } });
    expect(await statusOf(user)).toBe("past_due");
    expect((await actorFor(user)).activeRoles).toEqual([]);
    await setSetting("billing.grace_days", 5);
    expect((await actorFor(user)).activeRoles).toEqual(["represented_model"]);
    await db.update(schema.memberships).set({ pastDueSince: new Date(Date.now() - 6 * 86_400_000) });
    expect((await actorFor(user)).activeRoles).toEqual([]);
  });

  test("cancelling keeps access until the period ends", async () => {
    const { user, subscription } = await subscriber();
    subscription.cancel_at_period_end = true;
    await deliver("customer.subscription.updated", subscription);
    expect((await actorFor(user)).activeRoles).toEqual(["represented_model"]);
    const [row] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, user));
    expect(row!.cancelAtPeriodEnd).toBe(true);
  });

  test("a full refund of the current payment ends access and stops billing. An older one does not", async () => {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    const current = fake.invoices.find((invoice) => invoice.id === subscription.latest_invoice)!;
    const older = { ...current, id: "in_old", payment_intent: "pi_old" };
    fake.invoices.push(older);
    await deliver("charge.refunded", { id: "ch_1", object: "charge", refunded: true, payment_intent: "pi_old" });
    expect(await statusOf(user)).toBe("active");
    await deliver("charge.refunded", { id: "ch_2", object: "charge", refunded: true, payment_intent: current.payment_intent });
    expect(await statusOf(user)).toBe("refunded");
    expect(subscription.status).toBe("canceled");
    await deliver("customer.subscription.deleted", subscription);
    expect(await statusOf(user)).toBe("refunded");
  });

  test("subscriptions that are not ours, or belong to another customer, are ignored", async () => {
    const { user } = await subscriber();
    expect(await deliver("customer.subscription.created", fake.addSubscription("cus_other", {}))).toBe("ignored");
    expect(await deliver("customer.subscription.created", fake.addSubscription("cus_other", { userId: user, product: "represented_model" }))).toBe("ignored");
    expect(await statusOf(user)).toBe("pending");
  });

  test("an old subscription ending does not close a newer one", async () => {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    const next = fake.addSubscription(subscription.customer as string, subscription.metadata as Record<string, unknown>);
    await deliver("customer.subscription.created", next);
    subscription.status = "canceled";
    await deliver("customer.subscription.deleted", subscription);
    expect(await statusOf(user)).toBe("active");
  });

  test("cancelling leaves reviews and roles untouched", async () => {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    subscription.status = "canceled";
    await deliver("customer.subscription.deleted", subscription);
    expect((await actorFor(user)).roles).toEqual(["represented_model"]);
  });
});

describe("billing staff", () => {
  test("only billing staff can refund, with a reason", async () => {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    const [membership] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, user));
    const path = `/admin/memberships/${membership!.id}/refund`;
    expect(await outcome(call(await makeUser({ staff: ["content_moderator"] }), "POST", path, { reason: "Synthetic refund reason" }))).toBe("staff_only");
    const billing = await makeUser({ staff: ["billing_admin"] });
    expect(await outcome(call(billing, "POST", path, {}))).toBe("invalid:reason=required");
    await call(billing, "POST", path, { reason: "Synthetic refund reason" });
    expect(fake.refunds).toHaveLength(1);
    expect(await statusOf(user)).toBe("refunded");
  });
});

test("every Stripe status maps to one of ours", () => {
  const map = (status: string, reason: string | null = null) => statusFrom({ status, cancellation_details: { reason } } as never);
  expect([map("active"), map("trialing"), map("past_due"), map("unpaid"), map("paused"), map("incomplete"), map("incomplete_expired"), map("canceled", "cancellation_requested"), map("canceled", "payment_failed")])
    .toEqual(["active", "active", "past_due", "past_due", "past_due", "pending", "expired", "cancelled", "expired"]);
});

describe("free access beside Stripe", () => {
  async function freeMemberWithOldSubscription() {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    const [pass] = await db.insert(schema.freePasses).values({ code: "MAD-TEST-TEST-TEST", createdBy: user, claimedBy: user, activatedAt: new Date(), expiresAt: new Date() }).returning();
    await db.update(schema.memberships).set({ status: "active", freePassId: pass!.id }).where(eq(schema.memberships.userId, user));
    return { user, subscription };
  }
  test("a late message about an old subscription does not end it", async () => {
    const { user, subscription } = await freeMemberWithOldSubscription();
    subscription.status = "canceled";
    await deliver("customer.subscription.deleted", subscription);
    expect((await actorFor(user)).activeRoles).toEqual(["represented_model"]);
  });
  test("a running payment takes over", async () => {
    const { user, subscription } = await freeMemberWithOldSubscription();
    await deliver("customer.subscription.updated", subscription);
    const [membership] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, user));
    expect([membership!.status, membership!.freePassId]).toEqual(["active", null]);
  });
});
