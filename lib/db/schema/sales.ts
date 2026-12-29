import { bigint, boolean, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import type { Product } from "@/lib/domain/constants";
import type { Seller } from "@/lib/sales/seller";
import { users } from "./accounts";
import * as e from "./enums";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();

/** One row for each card payment, append-only. Its document can be drawn again from this row alone. */
export const sales = pgTable("sales", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Without gaps, across the whole business (Ordinance Н-18, Article 52о(1)1). Shown with ten digits. */
  documentNumber: bigint("document_number", { mode: "number" }).notNull().unique(),
  orderNumber: text("order_number").notNull().unique(),
  shopNumber: text("shop_number").notNull(),
  stripeInvoiceId: text("stripe_invoice_id").notNull().unique(),
  chargeId: text("charge_id").notNull().unique(),
  userId: text("user_id").notNull().references(() => users.id),
  product: e.product("product").$type<Product>().notNull(),
  livemode: boolean("livemode").notNull(),
  buyerName: text("buyer_name").notNull(),
  seller: jsonb("seller").$type<Seller>().notNull(),
  /** In cents, VAT included. The list amount is before any discount. */
  listAmount: integer("list_amount").notNull(),
  amount: integer("amount").notNull(),
  vatRate: integer("vat_rate").notNull(),
  periodStart: at("period_start").notNull(),
  periodEnd: at("period_end").notNull(),
  paidAt: at("paid_at").notNull(),
  issuedAt: at("issued_at").notNull(),
}, (t) => [index("sales_paid_idx").on(t.paidAt), index("sales_user_idx").on(t.userId, t.paidAt)]);

const stored = () => ({
  storageKey: text("storage_key").notNull().unique(),
  keyId: text("key_id").notNull(),
  wrappedKey: text("wrapped_key").notNull(),
  sha256: text("sha256").notNull(),
});

export const saleDocuments = pgTable("sale_documents", {
  saleId: uuid("sale_id").primaryKey().references(() => sales.id),
  ...stored(),
  emailedAt: at("emailed_at"),
  createdAt: createdAt(),
});

export const saleRefunds = pgTable("sale_refunds", {
  id: uuid("id").primaryKey().defaultRandom(),
  saleId: uuid("sale_id").notNull().references(() => sales.id),
  stripeRefundId: text("stripe_refund_id").notNull().unique(),
  amount: integer("amount").notNull(),
  refundedAt: at("refunded_at").notNull(),
  /** The bank sent the money back, so nothing was refunded after all. */
  failedAt: at("failed_at"),
  emailedAt: at("emailed_at"),
  createdAt: createdAt(),
}, (t) => [index("sale_refunds_sale_idx").on(t.saleId), index("sale_refunds_refunded_idx").on(t.refundedAt)]);

/** Payments that a sale document cannot cover, for a person to handle. */
export const saleExceptions = pgTable("sale_exceptions", {
  stripeInvoiceId: text("stripe_invoice_id").primaryKey(),
  reason: text("reason", { enum: ["not_card", "amount", "currency", "tax"] }).notNull(),
  amount: integer("amount").notNull(),
  paidAt: at("paid_at").notNull(),
  createdAt: createdAt(),
});

/** Every version of a month's file that was prepared, the newest one being the one to send. */
export const auditFiles = pgTable("audit_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  month: text("month").notNull(),
  version: integer("version").notNull(),
  ...stored(),
  saleCount: integer("sale_count").notNull(),
  saleTotal: integer("sale_total").notNull(),
  refundTotal: integer("refund_total").notNull(),
  emailedAt: at("emailed_at"),
  createdAt: createdAt(),
}, (t) => [unique("audit_files_month_version").on(t.month, t.version)]);
