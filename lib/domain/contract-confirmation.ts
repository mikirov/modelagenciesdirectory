import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { withdrawalForm } from "@/content/withdrawal-form";
import { withShareToken } from "@/lib/auth/vercel-share";
import type { Database } from "@/lib/db";
import { auditLogs, memberships, subscriptionRecords, users } from "@/lib/db/schema";
import { entity, entityAddress } from "@/lib/entity";
import { siteUrl } from "@/lib/env";
import { formatPrice } from "@/lib/i18n/money";
import { labelText, mailText } from "@/lib/i18n/translate";
import { sendMail, type Mail } from "@/lib/mail";
import { audit } from "./audit";
import { priceOf, type SubscribedPrice } from "./subscribed-price";
import { isErased, PRODUCTS, type Product } from "./constants";
import { DomainError } from "./errors";

const CONFIRMED = "billing.contract_confirmed";

interface Contract {
  product: Product;
  price: SubscribedPrice;
  /** The membership ends together with its discount. */
  stops: boolean;
  concludedAt: Date;
  startNow: boolean;
  forWard: boolean;
}

function priceText({ price: { now, full, discountEndsAt }, stops }: Contract): string {
  const price = formatPrice(now);
  const date = discountEndsAt?.toISOString().slice(0, 10);
  if (now === 0 && !date) return mailText("contract.priceFree");
  if (now === 0 && stops) return mailText("contract.priceFreeUntil", { date: date! });
  return date ? mailText("contract.priceDiscount", { price, full: formatPrice(full), date }) : mailText("contract.price", { price });
}

export function contractMail(contract: Contract): Pick<Mail, "subject" | "body" | "action"> {
  const contact = process.env.SUPPORT_EMAIL || entity.email;
  const manageUrl = `${siteUrl()}${contract.forWard ? "/app/guardian" : "/app/membership"}`;
  const body = [
    mailText("contract.intro", { membership: labelText(`product.${contract.product}`), date: contract.concludedAt.toISOString().slice(0, 10) }),
    priceText(contract),
    mailText("contract.cancel", { url: manageUrl }),
    contract.startNow ? mailText("contract.startNow") : "",
    mailText("contract.withdrawal", { url: `${siteUrl()}/withdraw` }),
    [mailText("contract.form"), ...withdrawalForm(contact).map((line) => `- ${line}`)].join("\n"),
    mailText("contract.conformity"),
    mailText("contract.company", { company: entity.legalName, uic: entity.uic, address: entityAddress, contact, phone: entity.phone }),
    mailText("contract.terms", { terms: `${siteUrl()}/legal/terms`, subscriptions: `${siteUrl()}/legal/subscriptions` }),
  ].filter(Boolean).join("\n\n");
  return { subject: mailText("contract.subject"), body, action: { label: mailText("contract.action"), url: manageUrl } };
}

interface Agreement {
  /** What the audit entry points to, so each agreement is confirmed once. */
  entityType: "checkout" | "subscription";
  id: string;
  subscriptionId: string;
  metadata: Stripe.Metadata;
  concludedAt: Date;
}

/**
 * Consumer law (ЗЗП, Article 49(8)) requires the contract on a durable medium. The audit entry is written only
 * after the email left, so a failed send makes Stripe deliver the event again, and a repeat sends nothing twice.
 */
async function confirmContract(db: Database, { entityType, id, subscriptionId, metadata, concludedAt }: Agreement): Promise<void> {
  const { userId, product, payerId, startNow, share } = metadata;
  if (!userId || !PRODUCTS.includes(product as Product)) return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`contract ${id}`}))`);
    const [done] = await tx.select({ id: auditLogs.id }).from(auditLogs)
      .where(and(eq(auditLogs.entityType, entityType), eq(auditLogs.entityId, id), eq(auditLogs.action, CONFIRMED))).limit(1);
    if (done) return;
    const [found] = await tx.select({ record: subscriptionRecords, stops: memberships.cancelAtPeriodEnd }).from(subscriptionRecords)
      .innerJoin(memberships, eq(memberships.id, subscriptionRecords.membershipId))
      .where(and(eq(subscriptionRecords.stripeSubscriptionId, subscriptionId), eq(memberships.userId, userId))).limit(1);
    const [payer] = await tx.select({ id: users.id, email: users.email, name: users.name }).from(users).where(eq(users.id, payerId || userId)).limit(1);
    if (!found || !payer || isErased(payer.email)) return;
    const mail = contractMail({
      product: product as Product, price: priceOf(found.record), stops: found.stops, concludedAt, startNow: startNow === "yes", forWard: payer.id !== userId,
    });
    if (!(await withShareToken(share, () => sendMail({ to: payer.email, name: payer.name, ...mail })))) throw new DomainError("mail_failed");
    await audit(tx, { actorId: null, action: CONFIRMED, entityType, entityId: id, details: { product } });
  });
}

export async function confirmCheckout(db: Database, session: Stripe.Checkout.Session): Promise<void> {
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
  if (session.payment_status === "unpaid" || !subscriptionId) return;
  await confirmContract(db, { entityType: "checkout", id: session.id, subscriptionId, metadata: session.metadata ?? {}, concludedAt: new Date(session.created * 1000) });
}

export const confirmFreeStart = (db: Database, subscription: Stripe.Subscription): Promise<void> =>
  confirmContract(db, { entityType: "subscription", id: subscription.id, subscriptionId: subscription.id, metadata: subscription.metadata, concludedAt: new Date(subscription.created * 1000) });
