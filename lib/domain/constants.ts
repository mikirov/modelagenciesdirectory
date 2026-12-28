/** Shared vocabulary. Safe to import anywhere, including client components. */

export const MEMBER_ROLES = [
  "freelance_model", "represented_model", "mother_agency", "photographer", "brand_client",
] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];
/** Historical database values kept only so old rows can still be read. */
export const LEGACY_MEMBER_ROLES = [...MEMBER_ROLES, "local_agency"] as const;
export type LegacyMemberRole = (typeof LEGACY_MEMBER_ROLES)[number];

export const MODEL_ROLES: readonly MemberRole[] = ["freelance_model", "represented_model"];
export const AGENCY_ROLES: readonly MemberRole[] = ["mother_agency"];

export const APPLICATION_TYPES = [
  { key: "model", roles: ["freelance_model", "represented_model"] },
  { key: "agency", roles: ["mother_agency"] },
  { key: "photographer", roles: ["photographer"] },
  { key: "brand", roles: ["brand_client"] },
] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number]["key"];
export const APPLICATION_PATHS: readonly string[] = ["/apply", ...MEMBER_ROLES.map((role) => `/apply/${role}`)];

export const STAFF_ROLES = [
  "super_admin", "membership_reviewer", "verification_reviewer", "content_moderator", "case_reviewer", "billing_admin",
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const APPLICATION_STATUSES = [
  "draft", "awaiting_guardian", "submitted", "under_review", "info_requested", "approved", "rejected", "withdrawn",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ["pending", "active", "past_due", "cancelled", "expired", "refunded"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

/** Each role has one subscription product. */
export const PRODUCTS = [
  "freelance_model", "represented_model", "mother_agency", "photographer", "brand_client",
] as const;
export type Product = (typeof PRODUCTS)[number];
/** Historical product retained for old memberships. */
export const LEGACY_PRODUCTS = [...PRODUCTS, "verified_agency"] as const;
export type LegacyProduct = (typeof LEGACY_PRODUCTS)[number];

/** Consumers have to ask for the service to start within the 14 days (ЗЗП, Article 49(9)). Agencies subscribe for their trade. */
export const needsStartRequest = (product: Product): boolean => product !== "mother_agency";

export const ROLE_PRODUCT: Record<MemberRole, Product> = {
  freelance_model: "freelance_model",
  represented_model: "represented_model",
  mother_agency: "mother_agency",
  photographer: "photographer",
  brand_client: "brand_client",
};

/**
 * Monthly prices in euro cents. null means not confirmed: checkout stays closed
 * and no price is shown. Administrators can change these in settings.
 */
export const DEFAULT_PRICES: Record<Product, number | null> = {
  freelance_model: 1200,
  represented_model: 1200,
  mother_agency: 1200,
  photographer: 1440,
  brand_client: 1440,
};

/** Fixed Stripe lookup keys, created by `bun run stripe:setup`. */
export const lookupKey = (product: Product) => `mad_${product}_monthly`;

export const REVIEW_TARGET_TYPES = ["agency", "model", "photographer", "brand"] as const;
export type ReviewTargetType = (typeof REVIEW_TARGET_TYPES)[number];

export const AGENCY_DIMENSIONS = [
  "financial_transparency", "payment_reliability", "booking_opportunities", "management", "communication",
  "accommodation", "transportation", "contract_transparency", "overall_experience",
] as const;
export type AgencyDimension = (typeof AGENCY_DIMENSIONS)[number];

export const AGENCY_YES_NO_QUESTIONS = [
  "informed_rate", "commissions_communicated", "deductions_explained", "paid_agreed_amount", "paid_on_time",
  "unexpected_expenses", "accommodation_charges", "website_charge", "written_confirmations",
  "cancellations_communicated", "treated_professionally", "respected_terms",
] as const;
export type AgencyYesNoQuestion = (typeof AGENCY_YES_NO_QUESTIONS)[number];

/** Professional conduct only. Appearance, body and lifestyle are never rated. */
export const MODEL_DIMENSIONS = [
  "professionalism", "punctuality", "communication", "reliability", "work_ethic", "attitude", "adaptability",
  "preparation", "contractual_compliance", "overall_experience",
] as const;
export type ModelDimension = (typeof MODEL_DIMENSIONS)[number];

export const PHOTOGRAPHER_DIMENSIONS = [
  "professionalism", "communication", "punctuality", "respect", "working_environment", "creative_direction",
  "image_quality", "image_delivery", "contract_transparency", "overall_experience",
] as const;

export const BRAND_DIMENSIONS = [
  "professionalism", "communication", "punctuality", "payment_reliability", "financial_transparency",
  "organisation", "respect", "working_conditions", "contractual_compliance", "overall_experience",
] as const;

export const DIMENSIONS_BY_TARGET: Record<ReviewTargetType, readonly string[]> = {
  agency: AGENCY_DIMENSIONS, model: MODEL_DIMENSIONS, photographer: PHOTOGRAPHER_DIMENSIONS, brand: BRAND_DIMENSIONS,
};

export const ALL_DIMENSIONS = [...new Set(Object.values(DIMENSIONS_BY_TARGET).flat())] as [string, ...string[]];

export const REVIEW_STATUSES = [
  "draft", "awaiting_guardian", "submitted", "right_of_reply", "published", "disputed", "restricted", "rejected", "removed", "withdrawn",
] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/**
 * Reviews that count towards public averages. A disputed review keeps counting
 * until it is decided, so a dispute alone cannot remove criticism.
 */
export const COUNTED_REVIEW_STATUSES: readonly ReviewStatus[] = ["published", "disputed"];

export const RELATIONSHIP_KINDS = ["representation", "placement", "booking", "photoshoot", "campaign", "other"] as const;
export type RelationshipKind = (typeof RELATIONSHIP_KINDS)[number];

export const DECISION_STATUSES = ["awaiting_guardian", "pending", "info_requested", "verified", "rejected"] as const;
export type DecisionStatus = (typeof DECISION_STATUSES)[number];

export const REPORT_STATUSES = [
  "draft", "awaiting_guardian", "submitted", "under_review", "verified", "disputed", "rejected", "amended",
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const JOB_CATEGORIES = [
  "fashion", "commercial", "editorial", "ecommerce", "beauty", "runway", "lookbook", "advertising", "other",
] as const;
export type JobCategory = (typeof JOB_CATEGORIES)[number];

export const INVOICE_STATUSES = ["not_invoiced", "invoiced", "partly_paid", "paid"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const DEDUCTION_CATEGORIES = [
  "agency_commission", "partner_commission", "accommodation", "composite_cards", "website_fees", "pocket_money", "transport", "other",
] as const;
export type DeductionCategory = (typeof DEDUCTION_CATEGORIES)[number];

export const MARKETS = ["fashion", "commercial", "editorial", "ecommerce", "beauty", "runway", "lookbook", "advertising"] as const;

export const FILE_PURPOSES = [
  "identity", "business", "professional_proof", "guardian", "relationship", "review", "dispute", "financial", "campaign", "claim",
  "agency_logo", "profile_image",
] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];
export const IMAGE_PURPOSES: readonly FilePurpose[] = ["agency_logo", "profile_image"];

export const POLICY_SLUGS = [
  "terms", "privacy", "cookies", "subscriptions", "reviews", "conduct", "child-safety", "data-requests",
] as const;
export type PolicySlug = (typeof POLICY_SLUGS)[number];

export const CONSENT_TYPES = ["account", "data_processing", "profile_visibility", "financial_reports", "reviews"] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];
/** Without these the minor's account cannot exist. The rest are the guardian's choice. */
export const REQUIRED_CONSENTS: readonly ConsentType[] = ["account", "data_processing"];

export const ADULT_AGE = 18;

/**
 * Accounts that were deleted on request keep a neutral address under this name.
 * ".invalid" is reserved, so no message can ever be delivered there.
 */
export const ERASED_DOMAIN = "erased.invalid";
export const isErased = (email: string) => email.endsWith(`@${ERASED_DOMAIN}`);

export const DATA_REQUEST_KINDS = ["correction", "deletion", "restriction"] as const;
export const SUPPORT_TOPICS = ["account", "application", "membership", "reviews", "reports", "privacy", "safety", "other"] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];
export const QUEUE_STATUSES = ["open", "in_progress", "closed"] as const;
