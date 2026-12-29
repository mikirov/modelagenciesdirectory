import "server-only";
import { and, count, desc, eq, ilike, lt, or, sql } from "drizzle-orm";
import Stripe from "stripe";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import { shareTokenOf, withShareToken } from "@/lib/auth/vercel-share";
import type { Database, Db, Transaction } from "@/lib/db";
import { guardianRelationships, memberships, stripeCustomers, stripeEvents, subscriptionRecords, userRoles, users } from "@/lib/db/schema";
import { requireEnv, siteUrl } from "@/lib/env";
import { formatPrice } from "@/lib/i18n/money";
import { mailText } from "@/lib/i18n/translate";
import { currentRequest } from "@/lib/mail";
import type { Actor } from "@/lib/permissions/check";
import { checkedPrice, getStripe, isProduct } from "@/lib/stripe";
import { isUnder18 } from "./age";
import { audit } from "./audit";
import { acceptPolicies } from "./consents";
import { needsStartRequest, PRODUCTS, ROLE_PRODUCT, type MembershipStatus, type Product } from "./constants";
import { confirmCheckout, confirmFreeStart } from "./contract-confirmation";
import { lookUpCode } from "./code-lookup";
import { isRefusedCode, usedBefore, type DiscountCode } from "./discount-codes";
import { DomainError, invalidField } from "./errors";
import { afterFreePass, claimFreePass } from "./free-passes";
import { notify, type NotificationType } from "./notify";
import { registerRefundsOf, registerSale } from "./sales";
import type { Settings } from "./settings";
import { discounted, priceOf, type SubscribedPrice } from "./subscribed-price";

type Membership = typeof memberships.$inferSelect;
type Synced = { membership: Membership; changed: boolean; share?: string; renewal?: "membership_cancelled" | "membership_resumed" };

/** A guardian may pay for the young member they are verified for. Everyone else pays for themselves. */
export async function holderFor(db: Db, actor: Actor, forUserId: string | null): Promise<string> {
  if (!forUserId || forUserId === actor.userId) return actor.userId;
  const [ward] = await db.select({ id: guardianRelationships.minorUserId }).from(guardianRelationships)
    .where(and(eq(guardianRelationships.guardianUserId, actor.userId), eq(guardianRelationships.minorUserId, forUserId), eq(guardianRelationships.status, "verified"))).limit(1);
  if (!ward || !(await isUnder18(db, ward.id))) throw new DomainError("not_found");
  return ward.id;
}

async function customerFor(db: Db, userId: string, payer: Actor): Promise<string> {
  const [existing] = await db.select().from(stripeCustomers).where(eq(stripeCustomers.userId, userId)).limit(1);
  if (existing) return existing.customerId;
  const customer = await getStripe().customers.create({ email: payer.email, name: payer.name, metadata: { userId } }, { idempotencyKey: `customer-${userId}` });
  await db.insert(stripeCustomers).values({ userId, customerId: customer.id }).onConflictDoNothing();
  return customer.id;
}

/** Stripe refuses to close a page that was just paid. The subscription it created is then found by `runningSubscription`. */
export async function closeOpenCheckouts(db: Db, userId: string, product: Membership["product"]): Promise<void> {
  const [customer] = await db.select().from(stripeCustomers).where(eq(stripeCustomers.userId, userId)).limit(1);
  if (!customer) return;
  const { sessions } = getStripe().checkout;
  for await (const session of sessions.list({ customer: customer.customerId, status: "open", limit: 100 })) {
    if (session.metadata?.product !== product) continue;
    try {
      await sessions.expire(session.id);
    } catch (error) {
      if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) throw error;
    }
  }
}

const RUNNING: Stripe.Subscription.Status[] = ["active", "trialing", "past_due", "unpaid", "paused"];

async function runningSubscription(customer: string, product: Product): Promise<string | undefined> {
  for await (const subscription of getStripe().subscriptions.list({ customer, limit: 100 })) {
    if (subscription.metadata.product === product && RUNNING.includes(subscription.status)) return subscription.id;
  }
}

const FREE_START = { startedWithoutPayment: "yes" };
const STOP_WHEN_FREE_ENDS = { stopWhenFreeEnds: "yes" };

function checkoutNote(amount: number, discount: DiscountCode | null): string {
  const full = formatPrice(amount);
  if (!discount) return mailText("contract.checkout", { price: full });
  const price = formatPrice(discounted(amount, discount.percent));
  return discount.months === null ? mailText("contract.checkout", { price }) : mailText("contract.checkoutDiscount", { price, full, months: discount.months });
}

/** One field takes both kinds of code: an invitation is accepted, a discount is shown before it is used. */
async function redeemCode(db: Database, actor: Actor, input: string, forUserId: string | null): Promise<string> {
  const forWard = forUserId !== null && forUserId !== actor.userId;
  const found = await lookUpCode(db, actor.userId, input);
  if (!forWard && found?.pass) {
    const { active } = await claimFreePass(db, actor, input);
    return afterFreePass(db, actor.userId, active);
  }
  const discount = found?.discount;
  if (!discount) throw invalidField("code", "code_unknown");
  const userId = await holderFor(db, actor, forUserId);
  const [customer] = await db.select().from(stripeCustomers).where(eq(stripeCustomers.userId, userId)).limit(1);
  if (customer && await usedBefore(customer.customerId, discount.id)) throw invalidField("code", "code_used");
  const query = new URLSearchParams({ code: discount.code, ...(forWard ? { for: userId } : {}) });
  return `${forWard ? "/app/guardian" : "/app/membership"}?${query}`;
}

async function startCheckout(db: Database, actor: Actor, settings: Settings, product: Product, forUserId: string | null, startNow: boolean, code: string | null) {
  if (actor.isMinor && !forUserId && !actor.guardianRelationshipId) throw new DomainError("guardian_required");
  const userId = await holderFor(db, actor, forUserId);
  const roles = await db.select({ role: userRoles.role }).from(userRoles).where(and(eq(userRoles.userId, userId), sql`${userRoles.revokedAt} is null`));
  // Approval first, always. The price follows from the approved role, never from the request.
  if (!roles.some(({ role }) => (PRODUCTS as readonly string[]).includes(role) && ROLE_PRODUCT[role as keyof typeof ROLE_PRODUCT] === product)) throw new DomainError("not_approved");
  const [current] = await db.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.product, product))).limit(1);
  if (current && (current.status === "active" || current.status === "past_due")) throw new DomainError("already_active");
  const discount = code ? ((await lookUpCode(db, actor.userId, code))?.discount ?? null) : null;
  if (code && !discount) throw new DomainError("code_unknown");
  const free = discount?.percent === 100;
  if (needsStartRequest(product) && !startNow && !free) throw invalidField("startNow", "must_agree");

  const price = await checkedPrice(product, settings);
  const customer = await customerFor(db, userId, actor);
  if (discount && await usedBefore(customer, discount.id)) throw new DomainError("code_used");
  const share = shareTokenOf(await currentRequest());
  const metadata = { userId, product, ...(share ? { share } : {}), ...(discount ? { promotionCode: discount.id } : {}) };
  const cardOnly = Boolean(settings["sales.shop_number"]);
  const back = `${siteUrl()}${userId === actor.userId ? "/app/membership" : "/app/guardian"}`;
  const success = userId === actor.userId ? `${siteUrl()}/app/agencies?checkout=done` : `${back}?checkout=done`;
  const opened = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`checkout ${userId} ${product}`}))`);
    await closeOpenCheckouts(tx, userId, product);
    const running = await runningSubscription(customer, product);
    if (running) return { url: null, synced: await syncSubscription(tx, running) };
    if (discount && free) {
      const subscription = await getStripe().subscriptions.create({
        customer, items: [{ price: price.id }], discounts: [{ promotion_code: discount.id }],
        metadata: { ...metadata, ...FREE_START, payerId: actor.userId, ...(discount.months === null ? {} : STOP_WHEN_FREE_ENDS) },
        ...(cardOnly ? { payment_settings: { payment_method_types: ["card" as const] } } : {}),
      });
      const started = await syncSubscription(tx, subscription.id);
      const accepted = await acceptPolicies(tx, actor.userId);
      await audit(tx, { actorId: actor.userId, action: "billing.free_started", entityType: "user", entityId: userId, details: { product, promotionCode: discount.id, termsVersion: accepted.terms } });
      return { url: success, synced: started };
    }
    const session = await getStripe().checkout.sessions.create({
      // MAD. is the merchant of record. Accounts that default to Stripe Managed Payments reject products without a tax code.
      managed_payments: { enabled: false },
      mode: "subscription", customer, client_reference_id: userId, line_items: [{ price: price.id, quantity: 1 }], subscription_data: { metadata },
      metadata: { ...metadata, payerId: actor.userId, startNow: startNow ? "yes" : "no" },
      custom_text: { submit: { message: checkoutNote(price.unit_amount ?? 0, discount) } },
      ...(discount ? { discounts: [{ promotion_code: discount.id }] } : {}),
      // Ordinance Н-18, Article 3(17): a sale document replaces the fiscal receipt only for card payments.
      ...(cardOnly ? { allowed_payment_method_types: ["card" as const] } : {}),
      success_url: success, cancel_url: `${back}?checkout=cancelled`,
      ...(settings["billing.automatic_tax"] ? { automatic_tax: { enabled: true }, customer_update: { address: "auto" as const } } : {}),
    });
    if (!session.url) throw new DomainError("billing_unavailable");
    await tx.insert(memberships).values({ userId, product }).onConflictDoUpdate({ target: [memberships.userId, memberships.product], set: { status: "pending", updatedAt: new Date() } });
    const accepted = await acceptPolicies(tx, actor.userId);
    await audit(tx, { actorId: actor.userId, action: "billing.checkout_started", entityType: "user", entityId: userId, details: { product, startNow, termsVersion: accepted.terms, ...(discount ? { promotionCode: discount.id } : {}) } });
    return { url: session.url, synced: null };
  }).catch((error: unknown) => {
    throw discount && isRefusedCode(error) ? new DomainError("code_unknown") : error;
  });
  await tellMember(db, opened.synced);
  if (opened.url) return { url: opened.url };
  throw new DomainError("already_active");
}

// --- Keeping our records equal to Stripe's ----------------------------------

export function statusFrom(subscription: Pick<Stripe.Subscription, "status" | "cancellation_details">): MembershipStatus {
  switch (subscription.status) {
    case "active":
    case "trialing": return "active";
    case "past_due":
    case "unpaid":
    case "paused": return "past_due";
    case "incomplete": return "pending";
    case "canceled": return subscription.cancellation_details?.reason === "payment_failed" ? "expired" : "cancelled";
    default: return "expired";
  }
}

const NOTICES: Partial<Record<MembershipStatus, NotificationType>> = {
  active: "membership_active", past_due: "membership_past_due", cancelled: "membership_ended", expired: "membership_ended", refunded: "membership_ended",
};

const DISCOUNT = ["discounts.source.coupon"];

/** A free period without a card ends the subscription instead of sending an unpaid invoice. Set once, so the member can still undo it. */
async function readSubscription(id: string): Promise<Stripe.Subscription> {
  const { subscriptions } = getStripe();
  const subscription = await subscriptions.retrieve(id, { expand: DISCOUNT });
  const end = discountOf(subscription)?.end;
  if (!subscription.metadata.stopWhenFreeEnds || !end || subscription.status === "canceled") return subscription;
  return subscriptions.update(id, { cancel_at: end, metadata: { stopWhenFreeEnds: "" }, expand: DISCOUNT });
}

function discountOf(subscription: Stripe.Subscription): { percent: number; end: number | null } | null {
  const discount = subscription.discounts?.[0];
  if (!discount || typeof discount === "string") return null;
  const { coupon } = discount.source;
  return coupon && typeof coupon !== "string" && coupon.percent_off ? { percent: coupon.percent_off, end: discount.end } : null;
}

/**
 * Re-reads the subscription from Stripe and stores what it says now. Because the
 * event's own contents are never used, late or out-of-order events cannot set
 * an old state. The lock makes parallel events for one subscription take turns.
 */
export async function syncSubscription(tx: Transaction, subscriptionId: string, options: { refunded?: boolean } = {}): Promise<Synced | null> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${subscriptionId}))`);
  const subscription = await readSubscription(subscriptionId);
  const { userId, product } = subscription.metadata;
  if (!userId || !isProduct(product)) return null; // Not one of ours.
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  const [customer] = await tx.select().from(stripeCustomers).where(and(eq(stripeCustomers.userId, userId), eq(stripeCustomers.customerId, customerId))).limit(1);
  if (!customer) return null;

  const item = subscription.items.data[0];
  const periodEnd = item ? new Date(item.current_period_end * 1000) : null;
  const [before] = await tx.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.product, product))).for("update").limit(1);

  const derived = statusFrom(subscription);
  // Only a running payment replaces free access. Old or unfinished subscriptions leave it alone.
  if (before?.freePassId && before.status === "active" && derived !== "active") {
    await tx.update(subscriptionRecords).set({ stripeStatus: subscription.status, updatedAt: new Date() }).where(eq(subscriptionRecords.stripeSubscriptionId, subscriptionId));
    return { membership: before, changed: false };
  }

  // Likewise a membership now paid through a phone's app store.
  if (before?.store && (before.status === "active" || before.status === "past_due") && derived !== "active") {
    await tx.update(subscriptionRecords).set({ stripeStatus: subscription.status, updatedAt: new Date() }).where(eq(subscriptionRecords.stripeSubscriptionId, subscriptionId));
    return { membership: before, changed: false };
  }

  // An older, finished subscription must not switch off a newer one.
  const ended = ["cancelled", "expired"].includes(derived);
  const alreadyRefunded = before?.status === "refunded" && ended;
  if (before && ended) {
    const [live] = await tx.select({ id: subscriptionRecords.id }).from(subscriptionRecords)
      .where(and(eq(subscriptionRecords.membershipId, before.id), sql`${subscriptionRecords.stripeSubscriptionId} <> ${subscriptionId}`, sql`${subscriptionRecords.stripeStatus} in ('active', 'trialing', 'past_due')`)).limit(1);
    if (live) {
      await tx.update(subscriptionRecords).set({ stripeStatus: subscription.status, updatedAt: new Date() }).where(eq(subscriptionRecords.stripeSubscriptionId, subscriptionId));
      return { membership: before, changed: false };
    }
  }

  const status: MembershipStatus = options.refunded || alreadyRefunded ? "refunded" : derived;
  const values = {
    status, currentPeriodEnd: periodEnd, cancelAtPeriodEnd: subscription.cancel_at_period_end || subscription.cancel_at !== null, updatedAt: new Date(),
    pastDueSince: status === "past_due" ? (before?.pastDueSince ?? new Date()) : null, freePassId: null, store: null,
  };
  const [membership] = await tx.insert(memberships).values({ userId, product, ...values })
    .onConflictDoUpdate({ target: [memberships.userId, memberships.product], set: values }).returning();
  const discount = discountOf(subscription);
  const record = {
    promotionCodeId: subscription.metadata.promotionCode ?? null, discountPercent: discount?.percent ?? null, discountEndsAt: discount?.end ? new Date(discount.end * 1000) : null,
    stripeStatus: subscription.status, priceId: item?.price.id ?? "", unitAmount: item?.price.unit_amount ?? 0, currency: (item?.price.currency ?? "eur").toUpperCase(), currentPeriodEnd: periodEnd, updatedAt: new Date(),
  };
  await tx.insert(subscriptionRecords).values({ membershipId: membership!.id, stripeSubscriptionId: subscriptionId, ...record }).onConflictDoUpdate({ target: subscriptionRecords.stripeSubscriptionId, set: record });
  const changed = before?.status !== status;
  if (changed) await audit(tx, { actorId: null, action: `membership.${status}`, entityType: "membership", entityId: membership!.id, details: { product, from: before?.status ?? null } });
  const paidHereBefore = before?.status === "active" && !before.freePassId && !before.store;
  const renewal = status === "active" && paidHereBefore && before.cancelAtPeriodEnd !== values.cancelAtPeriodEnd
    ? (values.cancelAtPeriodEnd ? "membership_cancelled" as const : "membership_resumed" as const) : undefined;
  return { membership: membership!, changed, share: subscription.metadata.share, renewal };
}

const subscriptionOfInvoice = (invoice: Stripe.Invoice): string | null => {
  const value = invoice.parent?.subscription_details?.subscription;
  return typeof value === "string" ? value : (value?.id ?? null);
};

/** A full refund ends the membership: the subscription is stopped so nobody pays without access. */
async function subscriptionOfRefund(charge: Stripe.Charge): Promise<{ id: string; invoiceId: string } | null> {
  if (!charge.refunded || !charge.payment_intent) return null;
  const payment = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent.id;
  const links = await getStripe().invoicePayments.list({ payment: { type: "payment_intent", payment_intent: payment }, expand: ["data.invoice"], limit: 1 });
  const invoice = links.data[0]?.invoice;
  if (!invoice || typeof invoice !== "object" || ("deleted" in invoice && invoice.deleted)) return null;
  const id = subscriptionOfInvoice(invoice as Stripe.Invoice);
  return id ? { id, invoiceId: invoice.id! } : null;
}

async function subscriptionIdFrom(event: Stripe.Event): Promise<{ id: string; refundedInvoice?: string } | null> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed": {
      const value = event.data.object.subscription;
      return value ? { id: typeof value === "string" ? value : value.id } : null;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
      return { id: event.data.object.id };
    case "invoice.paid":
    case "invoice.payment_failed": {
      const id = subscriptionOfInvoice(event.data.object);
      return id ? { id } : null;
    }
    case "charge.refunded": {
      const refund = await subscriptionOfRefund(event.data.object);
      return refund ? { id: refund.id, refundedInvoice: refund.invoiceId } : null;
    }
    default:
      return null;
  }
}

export const WEBHOOK_EVENTS = [
  "checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed",
  "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "customer.subscription.paused", "customer.subscription.resumed",
  "invoice.paid", "invoice.payment_failed", "charge.refunded",
] as const;

/** Verifies the signature, then handles each event once. Throwing makes Stripe retry later. */
export async function handleWebhook(db: Database, body: string, signature: string | null): Promise<"processed" | "duplicate" | "ignored"> {
  let event: Stripe.Event;
  try {
    event = await getStripe().webhooks.constructEventAsync(body, signature ?? "", requireEnv("STRIPE_WEBHOOK_SECRET"));
  } catch {
    throw new DomainError("bad_signature");
  }
  const result = await db.transaction(async (tx) => {
    await tx.insert(stripeEvents).values({ id: event.id, type: event.type }).onConflictDoNothing();
    const [record] = await tx.select().from(stripeEvents).where(eq(stripeEvents.id, event.id)).for("update");
    if (record?.processedAt) return { outcome: "duplicate" as const, synced: null };
    const target = await subscriptionIdFrom(event);
    let refunded = false;
    if (target?.refundedInvoice) {
      const current = await getStripe().subscriptions.retrieve(target.id);
      const latest = typeof current.latest_invoice === "string" ? current.latest_invoice : current.latest_invoice?.id;
      // Refunding an earlier month is a goodwill gesture and leaves the membership running.
      refunded = latest === target.refundedInvoice && isProduct(current.metadata.product);
      if (refunded && current.status !== "canceled") await getStripe().subscriptions.cancel(target.id);
    }
    const synced = target ? await syncSubscription(tx, target.id, { refunded }) : null;
    await tx.update(stripeEvents).set({ processedAt: new Date() }).where(eq(stripeEvents.id, event.id));
    return { outcome: synced ? ("processed" as const) : ("ignored" as const), synced };
  });
  await tellMember(db, result.synced);
  // Also on a repeated event: Stripe delivers it again when the email could not be sent.
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") await confirmCheckout(db, event.data.object);
  if (event.type === "customer.subscription.created" && event.data.object.metadata.startedWithoutPayment) await confirmFreeStart(db, event.data.object);
  if (event.type === "invoice.paid" && event.data.object.id) await registerSale(db, event.data.object.id);
  if (event.type === "charge.refunded") await registerRefundsOf(db, event.data.object.id);
  return result.outcome;
}

export async function tellMember(db: Db, synced: Synced | null) {
  const type = synced?.changed ? NOTICES[synced.membership.status] : synced?.renewal;
  if (synced && type) await withShareToken(synced.share, () => notify(db, { userId: synced.membership.userId, type, href: "/app/membership", guardianHref: "/app/guardian", params: { date: synced.membership.currentPeriodEnd?.toISOString().slice(0, 10) ?? "" } }));
}

/** Daily safety net for webhooks that never arrived. */
export async function reconcileOverdue(db: Database): Promise<number> {
  const rows = await db.select({ id: subscriptionRecords.stripeSubscriptionId }).from(subscriptionRecords).innerJoin(memberships, eq(memberships.id, subscriptionRecords.membershipId))
    .where(and(or(eq(memberships.status, "active"), eq(memberships.status, "past_due")), lt(memberships.currentPeriodEnd, new Date(Date.now() - 6 * 3_600_000)))).limit(100);
  for (const row of rows) await tellMember(db, await db.transaction((tx) => syncSubscription(tx, row.id)));
  return rows.length;
}

// --- Reading ----------------------------------------------------------------

export const membershipsOf = (db: Db, userId: string) => db.select().from(memberships).where(eq(memberships.userId, userId));

export async function subscribedPrice(db: Db, membershipId: string): Promise<SubscribedPrice | null> {
  const [record] = await db.select().from(subscriptionRecords)
    .where(and(eq(subscriptionRecords.membershipId, membershipId), sql`${subscriptionRecords.stripeStatus} in ('active', 'trialing', 'past_due', 'unpaid', 'paused')`))
    .orderBy(desc(subscriptionRecords.createdAt)).limit(1);
  return record?.unitAmount ? priceOf(record) : null;
}

export async function invoicesOf(db: Db, userId: string): Promise<Array<{ id: string; date: Date; amount: number; currency: string; status: string; url: string | null }> | null> {
  const [customer] = await db.select().from(stripeCustomers).where(eq(stripeCustomers.userId, userId)).limit(1);
  if (!customer) return [];
  try {
    const list = await getStripe().invoices.list({ customer: customer.customerId, limit: 12 });
    return list.data.map((invoice) => ({ id: invoice.id!, date: new Date(invoice.created * 1000), amount: invoice.total, currency: invoice.currency.toUpperCase(), status: invoice.status ?? "open", url: invoice.hosted_invoice_url ?? null }));
  } catch {
    return null; // Shown as "not available right now"; the rest of the page still works.
  }
}

export const BILLING_PAGE_SIZE = 50;
export async function membershipList(db: Db, filter: { status?: MembershipStatus; product?: Product; q?: string; page: number }) {
  const where = and(filter.status ? eq(memberships.status, filter.status) : undefined, filter.product ? eq(memberships.product, filter.product) : undefined, filter.q ? or(ilike(users.name, `%${filter.q}%`), ilike(users.email, `%${filter.q}%`)) : undefined);
  const [rows, [total], totals] = await Promise.all([
    db.select({ membership: memberships, name: users.name, email: users.email }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(where).orderBy(desc(memberships.updatedAt)).limit(BILLING_PAGE_SIZE).offset((filter.page - 1) * BILLING_PAGE_SIZE),
    db.select({ n: count() }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(where),
    db.select({ status: memberships.status, n: count() }).from(memberships).groupBy(memberships.status),
  ]);
  return { rows, total: total?.n ?? 0, totals };
}

async function latestSubscription(db: Db, membershipId: string): Promise<string> {
  const [membership] = await db.select({ store: memberships.store }).from(memberships).where(eq(memberships.id, membershipId)).limit(1);
  // Apple and Google take these payments, so they are changed and refunded there.
  if (membership?.store) throw new DomainError("no_subscription");
  const [row] = await db.select({ id: subscriptionRecords.stripeSubscriptionId }).from(subscriptionRecords).where(eq(subscriptionRecords.membershipId, membershipId)).orderBy(desc(subscriptionRecords.createdAt)).limit(1);
  if (!row) throw new DomainError("no_subscription");
  return row.id;
}

export const billingOperations = [
  op({
    method: "POST", path: "/billing/checkout", tag: "Membership", summary: "Open hosted checkout for your approved account type", auth: "user", output: dto.redirectDto,
    input: z.object({ product: f.choice(PRODUCTS), forUserId: z.string().max(100).optional().transform((v) => v ?? null), startNow: z.boolean().default(false), code: f.optionalText(300) }), limit: { max: 10, windowSeconds: 600 },
    handler: ({ db, actor, settings, input }) => startCheckout(db, actor, settings, input.product, input.forUserId, input.startNow, input.code),
  }),
  op({
    method: "POST", path: "/billing/code", tag: "Membership", summary: "Check a discount code, or accept a free membership with an invitation code", auth: "user", output: dto.redirectDto,
    input: z.object({ code: f.text(300), forUserId: z.string().max(100).optional().transform((v) => v ?? null) }), limit: { max: 10, windowSeconds: 600 },
    handler: async ({ db, actor, input }) => ({ url: `${siteUrl()}${await redeemCode(db, actor, input.code, input.forUserId)}` }),
  }),
  op({
    method: "POST", path: "/billing/portal", tag: "Membership", summary: "Open the billing portal to cancel, change card or see receipts", auth: "user", output: dto.redirectDto,
    input: z.object({ forUserId: z.string().max(100).optional().transform((v) => v ?? null) }), limit: { max: 20, windowSeconds: 600 },
    handler: async ({ db, actor, input }) => {
      const userId = await holderFor(db, actor, input.forUserId);
      const [customer] = await db.select().from(stripeCustomers).where(eq(stripeCustomers.userId, userId)).limit(1);
      if (!customer) throw new DomainError("no_subscription");
      const session = await getStripe().billingPortal.sessions.create({ customer: customer.customerId, return_url: `${siteUrl()}${userId === actor.userId ? "/app/membership" : "/app/guardian"}` });
      return { url: session.url };
    },
  }),
  op({
    method: "POST", path: "/admin/memberships/:id/sync", tag: "Administration", summary: "Re-read a membership from the payment provider", auth: { staff: "billing" }, output: dto.emptyDto, input: z.object({}),
    handler: async ({ db, params }) => {
      const id = await latestSubscription(db, params.id!);
      await tellMember(db, await db.transaction((tx) => syncSubscription(tx, id)));
    },
  }),
  op({
    method: "POST", path: "/admin/memberships/:id/cancel", tag: "Administration", summary: "Cancel at the end of the paid period", auth: { staff: "billing" }, output: dto.emptyDto, input: z.object({ reason: f.reason }),
    handler: async ({ db, actor, params, input }) => {
      const id = await latestSubscription(db, params.id!);
      await getStripe().subscriptions.update(id, { cancel_at_period_end: true });
      await audit(db, { actorId: actor.userId, asStaff: true, action: "membership.cancel_requested", entityType: "membership", entityId: params.id!, reason: input.reason });
      await tellMember(db, await db.transaction((tx) => syncSubscription(tx, id)));
    },
  }),
  op({
    method: "POST", path: "/admin/memberships/:id/refund", tag: "Administration", summary: "Refund the latest payment in full and end the membership", auth: { staff: "billing" }, output: dto.emptyDto, input: z.object({ reason: f.reason }),
    handler: async ({ db, actor, params, input }) => {
      const stripe = getStripe();
      const id = await latestSubscription(db, params.id!);
      const invoice = (await stripe.invoices.list({ subscription: id, status: "paid", limit: 1, expand: ["data.payments"] })).data[0];
      const payment = invoice?.payments?.data.find((item) => item.status === "paid")?.payment.payment_intent;
      if (!invoice || (invoice.total > 0 && !payment)) throw new DomainError("no_subscription");
      // Recorded first: if the refund then fails, the attempt is still visible.
      await audit(db, { actorId: actor.userId, asStaff: true, action: "membership.refund_requested", entityType: "membership", entityId: params.id!, reason: input.reason });
      if (payment) await stripe.refunds.create({ payment_intent: typeof payment === "string" ? payment : payment.id, reason: "requested_by_customer" }, { idempotencyKey: `refund-${invoice.id}` });
      const current = await stripe.subscriptions.retrieve(id);
      if (current.status !== "canceled") await stripe.subscriptions.cancel(id);
      await tellMember(db, await db.transaction((tx) => syncSubscription(tx, id, { refunded: true })));
    },
  }),
];

