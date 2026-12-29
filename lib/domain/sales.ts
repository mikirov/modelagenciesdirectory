import "server-only";
import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, gte, isNull, lt, max, sql, sum } from "drizzle-orm";
import type Stripe from "stripe";
import { alertTeam } from "@/lib/alerts";
import { withShareToken } from "@/lib/auth/vercel-share";
import type { Database, Db } from "@/lib/db";
import { auditFiles, platformSettings, saleDocuments, saleExceptions, saleRefunds, sales } from "@/lib/db/schema";
import { siteUrl } from "@/lib/env";
import { decryptFile, encryptFile } from "@/lib/files/crypto";
import { getStorage } from "@/lib/files/storage";
import { formatPrice } from "@/lib/i18n/money";
import { mailText } from "@/lib/i18n/translate";
import { sendMail } from "@/lib/mail";
import { canStaff, type Actor } from "@/lib/permissions/check";
import { splitVat } from "@/lib/sales/amounts";
import { auditXml, type OrderRefund } from "@/lib/sales/audit-file";
import { documentNumber, type Sale } from "@/lib/sales/document";
import { salePdf } from "@/lib/sales/pdf";
import { currentSeller, vatRateOf } from "@/lib/sales/seller";
import { monthBounds, shiftMonth, sofia } from "@/lib/sales/sofia-time";
import { getStripe, isProduct } from "@/lib/stripe";
import { contactOf } from "./contact";
import { DomainError } from "./errors";
import { loadSettings } from "./settings";

const DAY = 86_400_000;
const idOf = (value: string | { id: string } | null | undefined) => (typeof value === "string" ? value : value?.id);
const lock = (tx: Db, name: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${name}))`);

// --- Issuing ----------------------------------------------------------------

type Exception = (typeof saleExceptions.$inferSelect)["reason"];

async function cardChargeOf(invoiceId: string): Promise<Stripe.Charge | null> {
  const stripe = getStripe();
  const { data } = await stripe.invoicePayments.list({ invoice: invoiceId, status: "paid", limit: 1 });
  const intentId = idOf(data[0]?.payment.payment_intent);
  if (!intentId) return null;
  const { latest_charge: charge } = await stripe.paymentIntents.retrieve(intentId, { expand: ["latest_charge"] });
  return charge && typeof charge === "object" && charge.payment_method_details?.type === "card" ? charge : null;
}

function exceptionOf(invoice: Stripe.Invoice, charge: Stripe.Charge | null, vatRate: number): Exception | null {
  if (invoice.currency !== "eur") return "currency";
  if (!charge) return "not_card";
  if (invoice.total !== invoice.amount_paid || charge.amount !== invoice.amount_paid || invoice.subtotal < invoice.total) return "amount";
  const taxed = invoice.automatic_tax?.enabled ? (invoice.total_taxes ?? []).reduce((total, tax) => total + tax.amount, 0) : null;
  return taxed !== null && taxed !== splitVat(invoice.total, vatRate).vat ? "tax" : null;
}

/**
 * Registers the sale behind a paid Stripe invoice, stores its document and emails it.
 * Safe to repeat: whatever was already done is skipped. Throws when something has to be tried again.
 */
export async function registerSale(db: Database, invoiceId: string): Promise<void> {
  const { "sales.shop_number": shopNumber } = await loadSettings(db);
  if (!shopNumber) return;
  const stripe = getStripe();
  const invoice = await stripe.invoices.retrieve(invoiceId);
  const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription);
  if (invoice.status !== "paid" || invoice.total <= 0 || !subscriptionId) return;
  const { userId, product, share } = (await stripe.subscriptions.retrieve(subscriptionId)).metadata;
  if (!userId || !isProduct(product)) return;

  const issue = async (): Promise<Sale | null> => {
    const seller = currentSeller();
    const vatRate = vatRateOf(seller);
    const charge = await cardChargeOf(invoiceId);
    const paidAt = new Date((invoice.status_transitions.paid_at ?? invoice.created) * 1000);
    const reason = exceptionOf(invoice, charge, vatRate);
    if (reason || !charge) {
      const added = await db.insert(saleExceptions).values({ stripeInvoiceId: invoiceId, reason: reason ?? "not_card", amount: invoice.amount_paid, paidAt }).onConflictDoNothing().returning();
      if (added.length > 0) await alertTeam("sale documents", `payment without a document (${reason})`);
      return null;
    }
    const contact = await contactOf(db, userId);
    const period = invoice.lines.data.reduce((latest, line) => (line.period.end > latest.end ? line.period : latest), { start: invoice.period_start, end: invoice.period_end });
    return db.transaction(async (tx) => {
      await lock(tx, "sale document number");
      const [taken] = await tx.select().from(sales).where(eq(sales.stripeInvoiceId, invoiceId)).limit(1);
      if (taken) return taken;
      const [last] = await tx.select({ number: max(sales.documentNumber) }).from(sales);
      const number = (last?.number ?? 0) + 1;
      const [row] = await tx.insert(sales).values({
        documentNumber: number, orderNumber: `MAD-${String(number).padStart(8, "0")}`, shopNumber, stripeInvoiceId: invoiceId, chargeId: charge.id,
        userId, product, livemode: invoice.livemode, buyerName: invoice.customer_name || contact?.name || "", seller,
        listAmount: invoice.subtotal, amount: invoice.amount_paid, vatRate,
        periodStart: new Date(period.start * 1000), periodEnd: new Date(period.end * 1000), paidAt, issuedAt: new Date(),
      }).returning();
      return row!;
    });
  };

  const [known] = await db.select().from(sales).where(eq(sales.stripeInvoiceId, invoiceId)).limit(1);
  const sale = known ?? await issue();
  if (sale) await withShareToken(share, () => deliver(db, sale));
}

const fingerprint = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

async function keep(storageKey: string, data: Buffer) {
  const { sealed, wrappedKey, keyId } = encryptFile(data, storageKey);
  await getStorage().put(storageKey, sealed);
  return { storageKey, wrappedKey, keyId, sha256: fingerprint(data) };
}

async function readKept(row: { storageKey: string; wrappedKey: string; keyId: string; sha256: string }): Promise<Buffer> {
  const data = decryptFile(await getStorage().get(row.storageKey), row);
  if (fingerprint(data) !== row.sha256) throw new Error("A stored tax file does not match its record.");
  return data;
}

const fileName = (sale: Sale) => `MAD-${documentNumber(sale.documentNumber)}.pdf`;

async function deliver(db: Database, sale: Sale): Promise<void> {
  await db.transaction(async (tx) => {
    await lock(tx, `sale ${sale.id}`);
    const [done] = await tx.select({ id: saleDocuments.saleId }).from(saleDocuments).where(eq(saleDocuments.saleId, sale.id)).limit(1);
    if (done) return;
    const stored = await keep(`sales/${sofia(sale.issuedAt).month}/${documentNumber(sale.documentNumber)}-${sale.id}.pdf`, await salePdf(sale));
    await tx.insert(saleDocuments).values({ saleId: sale.id, ...stored });
  });
  await db.transaction(async (tx) => {
    const [document] = await tx.select().from(saleDocuments).where(eq(saleDocuments.saleId, sale.id)).for("update");
    if (!document || document.emailedAt) return;
    const contact = await contactOf(tx, sale.userId);
    if (!contact) return;
    const sent = await sendMail({
      to: contact.email, name: contact.name, subject: mailText("saleDocument.subject"),
      body: mailText("saleDocument.body", { amount: formatPrice(sale.amount), date: sofia(sale.paidAt).date, number: documentNumber(sale.documentNumber) }),
      action: { label: mailText("saleDocument.action"), url: `${siteUrl()}${contact.isGuardian ? "/app/guardian" : "/app/membership"}` },
      attachments: [{ filename: fileName(sale), content: await readKept(document), contentType: "application/pdf" }],
    });
    if (!sent) throw new DomainError("mail_failed");
    await tx.update(saleDocuments).set({ emailedAt: new Date() }).where(eq(saleDocuments.saleId, sale.id));
  });
}

// --- Refunds ----------------------------------------------------------------

async function registerRefund(db: Database, refund: Stripe.Refund): Promise<void> {
  const chargeId = idOf(refund.charge);
  if (!chargeId) return;
  const [sale] = await db.select().from(sales).where(eq(sales.chargeId, chargeId)).limit(1);
  if (!sale) return;
  if (refund.status === "failed" || refund.status === "canceled") {
    const failed = await db.update(saleRefunds).set({ failedAt: new Date() }).where(and(eq(saleRefunds.stripeRefundId, refund.id), isNull(saleRefunds.failedAt))).returning();
    if (failed.length > 0) await alertTeam("refunds", "a refund came back");
    return;
  }
  if (refund.status !== "succeeded") return;
  await db.insert(saleRefunds).values({ saleId: sale.id, stripeRefundId: refund.id, amount: refund.amount, refundedAt: new Date(refund.created * 1000) }).onConflictDoNothing();
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(saleRefunds).where(eq(saleRefunds.stripeRefundId, refund.id)).for("update");
    if (!row || row.emailedAt) return;
    const contact = await contactOf(tx, sale.userId);
    if (!contact) return;
    const sent = await sendMail({
      to: contact.email, name: contact.name, subject: mailText("saleRefund.subject"),
      body: mailText("saleRefund.body", { amount: formatPrice(row.amount), date: sofia(row.refundedAt).date, number: documentNumber(sale.documentNumber) }),
    });
    if (!sent) throw new DomainError("mail_failed");
    await tx.update(saleRefunds).set({ emailedAt: new Date() }).where(eq(saleRefunds.id, row.id));
  });
}

export async function registerRefundsOf(db: Database, chargeId: string): Promise<void> {
  const [sale] = await db.select({ id: sales.id }).from(sales).where(eq(sales.chargeId, chargeId)).limit(1);
  if (!sale) return;
  for await (const refund of getStripe().refunds.list({ charge: chargeId, limit: 100 })) await registerRefund(db, refund);
}

// --- Daily safety net -------------------------------------------------------

/** One that fails must not hold up the others, but the daily job still has to report it. */
async function eachOf<T>(items: AsyncIterable<T>, run: (item: T) => Promise<void>): Promise<number> {
  let seen = 0;
  const errors: unknown[] = [];
  for await (const item of items) {
    seen += 1;
    await run(item).catch((error: unknown) => errors.push(error));
  }
  if (errors.length > 0) throw errors[0];
  return seen;
}

const enabledSince = async (db: Db): Promise<Date | null> => {
  if (!(await loadSettings(db))["sales.shop_number"]) return null;
  const [row] = await db.select({ at: platformSettings.updatedAt }).from(platformSettings).where(eq(platformSettings.key, "sales.shop_number")).limit(1);
  return row?.at ?? null;
};

export async function recoverSales(db: Database): Promise<number> {
  const since = await enabledSince(db);
  if (!since) return 0;
  const from = Math.floor(Math.max(since.getTime(), Date.now() - 7 * DAY) / 1000);
  return eachOf(getStripe().events.list({ type: "invoice.paid", created: { gte: from }, limit: 100 }), async (event) => {
    if (event.type === "invoice.paid" && event.data.object.id) await registerSale(db, event.data.object.id);
  });
}

/** Banks can return a refund weeks later, so recent ones are read again. */
export async function recheckRefunds(db: Database): Promise<number> {
  if (!(await enabledSince(db))) return 0;
  return eachOf(getStripe().refunds.list({ created: { gte: Math.floor((Date.now() - 35 * DAY) / 1000) }, limit: 100 }), (refund) => registerRefund(db, refund));
}

// --- The monthly file for НАП ------------------------------------------------

async function monthRecords(db: Db, month: string): Promise<{ sold: Sale[]; refunds: OrderRefund[] }> {
  const { from, to } = monthBounds(month);
  const [sold, refunds] = await Promise.all([
    db.select().from(sales).where(and(gte(sales.paidAt, from), lt(sales.paidAt, to))).orderBy(asc(sales.documentNumber)),
    db.select({ orderNumber: sales.orderNumber, amount: saleRefunds.amount, refundedAt: saleRefunds.refundedAt }).from(saleRefunds).innerJoin(sales, eq(sales.id, saleRefunds.saleId))
      .where(and(gte(saleRefunds.refundedAt, from), lt(saleRefunds.refundedAt, to), isNull(saleRefunds.failedAt))).orderBy(asc(saleRefunds.refundedAt)),
  ]);
  return { sold, refunds };
}

const latestAuditFile = async (db: Db, month: string) =>
  (await db.select().from(auditFiles).where(eq(auditFiles.month, month)).orderBy(desc(auditFiles.version)).limit(1))[0];

/** Prepares last month's file, and a new version when something in that month has changed since. */
export async function prepareAuditFile(db: Database, now = new Date()): Promise<number> {
  const { "sales.shop_number": shopNumber } = await loadSettings(db);
  if (!shopNumber) return 0;
  const month = shiftMonth(sofia(now).month, -1);
  return db.transaction(async (tx) => {
    await lock(tx, `audit file ${month}`);
    const { sold, refunds } = await monthRecords(tx, month);
    if (sold.length === 0) return 0;
    const build = (createdOn: string) => auditXml({ month, uic: currentSeller().uic, shopNumber, domain: new URL(siteUrl()).hostname, createdOn, sales: sold, refunds });
    const latest = await latestAuditFile(tx, month);
    const unchanged = latest && fingerprint(build(sofia(latest.createdAt).date)) === latest.sha256;
    if (unchanged && latest.emailedAt) return 0;
    const file = unchanged ? latest : await addVersion(build(sofia(now).date), (latest?.version ?? 0) + 1);
    const to = process.env.TEAM_EMAIL;
    if (!to) return 1;
    const sent = await sendMail({
      to, subject: mailText("auditFile.subject", { month, version: file.version }),
      body: mailText("auditFile.body", { month, deadline: `${shiftMonth(month, 1)}-15`, sales: file.saleCount, total: formatPrice(file.saleTotal), refunds: formatPrice(file.refundTotal) }) + (sold.every((sale) => sale.livemode) ? "" : `\n\n${mailText("auditFile.test")}`),
      action: { label: mailText("auditFile.action"), url: `${siteUrl()}/admin/sales` },
      attachments: [{ filename: auditFileName(month), content: await readKept(file), contentType: "application/xml" }],
    });
    if (sent) await tx.update(auditFiles).set({ emailedAt: new Date() }).where(eq(auditFiles.id, file.id));
    return 1;

    async function addVersion(xml: Buffer, version: number) {
      const [row] = await tx.insert(auditFiles).values({
        month, version, ...(await keep(`audit/${month}-${version}-${fingerprint(xml).slice(0, 12)}.xml`, xml)), createdAt: now,
        saleCount: sold.length, saleTotal: sold.reduce((total, sale) => total + sale.amount, 0), refundTotal: refunds.reduce((total, refund) => total + refund.amount, 0),
      }).returning();
      return row!;
    }
  });
}

const auditFileName = (month: string) => `dec_audit_${month}.xml`;

// --- Reading ----------------------------------------------------------------

export async function openSaleDocument(db: Db, actor: Actor, saleId: string): Promise<{ name: string; data: Buffer }> {
  const [row] = await db.select({ sale: sales, document: saleDocuments }).from(sales).innerJoin(saleDocuments, eq(saleDocuments.saleId, sales.id)).where(eq(sales.id, saleId)).limit(1);
  if (!row || !((row.sale.userId === actor.userId && !actor.isMinor) || canStaff(actor, "billing"))) throw new DomainError("not_found");
  return { name: fileName(row.sale), data: await readKept(row.document) };
}

export async function openAuditFile(db: Db, actor: Actor, month: string): Promise<{ name: string; data: Buffer }> {
  if (!canStaff(actor, "billing")) throw new DomainError("not_found");
  const file = await latestAuditFile(db, month);
  if (!file) throw new DomainError("not_found");
  return { name: auditFileName(month), data: await readKept(file) };
}

/** Sale ids by Stripe invoice, for the member's own list of receipts. */
export async function documentsOf(db: Db, userId: string): Promise<Map<string, string>> {
  const rows = await db.select({ id: sales.id, invoice: sales.stripeInvoiceId }).from(sales).innerJoin(saleDocuments, eq(saleDocuments.saleId, sales.id)).where(eq(sales.userId, userId));
  return new Map(rows.map((row) => [row.invoice, row.id]));
}

export const SALES_PAGE_SIZE = 50;
export async function salesOverview(db: Db, page: number) {
  const monthOf = (column: typeof sales.paidAt | typeof saleRefunds.refundedAt) => sql<string>`to_char(${column} at time zone 'Europe/Sofia', 'YYYY-MM')`;
  const [rows, [total], sold, returned, files, exceptions] = await Promise.all([
    db.select({ sale: sales, emailedAt: saleDocuments.emailedAt, storedAt: saleDocuments.createdAt }).from(sales).leftJoin(saleDocuments, eq(saleDocuments.saleId, sales.id))
      .orderBy(desc(sales.documentNumber)).limit(SALES_PAGE_SIZE).offset((page - 1) * SALES_PAGE_SIZE),
    db.select({ n: count() }).from(sales),
    db.select({ month: monthOf(sales.paidAt), count: count(), amount: sum(sales.amount).mapWith(Number) }).from(sales).groupBy(sql`1`),
    db.select({ month: monthOf(saleRefunds.refundedAt), amount: sum(saleRefunds.amount).mapWith(Number) }).from(saleRefunds).where(isNull(saleRefunds.failedAt)).groupBy(sql`1`),
    db.select({ month: auditFiles.month, version: max(auditFiles.version), preparedAt: max(auditFiles.createdAt) }).from(auditFiles).groupBy(auditFiles.month),
    db.select().from(saleExceptions).orderBy(desc(saleExceptions.paidAt)).limit(50),
  ]);
  const months = [...new Set([...sold, ...returned].map((row) => row.month))].sort().reverse().map((month) => ({
    month, count: sold.find((row) => row.month === month)?.count ?? 0, amount: sold.find((row) => row.month === month)?.amount ?? 0,
    refunded: returned.find((row) => row.month === month)?.amount ?? 0, file: files.find((row) => row.month === month) ?? null,
  }));
  return { rows, total: total?.n ?? 0, months, exceptions };
}
