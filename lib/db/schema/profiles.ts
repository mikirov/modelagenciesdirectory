import { boolean, date, index, pgTable, primaryKey, text, timestamp, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import * as e from "./enums";
import { users } from "./accounts";
import { files } from "./platform";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();

/** Fields here may be shown to others. Private ones live in agency_private. */
export const agencyProfiles = pgTable("agency_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  kind: e.agencyKind("kind").notNull(),
  country: text("country").notNull(),
  city: text("city").notNull(),
  description: text("description").notNull().default(""),
  markets: text("markets").array().notNull().default([]),
  website: text("website"),
  instagram: text("instagram"),
  logoFileId: uuid("logo_file_id").references((): AnyPgColumn => files.id),
  offersOnStay: boolean("offers_on_stay"),
  offersDirectBooking: boolean("offers_direct_booking"),
  /** Booking arrangements are shown and filterable only once checked. */
  bookingModelVerifiedAt: at("booking_model_verified_at"),
  listed: boolean("listed").notNull().default(false),
  claimedAt: at("claimed_at"),
  businessVerifiedAt: at("business_verified_at"),
  /** VÈLISHE and its partners carry a visible conflict-of-interest disclosure. */
  founderAffiliated: boolean("founder_affiliated").notNull().default(false),
  synthetic: boolean("synthetic").notNull().default(false),
  archivedAt: at("archived_at"),
  claimable: boolean("claimable").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [
  index("agency_profiles_listed_name_idx").on(t.listed, t.name),
  index("agency_profiles_place_idx").on(t.listed, t.country, t.city),
]);

export const agencyPrivate = pgTable("agency_private", {
  agencyId: uuid("agency_id").primaryKey().references(() => agencyProfiles.id, { onDelete: "cascade" }),
  legalName: text("legal_name"),
  registrationNumber: text("registration_number"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
});

export const agencyRepresentatives = pgTable("agency_representatives", {
  agencyId: uuid("agency_id").notNull().references(() => agencyProfiles.id),
  userId: text("user_id").notNull().references((): AnyPgColumn => users.id),
  position: text("position"),
  verifiedAt: at("verified_at").notNull().defaultNow(),
  revokedAt: at("revoked_at"),
}, (t) => [primaryKey({ columns: [t.agencyId, t.userId] }), index("agency_representatives_user_idx").on(t.userId)]);

export const agencyClaims = pgTable("agency_claims", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyId: uuid("agency_id").notNull().references(() => agencyProfiles.id),
  userId: text("user_id").notNull().references((): AnyPgColumn => users.id),
  position: text("position").notNull(),
  statement: text("statement").notNull(),
  status: e.decisionStatus("status").notNull().default("pending"),
  reason: text("reason"),
  decidedBy: text("decided_by").references((): AnyPgColumn => users.id),
  decidedAt: at("decided_at"),
  createdAt: createdAt(),
}, (t) => [index("agency_claims_status_idx").on(t.status, t.createdAt)]);

export const modelProfiles = pgTable("model_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().unique().references((): AnyPgColumn => users.id),
  slug: text("slug").notNull().unique(),
  professionalName: text("professional_name").notNull(),
  country: text("country").notNull(),
  city: text("city"),
  /** City is hidden unless the member (or guardian) chooses to show it. */
  showCity: boolean("show_city").notNull().default(false),
  bio: text("bio").notNull().default(""),
  experience: text("experience").notNull().default(""),
  portfolioUrl: text("portfolio_url"),
  instagramUrl: text("instagram_url"),
  motherAgencyId: uuid("mother_agency_id").references(() => agencyProfiles.id),
  profileImageFileId: uuid("profile_image_file_id").references((): AnyPgColumn => files.id),
  visibility: e.profileVisibility("visibility").notNull().default("members"),
  /** Opt-out: a member who is visible to members is also listed in the public directory unless they switch this off. */
  publicListing: boolean("public_listing").notNull().default(true),
  synthetic: boolean("synthetic").notNull().default(false),
  archivedAt: at("archived_at"),
  claimable: boolean("claimable").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [index("model_profiles_visibility_idx").on(t.visibility, t.professionalName)]);

/** Never joined into a query that other members can see. */
export const modelPrivate = pgTable("model_private", {
  modelProfileId: uuid("model_profile_id").primaryKey().references(() => modelProfiles.id, { onDelete: "cascade" }),
  dateOfBirth: date("date_of_birth", { mode: "string" }).notNull(),
  legalName: text("legal_name"),
});

export const photographerProfiles = pgTable("photographer_profiles", {
  userId: text("user_id").primaryKey().references((): AnyPgColumn => users.id),
  professionalName: text("professional_name").notNull(),
  country: text("country").notNull(),
  city: text("city"),
  portfolioUrl: text("portfolio_url").notNull(),
  profileImageFileId: uuid("profile_image_file_id").references((): AnyPgColumn => files.id),
  visibility: e.profileVisibility("visibility").notNull().default("members"),
  /** Opt-out: a member who is visible to members is also listed in the public directory unless they switch this off. */
  publicListing: boolean("public_listing").notNull().default(true),
  archivedAt: at("archived_at"),
  claimable: boolean("claimable").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index("photographer_profiles_visibility_idx").on(t.visibility, t.professionalName)]);

export const brandClientProfiles = pgTable("brand_client_profiles", {
  userId: text("user_id").primaryKey().references((): AnyPgColumn => users.id),
  companyName: text("company_name").notNull(),
  country: text("country").notNull(),
  website: text("website"),
  representativeName: text("representative_name").notNull(),
  position: text("position").notNull(),
  profileImageFileId: uuid("profile_image_file_id").references((): AnyPgColumn => files.id),
  visibility: e.profileVisibility("visibility").notNull().default("members"),
  /** Opt-out: a member who is visible to members is also listed in the public directory unless they switch this off. */
  publicListing: boolean("public_listing").notNull().default(true),
  archivedAt: at("archived_at"),
  claimable: boolean("claimable").notNull().default(false),
  createdAt: createdAt(),
});

export const savedAgencies = pgTable("saved_agencies", {
  userId: text("user_id").notNull().references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  agencyId: uuid("agency_id").notNull().references(() => agencyProfiles.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.userId, t.agencyId] })]);

export const agencyViews = pgTable("agency_views", {
  userId: text("user_id").notNull().references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
  agencyId: uuid("agency_id").notNull().references(() => agencyProfiles.id, { onDelete: "cascade" }),
  viewedAt: at("viewed_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.agencyId] }), index("agency_views_agency_idx").on(t.agencyId, t.viewedAt)]);
