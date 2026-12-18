import type { MemberRole } from "@/lib/domain/constants";
import type { SettingKey } from "@/lib/domain/settings";

/**
 * Specification section 4.8, as data. This is the only place role permissions
 * are defined. Tests check every cell.
 */
export const CAPABILITIES = [
  "browse_directory", "read_agency_reviews", "save_and_compare", "browse_models", "browse_photographers", "browse_brands",
  "review_agency", "review_model", "review_photographer", "review_brand", "submit_report", "view_insights", "claim_agency",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * yes: allowed with an active membership.
 * relationship: also needs a verified relationship with the target.
 * approved: allowed as soon as the application is approved, without payment.
 * { setting }: closed until an administrator turns it on.
 */
export type Rule = "yes" | "no" | "relationship" | "approved" | { setting: SettingKey };

export const MATRIX: Record<Capability, Record<MemberRole, Rule>> = {
  browse_directory: {
    freelance_model: "yes", represented_model: "yes", mother_agency: "yes", photographer: "yes", brand_client: "yes",
  },
  read_agency_reviews: {
    freelance_model: "yes", represented_model: "yes", mother_agency: "yes", photographer: "yes", brand_client: "yes",
  },
  save_and_compare: {
    freelance_model: "yes", represented_model: "yes", mother_agency: "yes",
    photographer: { setting: "entitlements.photographer.browse" }, brand_client: { setting: "entitlements.brand_client.browse" },
  },
  browse_models: {
    freelance_model: "yes", represented_model: "yes", mother_agency: "yes", photographer: "yes", brand_client: "yes",
  },
  browse_photographers: {
    freelance_model: "yes", represented_model: "yes", mother_agency: "yes", photographer: "yes", brand_client: "yes",
  },
  browse_brands: {
    freelance_model: "yes", represented_model: "yes", mother_agency: "yes", photographer: "yes", brand_client: "yes",
  },
  review_agency: {
    freelance_model: "relationship", represented_model: "relationship", mother_agency: "relationship", photographer: "relationship", brand_client: "relationship",
  },
  review_model: {
    freelance_model: "relationship", represented_model: "relationship", mother_agency: "relationship", photographer: "relationship", brand_client: "relationship",
  },
  review_photographer: {
    freelance_model: "relationship", represented_model: "relationship", mother_agency: "relationship", photographer: "relationship", brand_client: "relationship",
  },
  review_brand: {
    freelance_model: "relationship", represented_model: "relationship", mother_agency: "relationship", photographer: "relationship", brand_client: "relationship",
  },
  submit_report: {
    freelance_model: "no", represented_model: "yes",
    mother_agency: { setting: "entitlements.mother_agency.reports" },
    photographer: "no", brand_client: "no",
  },
  view_insights: {
    freelance_model: "yes", represented_model: "yes", mother_agency: "yes", photographer: "no", brand_client: "no",
  },
  // Claiming is free: payment must never be needed to correct a basic listing.
  claim_agency: {
    freelance_model: "no", represented_model: "no", mother_agency: "approved", photographer: "no", brand_client: "no",
  },
};
