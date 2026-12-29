import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { schema } from "@/lib/db";
import { DEFAULT_PRICES, lookupKey, PRODUCTS } from "@/lib/domain/constants";
import { handleWebhook, statusFrom } from "@/lib/domain/billing";
import { contractMail } from "@/lib/domain/contract-confirmation";
import { loadSettings } from "@/lib/domain/settings";
import { syncStorePurchase } from "@/lib/domain/store-billing";
import { entity, entityAddress } from "@/lib/entity";
import { livePrice, setStripe } from "@/lib/stripe";
import { storeProductId } from "@/lib/stores/types";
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
  fake.sessions.clear();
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
  await call(user, "POST", "/billing/checkout", { product: "represented_model", startNow: true });
  const [customer] = await db.select().from(schema.stripeCustomers).where(eq(schema.stripeCustomers.userId, user));
  return { user, subscription: fake.addSubscription(customer!.customerId, { userId: user, product: "represented_model" }) };
}

describe("checkout", () => {
  test("needs approval for exactly that account type", async () => {
    expect(await outcome(call(await makeUser(), "POST", "/billing/checkout", { product: "represented_model", startNow: true }))).toBe("not_approved");
    expect(await outcome(call(await makeUser({ roles: ["freelance_model"], paid: false }), "POST", "/billing/checkout", { product: "represented_model", startNow: true }))).toBe("not_approved");
  });
  test("is closed while a price is unconfirmed", async () => {
    await setSetting("pricing.photographer", "closed");
    expect(await outcome(call(await makeUser({ roles: ["photographer"], paid: false }), "POST", "/billing/checkout", { product: "photographer", startNow: true }))).toBe("price_unconfirmed");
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
    expect(await outcome(call(user, "POST", "/billing/checkout", { product: "represented_model", startNow: true }))).toBe("ok");
    for (const overrides of [{ recurring: { interval: "year", interval_count: 1 } }, { currency: "usd" }]) {
      await withPrice(overrides);
      expect(await livePrice(settings, "represented_model"), JSON.stringify(overrides)).toBeNull();
      expect(await outcome(call(user, "POST", "/billing/checkout", { product: "represented_model", startNow: true })), JSON.stringify(overrides)).toBe("price_mismatch");
    }
    // An archived price, or none at all.
    await withPrice({ active: false });
    expect(await livePrice(settings, "represented_model")).toBeNull();
    expect(await outcome(call(user, "POST", "/billing/checkout", { product: "represented_model", startNow: true }))).toBe("billing_unavailable");
  });
  test("with tax at checkout on, only a price that includes VAT is shown and sold", async () => {
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    await setSetting("billing.automatic_tax", true);
    const settings = await loadSettings(db);
    const withPrice = async (overrides: Record<string, unknown>) => {
      fake.prices = [];
      fake.addPrice(lookupKey("represented_model"), 699, overrides);
      setStripe(new Stripe("sk_test_synthetic", { host: "localhost", port: PORT, protocol: "http" }));
    };
    for (const overrides of [{ tax_behavior: "exclusive" }, { tax_behavior: "unspecified" }]) {
      await withPrice(overrides);
      expect(await livePrice(settings, "represented_model"), JSON.stringify(overrides)).toBeNull();
      expect(await outcome(call(user, "POST", "/billing/checkout", { product: "represented_model", startNow: true })), JSON.stringify(overrides)).toBe("price_mismatch");
    }
    await withPrice({ tax_behavior: "inclusive" });
    expect(await livePrice(settings, "represented_model")).toBe(699);
  });
  test("free and closed memberships show no Stripe price", async () => {
    await setSetting("pricing.represented_model", "free");
    await setSetting("pricing.freelance_model", "closed");
    const settings = await loadSettings(db);
    expect(await livePrice(settings, "represented_model")).toBe(0);
    expect(await livePrice(settings, "freelance_model")).toBeNull();
    expect(await livePrice(settings, "mother_agency")).toBe(1200);
    expect(await outcome(call(await makeUser({ roles: ["freelance_model"], paid: false }), "POST", "/billing/checkout", { product: "freelance_model", startNow: true }))).toBe("price_unconfirmed");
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

describe("one subscription per member", () => {
  const openPages = () => [...fake.sessions.values()].filter((session) => session.status === "open");
  const checkout = (user: string) => call<{ url: string }>(user, "POST", "/billing/checkout", { product: "represented_model", startNow: true });

  test("opening the payment page again closes the earlier one", async () => {
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    const first = await checkout(user);
    const second = await checkout(user);
    expect(openPages().map((session) => session.url)).toEqual([second.url]);
    expect(first.url).not.toBe(second.url);
  });

  test("two payment pages opened at the same moment leave only one that can be paid", async () => {
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    await Promise.all([checkout(user), checkout(user)]);
    expect(openPages()).toHaveLength(1);
  });

  test("another member's payment page stays open", async () => {
    const [one, two] = [await makeUser({ roles: ["represented_model"], paid: false }), await makeUser({ roles: ["represented_model"], paid: false })];
    await checkout(one);
    await checkout(two);
    expect(openPages()).toHaveLength(2);
  });

  test("a payment Stripe has not told us about yet opens access instead of a second payment page", async () => {
    const { user } = await subscriber();
    const pages = fake.sessions.size;
    expect(await outcome(checkout(user))).toBe("already_active");
    expect(fake.sessions.size).toBe(pages);
    expect(await statusOf(user)).toBe("active");
  });

  test("someone whose subscription has ended can subscribe again", async () => {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    subscription.status = "canceled";
    await deliver("customer.subscription.deleted", subscription);
    expect(await outcome(checkout(user))).toBe("ok");
  });

  test("a member who pays through an app store cannot also pay on the website", async () => {
    const user = await makeUser({ roles: ["represented_model"] });
    await db.update(schema.memberships).set({ store: "app_store" }).where(eq(schema.memberships.userId, user));
    expect(await outcome(checkout(user))).toBe("already_active");
  });

  test("starting a purchase in the phone app closes the open payment page", async () => {
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    await checkout(user);
    const names = ["APPLE_IAP_ISSUER_ID", "APPLE_IAP_KEY_ID", "APPLE_IAP_PRIVATE_KEY", "APPLE_IAP_BUNDLE_ID"];
    for (const name of names) process.env[name] = "synthetic";
    try {
      await call(user, "POST", "/billing/store/prepare", { store: "app_store", product: "represented_model" });
    } finally {
      for (const name of names) delete process.env[name];
    }
    expect(openPages()).toHaveLength(0);
  });
});

test("a purchase in a phone's app store closes a payment page opened meanwhile", async () => {
  const user = await makeUser({ roles: ["represented_model"], paid: false });
  await call(user, "POST", "/billing/checkout", { product: "represented_model", startNow: true });
  const [account] = await db.insert(schema.storeAccounts).values({ userId: user }).returning();
  await syncStorePurchase(db, "app_store", "synthetic", async () => ({
    externalId: "synthetic", productId: storeProductId("represented_model"), status: "active", expiresAt: new Date(Date.now() + 86_400_000), willRenew: true, accountToken: account!.token,
  }));
  expect(await statusOf(user)).toBe("active");
  expect([...fake.sessions.values()].map((session) => session.status)).toEqual(["expired"]);
});

describe("consumer information", () => {
  const checkoutOf = async (user: string, product: string, extra: Record<string, unknown> = {}) => {
    await call(user, "POST", "/billing/checkout", { product, ...extra });
    return [...fake.sessions.values()].at(-1)!;
  };
  const pay = (session: Record<string, unknown>) => {
    const subscription = fake.addSubscription(session.customer as string, (session.subscription_data as { metadata: Record<string, unknown> }).metadata);
    session.subscription = subscription.id;
    return subscription;
  };
  const confirmations = () => db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "billing.contract_confirmed"));

  test("consumers have to ask for an immediate start, agencies do not", async () => {
    for (const product of ["freelance_model", "represented_model", "photographer", "brand_client"] as const) {
      const user = await makeUser({ roles: [product], paid: false });
      expect(await outcome(call(user, "POST", "/billing/checkout", { product })), product).toBe("invalid:startNow=must_agree");
      expect(await outcome(call(user, "POST", "/billing/checkout", { product, startNow: false })), product).toBe("invalid:startNow=must_agree");
      expect(await statusOf(user), product).toBeUndefined();
    }
    expect(await outcome(call(await makeUser({ roles: ["mother_agency"], paid: false }), "POST", "/billing/checkout", { product: "mother_agency" }))).toBe("ok");
  });

  test("checkout records the request, the accepted versions and what Stripe tells the buyer", async () => {
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    await db.insert(schema.policyVersions).values({ slug: "terms", version: 3, body: "Synthetic", status: "published", createdBy: user, publishedAt: new Date() });
    const session = await checkoutOf(user, "represented_model", { startNow: true });
    const [started] = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "billing.checkout_started"));
    expect(started!.details).toEqual({ product: "represented_model", startNow: true, termsVersion: 3 });
    const consents = await db.select().from(schema.consentRecords).where(eq(schema.consentRecords.userId, user));
    expect(Object.fromEntries(consents.map((row) => [row.policySlug, row.policyVersion]))).toEqual({ terms: 3, privacy: 0 });
    expect(session.submit_type).toBeUndefined();
    expect((session.custom_text as { submit: { message: string } }).submit.message).toBe("You will pay €12.00 every month, including VAT where it applies, until you cancel.");
  });

  test("the contract is emailed once after the first payment, not for repeats or renewals", async () => {
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    const session = await checkoutOf(user, "represented_model", { startNow: true });
    const subscription = pay(session);
    await deliver("customer.subscription.created", subscription);
    expect(await confirmations()).toHaveLength(0);
    await deliver("checkout.session.completed", session, "evt_done");
    expect(await deliver("checkout.session.completed", session, "evt_done")).toBe("duplicate");
    await deliver("checkout.session.completed", session, "evt_again");
    await deliver("invoice.paid", fake.invoices.find((invoice) => invoice.id === subscription.latest_invoice)!);
    expect(await confirmations()).toHaveLength(1);
  });

  test("an unpaid checkout is confirmed only once the payment arrives", async () => {
    const session = await checkoutOf(await makeUser({ roles: ["represented_model"], paid: false }), "represented_model", { startNow: true });
    pay(session);
    session.payment_status = "unpaid";
    await deliver("checkout.session.completed", session);
    expect(await confirmations()).toHaveLength(0);
    session.payment_status = "paid";
    await deliver("checkout.session.async_payment_succeeded", session);
    expect(await confirmations()).toHaveLength(1);
  });

  test("a failed email makes Stripe deliver the event again", async () => {
    const session = await checkoutOf(await makeUser({ roles: ["represented_model"], paid: false }), "represented_model", { startNow: true });
    pay(session);
    process.env.SMTP_HOST = "localhost";
    try {
      expect(await outcome(deliver("checkout.session.completed", session, "evt_mail"))).toBe("mail_failed");
    } finally {
      process.env.SMTP_HOST = "";
    }
    expect(await confirmations()).toHaveLength(0);
    expect(await deliver("checkout.session.completed", session, "evt_mail")).toBe("duplicate");
    expect(await confirmations()).toHaveLength(1);
  });

  test("the confirmation has everything the buyer has to keep", () => {
    const contract = { product: "represented_model", price: { full: 599, now: 599, discountEndsAt: null }, stops: false, concludedAt: new Date("2026-12-27T10:00:00Z"), startNow: true, forWard: false } as const;
    const { body } = contractMail(contract);
    for (const part of ["Represented model membership", "2026-12-27", "€5.99 every month", "VAT", "Manage or cancel", "within 14 days", "/withdraw", "hereby give notice", entity.legalName, entity.uic, entityAddress, entity.phone, "start the membership immediately", "conforms to the agreement"]) expect(body).toContain(part);
    expect(contractMail({ ...contract, startNow: false }).body).not.toContain("start the membership immediately");
    expect(contractMail({ ...contract, forWard: true }).action!.url).toContain("/app/guardian");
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

  const noticesOf = async (user: string) => (await db.select().from(schema.notifications).where(eq(schema.notifications.userId, user))).map((notice) => notice.type).sort();

  test("cancelling and changing your mind are each confirmed once", async () => {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    subscription.cancel_at_period_end = true;
    await deliver("customer.subscription.updated", subscription);
    await deliver("customer.subscription.updated", subscription);
    expect(await noticesOf(user)).toEqual(["membership_active", "membership_cancelled"]);
    subscription.cancel_at_period_end = false;
    await deliver("customer.subscription.updated", subscription);
    await deliver("invoice.paid", fake.invoices.find((invoice) => invoice.id === subscription.latest_invoice)!);
    expect(await noticesOf(user)).toEqual(["membership_active", "membership_cancelled", "membership_resumed"]);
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
  test("a member is told when billing staff cancel for them", async () => {
    const { user, subscription } = await subscriber();
    await deliver("customer.subscription.created", subscription);
    const [membership] = await db.select().from(schema.memberships).where(eq(schema.memberships.userId, user));
    await call(await makeUser({ staff: ["billing_admin"] }), "POST", `/admin/memberships/${membership!.id}/cancel`, { reason: "Synthetic cancel reason" });
    const notices = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, user));
    expect(notices.map((notice) => notice.type)).toContain("membership_cancelled");
  });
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
    await db.update(schema.memberships).set({ status: "active", freePassId: pass!.id, cancelAtPeriodEnd: true }).where(eq(schema.memberships.userId, user));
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
    const notices = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, user));
    expect(notices.map((notice) => notice.type)).not.toContain("membership_resumed");
  });
});
