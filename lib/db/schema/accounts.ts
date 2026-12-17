import { sql } from "drizzle-orm";
import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid, date } from "drizzle-orm/pg-core";
import * as e from "./enums";
import { agencyProfiles } from "./profiles";
import { files } from "./platform";

export const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
export const createdAt = () => at("created_at").notNull().defaultNow();

// --- Managed by Better Auth -------------------------------------------------
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
  twoFactorEnabled: boolean("two_factor_enabled").default(false),
  // Ours: not writable through the auth API.
  suspendedAt: at("suspended_at"),
  timeZone: text("time_zone").notNull().default("UTC"),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  expiresAt: at("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  secondFactorVerifiedAt: at("second_factor_verified_at"),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

export const accounts = pgTable("accounts", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: at("access_token_expires_at"),
  refreshTokenExpiresAt: at("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("accounts_user_idx").on(t.userId)]);

export const verifications = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: at("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("verifications_identifier_idx").on(t.identifier)]);

export const twoFactors = pgTable("two_factors", {
  id: text("id").primaryKey(),
  secret: text("secret").notNull(),
  backupCodes: text("backup_codes").notNull(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  verified: boolean("verified").default(true),
  failedVerificationCount: integer("failed_verification_count").default(0),
  lockedUntil: at("locked_until"),
}, (t) => [index("two_factors_user_idx").on(t.userId)]);

export const passkeys = pgTable("passkeys", {
  id: text("id").primaryKey(),
  name: text("name"),
  publicKey: text("public_key").notNull(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  credentialID: text("credential_id").notNull(),
  counter: integer("counter").notNull(),
  deviceType: text("device_type").notNull(),
  backedUp: boolean("backed_up").notNull(),
  transports: text("transports"),
  createdAt: createdAt(),
  aaguid: text("aaguid"),
}, (t) => [
  index("passkeys_user_idx").on(t.userId),
  unique("passkeys_credential_unique").on(t.credentialID),
]);

export const authRateLimits = pgTable("auth_rate_limits", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// --- Roles ------------------------------------------------------------------
/** Member roles exist only because a reviewer granted them. Never inferred. */
export const userRoles = pgTable("user_roles", {
  userId: text("user_id").notNull().references(() => users.id),
  role: e.memberRole("role").notNull(),
  grantedBy: text("granted_by").notNull(),
  grantedAt: at("granted_at").notNull().defaultNow(),
  revokedAt: at("revoked_at"),
}, (t) => [primaryKey({ columns: [t.userId, t.role] }), uniqueIndex("user_roles_one_active_idx").on(t.userId).where(sql`${t.revokedAt} is null`)]);

export const staffRoles = pgTable("staff_roles", {
  userId: text("user_id").notNull().references(() => users.id),
  role: e.staffRole("role").notNull(),
  grantedBy: text("granted_by").notNull(),
  grantedAt: at("granted_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.role] })]);

// --- Applications -----------------------------------------------------------
export const applications = pgTable("applications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id),
  role: e.memberRole("role").notNull(),
  status: e.applicationStatus("status").notNull().default("draft"),
  /** Private: shown only to the applicant, their guardian and reviewers. */
  dateOfBirth: date("date_of_birth", { mode: "string" }),
  answers: jsonb("answers").$type<Record<string, unknown>>().notNull().default({}),
  existingAgencyId: uuid("existing_agency_id").references(() => agencyProfiles.id),
  profileImageFileId: uuid("profile_image_file_id").references(() => files.id),
  assignedTo: text("assigned_to").references(() => users.id),
  submittedAt: at("submitted_at"),
  decidedAt: at("decided_at"),
  decidedBy: text("decided_by").references(() => users.id),
  decisionReason: text("decision_reason"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [
  unique("applications_user_role_unique").on(t.userId, t.role),
  index("applications_status_idx").on(t.status, t.submittedAt),
]);

export const applicationEvents = pgTable("application_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  applicationId: uuid("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  actorId: text("actor_id"),
  fromStatus: e.applicationStatus("from_status"),
  toStatus: e.applicationStatus("to_status").notNull(),
  /** Shown to the applicant. */
  message: text("message"),
  /** Shown only to staff. */
  internalNote: text("internal_note"),
  createdAt: createdAt(),
}, (t) => [index("application_events_application_idx").on(t.applicationId, t.createdAt)]);

// --- Guardians --------------------------------------------------------------
export const guardianRelationships = pgTable("guardian_relationships", {
  id: uuid("id").primaryKey().defaultRandom(),
  minorUserId: text("minor_user_id").notNull().references(() => users.id),
  guardianUserId: text("guardian_user_id").references(() => users.id),
  guardianName: text("guardian_name").notNull(),
  guardianEmail: text("guardian_email").notNull(),
  relationship: text("relationship").notNull(),
  status: e.guardianStatus("status").notNull().default("invited"),
  inviteTokenHash: text("invite_token_hash").unique(),
  inviteExpiresAt: at("invite_expires_at"),
  consentedAt: at("consented_at"),
  verifiedAt: at("verified_at"),
  verifiedBy: text("verified_by").references(() => users.id),
  withdrawnAt: at("withdrawn_at"),
  createdAt: createdAt(),
}, (t) => [
  index("guardian_relationships_minor_idx").on(t.minorUserId),
  index("guardian_relationships_guardian_idx").on(t.guardianUserId),
]);

/** Append-only consent history. Enforced by a trigger. */
export const guardianConsents = pgTable("guardian_consents", {
  id: uuid("id").primaryKey().defaultRandom(),
  guardianRelationshipId: uuid("guardian_relationship_id").notNull().references(() => guardianRelationships.id),
  type: e.consentType("type").notNull(),
  granted: boolean("granted").notNull(),
  recordedBy: text("recorded_by").notNull(),
  createdAt: createdAt(),
}, (t) => [index("guardian_consents_relationship_idx").on(t.guardianRelationshipId, t.type, t.createdAt)]);

export const guardianApprovals = pgTable("guardian_approvals", {
  id: uuid("id").primaryKey().defaultRandom(),
  guardianRelationshipId: uuid("guardian_relationship_id").notNull().references(() => guardianRelationships.id),
  subject: e.approvalSubject("subject").notNull(),
  subjectId: uuid("subject_id").notNull(),
  status: e.approvalStatus("status").notNull().default("pending"),
  note: text("note"),
  decidedAt: at("decided_at"),
  createdAt: createdAt(),
}, (t) => [index("guardian_approvals_relationship_idx").on(t.guardianRelationshipId, t.status)]);

export const consentRecords = pgTable("consent_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id),
  policySlug: text("policy_slug").notNull(),
  policyVersion: integer("policy_version").notNull(),
  granted: boolean("granted").notNull(),
  createdAt: createdAt(),
}, (t) => [index("consent_records_user_idx").on(t.userId)]);

export const dataRequests = pgTable("data_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id),
  kind: e.dataRequestKind("kind").notNull(),
  details: text("details"),
  status: e.queueStatus("status").notNull().default("open"),
  resolution: text("resolution"),
  handledBy: text("handled_by").references(() => users.id),
  closedAt: at("closed_at"),
  createdAt: createdAt(),
}, (t) => [index("data_requests_status_idx").on(t.status, t.createdAt)]);
