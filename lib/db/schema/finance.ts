import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, jsonb, numeric, pgTable, smallint, text, timestamp, unique, uuid, char } from "drizzle-orm/pg-core";
import * as e from "./enums";
import { users } from "./accounts";
import { agencyProfiles, modelProfiles } from "./profiles";
import { files } from "./platform";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();
/** Three decimals because some ISO 4217 currencies use them. Read as strings, never floats. */
const money = (name: string) => numeric(name, { precision: 15, scale: 3 });

export const bookingRecords = pgTable("booking_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id),
  agencyId: uuid("agency_id").references(() => agencyProfiles.id),
  reference: text("reference").notNull(),
  category: e.jobCategory("category").notNull(),
  country: text("country").notNull(),
  city: text("city").notNull(),
  startsOn: date("starts_on", { mode: "string" }).notNull(),
  endsOn: date("ends_on", { mode: "string" }).notNull(),
  createdAt: createdAt(),
}, (t) => [
  check("booking_dates_ordered", sql`${t.endsOn} >= ${t.startsOn}`),
  index("booking_records_user_idx").on(t.userId),
]);

export const financialReports = pgTable("financial_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id),
  bookingId: uuid("booking_id").notNull().references(() => bookingRecords.id),
  currency: char("currency", { length: 3 }).notNull(),
  grossAmount: money("gross_amount").notNull(),
  invoiceStatus: e.invoiceStatus("invoice_status").notNull(),
  invoicedAmount: money("invoiced_amount").notNull().default("0"),
  invoicedOn: date("invoiced_on", { mode: "string" }),
  receivedAmount: money("received_amount").notNull().default("0"),
  receivedOn: date("received_on", { mode: "string" }),
  outstandingAmount: money("outstanding_amount").notNull().default("0"),
  dueOn: date("due_on", { mode: "string" }),
  deductionsAmount: money("deductions_amount").notNull().default("0"),
  netAmount: money("net_amount").notNull(),
  status: e.reportStatus("status").notNull().default("draft"),
  version: integer("version").notNull().default(1),
  reason: text("reason"),
  disputeStatement: text("dispute_statement"),
  submittedAt: at("submitted_at"),
  decidedBy: text("decided_by").references(() => users.id),
  decidedAt: at("decided_at"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [
  check("report_not_negative", sql`least(${t.grossAmount}, ${t.invoicedAmount}, ${t.receivedAmount}, ${t.outstandingAmount}, ${t.deductionsAmount}) >= 0`),
  check("report_outstanding_exact", sql`${t.outstandingAmount} = ${t.invoicedAmount} - ${t.receivedAmount}`),
  check("report_net_exact", sql`${t.netAmount} = ${t.grossAmount} - ${t.deductionsAmount}`),
  check("report_currency_code", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  index("financial_reports_user_idx").on(t.userId, t.status),
  index("financial_reports_status_idx").on(t.status, t.submittedAt),
]);

export const financialReportItems = pgTable("financial_report_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  reportId: uuid("report_id").notNull().references(() => financialReports.id, { onDelete: "cascade" }),
  category: e.deductionCategory("category").notNull(),
  amount: money("amount").notNull(),
  responsibleParty: text("responsible_party").notNull(),
  note: text("note"),
}, (t) => [check("item_positive", sql`${t.amount} > 0`), index("financial_report_items_report_idx").on(t.reportId)]);

/** Money actually received, one row per payment. */
export const financialTransactions = pgTable("financial_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  reportId: uuid("report_id").notNull().references(() => financialReports.id, { onDelete: "cascade" }),
  amount: money("amount").notNull(),
  receivedOn: date("received_on", { mode: "string" }).notNull(),
}, (t) => [check("transaction_positive", sql`${t.amount} > 0`), index("financial_transactions_report_idx").on(t.reportId)]);

/** Append-only. Every submitted version is kept exactly as it was sent. */
export const financialReportVersions = pgTable("financial_report_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  reportId: uuid("report_id").notNull().references(() => financialReports.id),
  version: integer("version").notNull(),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
  reason: text("reason"),
  createdBy: text("created_by").notNull(),
  createdAt: createdAt(),
}, (t) => [unique("financial_report_version_unique").on(t.reportId, t.version)]);

export const financialEvidence = pgTable("financial_evidence", {
  id: uuid("id").primaryKey().defaultRandom(),
  reportId: uuid("report_id").notNull().references(() => financialReports.id, { onDelete: "cascade" }),
  fileId: uuid("file_id").notNull().references(() => files.id),
  createdAt: createdAt(),
}, (t) => [index("financial_evidence_report_idx").on(t.reportId), index("financial_evidence_file_idx").on(t.fileId)]);

export const campaignRecords = pgTable("campaign_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  modelId: uuid("model_id").notNull().references(() => modelProfiles.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  category: e.jobCategory("category").notNull(),
  year: smallint("year").notNull(),
  status: e.decisionStatus("status").notNull().default("pending"),
  evidenceFileId: uuid("evidence_file_id").references(() => files.id),
  reason: text("reason"),
  decidedBy: text("decided_by").references(() => users.id),
  decidedAt: at("decided_at"),
  createdAt: createdAt(),
}, (t) => [index("campaign_records_model_idx").on(t.modelId), index("campaign_records_status_idx").on(t.status)]);

/** A brand name is shown only when the work is proven and naming it is permitted. */
export const brandAssociations = pgTable("brand_associations", {
  campaignId: uuid("campaign_id").primaryKey().references(() => campaignRecords.id, { onDelete: "cascade" }),
  brandName: text("brand_name").notNull(),
  permissionConfirmed: boolean("permission_confirmed").notNull().default(false),
});
