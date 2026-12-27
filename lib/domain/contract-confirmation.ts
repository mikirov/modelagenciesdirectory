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
import { isErased, PRODUCTS, type Product } from "./constants";
import { DomainError } from "./errors";

const CONFIRMED = "billing.contract_confirmed";

interface Contract {
  product: Product;
  amount: number;
  concludedAt: Date;
  startNow: boolean;
  forWard: boolean;
}

export function contractMail(contract: Contract): Pick<Mail, "subject" | "body" | "action"> {
  const contact = process.env.SUPPORT_EMAIL || entity.email;
  const manageUrl = `${siteUrl()}${contract.forWard ? "/app/guardian" : "/app/membership"}`;
  const body = [
    mailText("contract.intro", { membership: labelText(`product.${contract.product}`), date: contract.concludedAt.toISOString().slice(0, 10) }),
    mailText("contract.price", { price: formatPrice(contract.amount) }),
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

/**
 * Consumer law (ЗЗП, Article 49(8)) requires the contract on a durable medium. The audit entry is written only
 * after the email left, so a failed send makes Stripe deliver the event again, and a repeat sends nothing twice.
 */
export async function confirmContract(db: Database, session: Stripe.Checkout.Session): Promise<void> {
  const { userId, product, payerId, startNow, share } = session.metadata ?? {};
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
  if (session.payment_status === "unpaid" || !subscriptionId || !userId || !PRODUCTS.includes(product as Product)) return;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${session.id}))`);
    const [done] = await tx.select({ id: auditLogs.id }).from(auditLogs)
      .where(and(eq(auditLogs.entityType, "checkout"), eq(auditLogs.entityId, session.id), eq(auditLogs.action, CONFIRMED))).limit(1);
    if (done) return;
    const [record] = await tx.select({ amount: subscriptionRecords.unitAmount }).from(subscriptionRecords)
      .innerJoin(memberships, eq(memberships.id, subscriptionRecords.membershipId))
      .where(and(eq(subscriptionRecords.stripeSubscriptionId, subscriptionId), eq(memberships.userId, userId))).limit(1);
    const [payer] = await tx.select({ id: users.id, email: users.email, name: users.name }).from(users).where(eq(users.id, payerId || userId)).limit(1);
    if (!record || !payer || isErased(payer.email)) return;
    const mail = contractMail({
      product: product as Product, amount: record.amount, concludedAt: new Date(session.created * 1000), startNow: startNow === "yes", forWard: payer.id !== userId,
    });
    if (!(await withShareToken(share, () => sendMail({ to: payer.email, name: payer.name, ...mail })))) throw new DomainError("mail_failed");
    await audit(tx, { actorId: null, action: CONFIRMED, entityType: "checkout", entityId: session.id, details: { product } });
  });
}
