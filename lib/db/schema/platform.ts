import { bigint, boolean, date, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, unique, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import * as e from "./enums";
import { users, applications, guardianRelationships } from "./accounts";
import { freePasses } from "./free-passes";
import { agencyClaims } from "./profiles";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();

// --- Files ------------------------------------------------------------------
/** Metadata only. Bytes are encrypted in private storage under `storageKey`. */
export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull().references((): AnyPgColumn => users.id),
  purpose: e.filePurpose("purpose").notNull(),
  originalName: text("original_name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull(),
  storageKey: text("storage_key").notNull().unique(),
  keyId: text("key_id").notNull(),
  wrappedKey: text("wrapped_key").notNull(),
  createdAt: createdAt(),
  deletedAt: at("deleted_at"),
}, (t) => [index("files_owner_idx").on(t.ownerId)]);

export const fileAccessLog = pgTable("file_access_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  fileId: uuid("file_id").notNull().references(() => files.id),
  userId: text("user_id").notNull(),
  allowed: boolean("allowed").notNull(),
  basis: text("basis").notNull(),
  createdAt: createdAt(),
}, (t) => [index("file_access_log_file_idx").on(t.fileId, t.createdAt)]);

// --- Verification -----------------------------------------------------------
export const verificationRecords = pgTable("verification_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: e.verificationKind("kind").notNull(),
  userId: text("user_id").notNull().references((): AnyPgColumn => users.id),
  applicationId: uuid("application_id").references((): AnyPgColumn => applications.id),
  guardianRelationshipId: uuid("guardian_relationship_id").references((): AnyPgColumn => guardianRelationships.id),
  status: e.decisionStatus("status").notNull().default("pending"),
  reason: text("reason"),
  reviewedBy: text("reviewed_by").references((): AnyPgColumn => users.id),
  reviewedAt: at("reviewed_at"),
  createdAt: createdAt(),
}, (t) => [
  unique("verification_per_application").on(t.applicationId, t.kind),
  index("verification_records_status_idx").on(t.status, t.createdAt),
]);

export const verificationDocuments = pgTable("verification_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  fileId: uuid("file_id").notNull().references(() => files.id),
  applicationId: uuid("application_id").references((): AnyPgColumn => applications.id, { onDelete: "cascade" }),
  guardianRelationshipId: uuid("guardian_relationship_id").references((): AnyPgColumn => guardianRelationships.id),
  claimId: uuid("claim_id").references((): AnyPgColumn => agencyClaims.id),
  createdAt: createdAt(),
}, (t) => [
  index("verification_documents_file_idx").on(t.fileId),
  index("verification_documents_application_idx").on(t.applicationId),
]);

// --- Billing ----------------------------------------------------------------
export const stripeCustomers = pgTable("stripe_customers", {
  userId: text("user_id").primaryKey().references((): AnyPgColumn => users.id),
  customerId: text("customer_id").notNull().unique(),
  createdAt: createdAt(),
});

export const memberships = pgTable("memberships", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references((): AnyPgColumn => users.id),
  product: e.product("product").notNull(),
  status: e.membershipStatus("status").notNull().default("pending"),
  currentPeriodEnd: at("current_period_end"),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  pastDueSince: at("past_due_since"),
  /** Set while the membership comes from a free invitation instead of a Stripe subscription. */
  freePassId: uuid("free_pass_id").references(() => freePasses.id),
  /** Set while the membership is paid through a phone's app store. */
  store: text("store", { enum: ["app_store", "play_store"] }),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [unique("memberships_user_product_unique").on(t.userId, t.product), index("memberships_status_idx").on(t.status)]);

export const subscriptionRecords = pgTable("subscription_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  membershipId: uuid("membership_id").notNull().references(() => memberships.id),
  stripeSubscriptionId: text("stripe_subscription_id").notNull().unique(),
  stripeStatus: text("stripe_status").notNull(),
  priceId: text("price_id").notNull(),
  unitAmount: integer("unit_amount").notNull(),
  currency: text("currency").notNull(),
  currentPeriodEnd: at("current_period_end"),
  /** The Stripe promotion code the subscription started with. Kept after the discount has ended. */
  promotionCodeId: text("promotion_code_id"),
  /** Taken off unitAmount at the moment. Empty when the full price is paid. */
  discountPercent: doublePrecision("discount_percent"),
  /** Empty while there is a discount means it has no end. */
  discountEndsAt: at("discount_ends_at"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("subscription_records_membership_idx").on(t.membershipId), index("subscription_records_promotion_code_idx").on(t.promotionCodeId)]);

/**
 * Online withdrawals (EU consumer law, Article 11a of Directive 2011/83/EU).
 * Kept as received: what the person stated, and when. Staff then refund and end the membership.
 */
export const withdrawalRequests = pgTable("withdrawal_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Set when the statement came from a signed-in member or names an account's email address. */
  userId: text("user_id").references((): AnyPgColumn => users.id),
  name: text("name").notNull(),
  accountEmail: text("account_email").notNull(),
  product: e.product("product"),
  subscribedOn: date("subscribed_on", { mode: "string" }),
  /** Where the acknowledgment went. */
  confirmationEmail: text("confirmation_email").notNull(),
  acknowledgedAt: at("acknowledged_at"),
  handledAt: at("handled_at"),
  handledBy: text("handled_by").references((): AnyPgColumn => users.id),
  createdAt: createdAt(),
}, (t) => [index("withdrawal_requests_open_idx").on(t.handledAt, t.createdAt), index("withdrawal_requests_user_idx").on(t.userId)]);

/** Each webhook event is recorded once, which makes repeats harmless. */
export const stripeEvents = pgTable("stripe_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  processedAt: at("processed_at"),
  error: text("error"),
  createdAt: createdAt(),
});

// --- Communication ----------------------------------------------------------
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  params: jsonb("params").$type<Record<string, string>>().notNull().default({}),
  href: text("href").notNull(),
  readAt: at("read_at"),
  createdAt: createdAt(),
}, (t) => [index("notifications_user_idx").on(t.userId, t.readAt, t.createdAt)]);

export const supportCases = pgTable("support_cases", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references((): AnyPgColumn => users.id),
  topic: text("topic").notNull(),
  subject: text("subject").notNull(),
  status: e.queueStatus("status").notNull().default("open"),
  assignedTo: text("assigned_to").references((): AnyPgColumn => users.id),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("support_cases_status_idx").on(t.status, t.createdAt), index("support_cases_user_idx").on(t.userId)]);

export const supportMessages = pgTable("support_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  caseId: uuid("case_id").notNull().references(() => supportCases.id, { onDelete: "cascade" }),
  authorId: text("author_id").notNull(),
  fromStaff: boolean("from_staff").notNull(),
  body: text("body").notNull(),
  createdAt: createdAt(),
}, (t) => [index("support_messages_case_idx").on(t.caseId, t.createdAt)]);

export const abuseReports = pgTable("abuse_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  reporterId: text("reporter_id").notNull().references((): AnyPgColumn => users.id),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  category: text("category").notNull(),
  body: text("body").notNull(),
  status: e.queueStatus("status").notNull().default("open"),
  resolution: text("resolution"),
  handledBy: text("handled_by").references((): AnyPgColumn => users.id),
  closedAt: at("closed_at"),
  createdAt: createdAt(),
}, (t) => [index("abuse_reports_status_idx").on(t.status, t.createdAt)]);

// --- Governance -------------------------------------------------------------
/** Append-only. Updates and deletes are refused by a trigger. */
export const auditLogs = pgTable("audit_logs", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  actorId: text("actor_id"),
  asStaff: boolean("as_staff").notNull().default(false),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  reason: text("reason"),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (t) => [
  index("audit_logs_entity_idx").on(t.entityType, t.entityId),
  index("audit_logs_created_idx").on(t.createdAt),
  index("audit_logs_actor_idx").on(t.actorId, t.createdAt),
]);

export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const policyVersions = pgTable("policy_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull(),
  version: integer("version").notNull(),
  body: text("body").notNull(),
  status: e.policyStatus("status").notNull().default("draft"),
  legallyReviewed: boolean("legally_reviewed").notNull().default(false),
  createdBy: text("created_by").notNull(),
  publishedAt: at("published_at"),
  createdAt: createdAt(),
}, (t) => [unique("policy_versions_unique").on(t.slug, t.version)]);

export const notificationTemplates = pgTable("notification_templates", {
  type: text("type").primaryKey(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: at("reset_at").notNull(),
}, (t) => [index("rate_limits_reset_idx").on(t.resetAt)]);
