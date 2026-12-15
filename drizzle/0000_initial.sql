CREATE TYPE "public"."agency_kind" AS ENUM('mother', 'local');--> statement-breakpoint
CREATE TYPE "public"."appeal_outcome" AS ENUM('confirmed', 'overturned');--> statement-breakpoint
CREATE TYPE "public"."application_status" AS ENUM('draft', 'awaiting_guardian', 'submitted', 'under_review', 'info_requested', 'approved', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."approval_status" AS ENUM('pending', 'approved', 'declined');--> statement-breakpoint
CREATE TYPE "public"."approval_subject" AS ENUM('relationship', 'agency_review', 'financial_report');--> statement-breakpoint
CREATE TYPE "public"."case_status" AS ENUM('open', 'in_review', 'decided');--> statement-breakpoint
CREATE TYPE "public"."consent_type" AS ENUM('account', 'data_processing', 'profile_visibility', 'financial_reports', 'reviews');--> statement-breakpoint
CREATE TYPE "public"."data_request_kind" AS ENUM('export', 'correction', 'deletion', 'restriction');--> statement-breakpoint
CREATE TYPE "public"."decision_status" AS ENUM('awaiting_guardian', 'pending', 'info_requested', 'verified', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."deduction_category" AS ENUM('agency_commission', 'partner_commission', 'accommodation', 'composite_cards', 'website_fees', 'pocket_money', 'transport', 'other');--> statement-breakpoint
CREATE TYPE "public"."dispute_outcome" AS ENUM('upheld', 'amended', 'removed');--> statement-breakpoint
CREATE TYPE "public"."file_purpose" AS ENUM('identity', 'business', 'professional_proof', 'guardian', 'relationship', 'review', 'dispute', 'financial', 'campaign', 'claim', 'agency_logo', 'profile_image');--> statement-breakpoint
CREATE TYPE "public"."guardian_status" AS ENUM('invited', 'consented', 'verified', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."invoice_status" AS ENUM('not_invoiced', 'invoiced', 'partly_paid', 'paid');--> statement-breakpoint
CREATE TYPE "public"."job_category" AS ENUM('fashion', 'commercial', 'editorial', 'ecommerce', 'beauty', 'runway', 'lookbook', 'advertising', 'other');--> statement-breakpoint
CREATE TYPE "public"."member_role" AS ENUM('freelance_model', 'represented_model', 'mother_agency', 'local_agency', 'photographer', 'brand_client');--> statement-breakpoint
CREATE TYPE "public"."membership_status" AS ENUM('pending', 'active', 'past_due', 'cancelled', 'expired', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."policy_status" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TYPE "public"."product" AS ENUM('freelance_model', 'represented_model', 'mother_agency', 'verified_agency', 'photographer', 'brand_client');--> statement-breakpoint
CREATE TYPE "public"."profile_visibility" AS ENUM('private', 'members');--> statement-breakpoint
CREATE TYPE "public"."queue_status" AS ENUM('open', 'in_progress', 'closed');--> statement-breakpoint
CREATE TYPE "public"."relationship_kind" AS ENUM('representation', 'placement', 'booking', 'photoshoot', 'campaign', 'other');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('draft', 'awaiting_guardian', 'submitted', 'under_review', 'verified', 'disputed', 'rejected', 'amended');--> statement-breakpoint
CREATE TYPE "public"."response_status" AS ENUM('in_moderation', 'published', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."review_dimension" AS ENUM('financial_transparency', 'payment_reliability', 'booking_opportunities', 'management', 'communication', 'accommodation', 'contract_transparency', 'overall_experience', 'professionalism', 'punctuality', 'reliability', 'work_ethic', 'contractual_compliance');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('draft', 'awaiting_guardian', 'submitted', 'right_of_reply', 'published', 'disputed', 'restricted', 'rejected', 'removed', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."staff_role" AS ENUM('super_admin', 'membership_reviewer', 'verification_reviewer', 'content_moderator', 'case_reviewer', 'billing_admin');--> statement-breakpoint
CREATE TYPE "public"."verification_kind" AS ENUM('identity', 'business', 'guardian', 'role');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"actor_id" text,
	"from_status" "application_status",
	"to_status" "application_status" NOT NULL,
	"message" text,
	"internal_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"role" "member_role" NOT NULL,
	"status" "application_status" DEFAULT 'draft' NOT NULL,
	"date_of_birth" date,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"existing_agency_id" uuid,
	"assigned_to" text,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"decided_by" text,
	"decision_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "applications_user_role_unique" UNIQUE("user_id","role")
);
--> statement-breakpoint
CREATE TABLE "auth_rate_limits" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "auth_rate_limits_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "consent_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"policy_slug" text NOT NULL,
	"policy_version" integer NOT NULL,
	"granted" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"kind" "data_request_kind" NOT NULL,
	"details" text,
	"status" "queue_status" DEFAULT 'open' NOT NULL,
	"resolution" text,
	"handled_by" text,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guardian_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guardian_relationship_id" uuid NOT NULL,
	"subject" "approval_subject" NOT NULL,
	"subject_id" uuid NOT NULL,
	"status" "approval_status" DEFAULT 'pending' NOT NULL,
	"note" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guardian_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guardian_relationship_id" uuid NOT NULL,
	"type" "consent_type" NOT NULL,
	"granted" boolean NOT NULL,
	"recorded_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guardian_relationships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"minor_user_id" text NOT NULL,
	"guardian_user_id" text,
	"guardian_name" text NOT NULL,
	"guardian_email" text NOT NULL,
	"relationship" text NOT NULL,
	"status" "guardian_status" DEFAULT 'invited' NOT NULL,
	"invite_token_hash" text,
	"invite_expires_at" timestamp with time zone,
	"consented_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"verified_by" text,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guardian_relationships_invite_token_hash_unique" UNIQUE("invite_token_hash")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "staff_roles" (
	"user_id" text NOT NULL,
	"role" "staff_role" NOT NULL,
	"granted_by" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_roles_user_id_role_pk" PRIMARY KEY("user_id","role")
);
--> statement-breakpoint
CREATE TABLE "two_factors" (
	"id" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"user_id" text NOT NULL,
	"verified" boolean DEFAULT true,
	"failed_verification_count" integer DEFAULT 0,
	"locked_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"user_id" text NOT NULL,
	"role" "member_role" NOT NULL,
	"granted_by" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "user_roles_user_id_role_pk" PRIMARY KEY("user_id","role")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"two_factor_enabled" boolean DEFAULT false,
	"suspended_at" timestamp with time zone,
	"time_zone" text DEFAULT 'UTC' NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agency_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agency_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"position" text NOT NULL,
	"statement" text NOT NULL,
	"status" "decision_status" DEFAULT 'pending' NOT NULL,
	"reason" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agency_private" (
	"agency_id" uuid PRIMARY KEY NOT NULL,
	"legal_name" text,
	"registration_number" text,
	"contact_email" text,
	"contact_phone" text
);
--> statement-breakpoint
CREATE TABLE "agency_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"kind" "agency_kind" NOT NULL,
	"country" text NOT NULL,
	"city" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"markets" text[] DEFAULT '{}' NOT NULL,
	"website" text,
	"instagram" text,
	"logo_file_id" uuid,
	"offers_on_stay" boolean,
	"offers_direct_booking" boolean,
	"booking_model_verified_at" timestamp with time zone,
	"listed" boolean DEFAULT false NOT NULL,
	"claimed_at" timestamp with time zone,
	"business_verified_at" timestamp with time zone,
	"founder_affiliated" boolean DEFAULT false NOT NULL,
	"synthetic" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agency_profiles_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "agency_representatives" (
	"agency_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"position" text,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "agency_representatives_agency_id_user_id_pk" PRIMARY KEY("agency_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "agency_views" (
	"user_id" text NOT NULL,
	"agency_id" uuid NOT NULL,
	"viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agency_views_user_id_agency_id_pk" PRIMARY KEY("user_id","agency_id")
);
--> statement-breakpoint
CREATE TABLE "brand_client_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"company_name" text NOT NULL,
	"country" text NOT NULL,
	"website" text,
	"representative_name" text NOT NULL,
	"position" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_private" (
	"model_profile_id" uuid PRIMARY KEY NOT NULL,
	"date_of_birth" date NOT NULL,
	"legal_name" text
);
--> statement-breakpoint
CREATE TABLE "model_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"slug" text NOT NULL,
	"professional_name" text NOT NULL,
	"country" text NOT NULL,
	"city" text,
	"show_city" boolean DEFAULT false NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"experience" text DEFAULT '' NOT NULL,
	"portfolio_url" text,
	"instagram_url" text,
	"mother_agency_id" uuid,
	"profile_image_file_id" uuid,
	"visibility" "profile_visibility" DEFAULT 'private' NOT NULL,
	"synthetic" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_profiles_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "model_profiles_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "photographer_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"professional_name" text NOT NULL,
	"country" text NOT NULL,
	"city" text,
	"portfolio_url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_agencies" (
	"user_id" text NOT NULL,
	"agency_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_agencies_user_id_agency_id_pk" PRIMARY KEY("user_id","agency_id")
);
--> statement-breakpoint
CREATE TABLE "agency_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reviewer_id" text NOT NULL,
	"reviewer_role" "member_role" NOT NULL,
	"reviewer_agency_id" uuid,
	"agency_id" uuid NOT NULL,
	"relationship_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"status" "review_status" DEFAULT 'submitted' NOT NULL,
	"flags" text[] DEFAULT '{}' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"reply_deadline" timestamp with time zone,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agency_review_direction" CHECK ("agency_reviews"."reviewer_role" in ('represented_model', 'mother_agency')),
	CONSTRAINT "agency_review_not_own" CHECK ("agency_reviews"."reviewer_agency_id" is null or "agency_reviews"."reviewer_agency_id" <> "agency_reviews"."agency_id")
);
--> statement-breakpoint
CREATE TABLE "model_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reviewer_id" text NOT NULL,
	"reviewer_role" "member_role" NOT NULL,
	"reviewer_agency_id" uuid,
	"model_id" uuid NOT NULL,
	"relationship_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"status" "review_status" DEFAULT 'submitted' NOT NULL,
	"flags" text[] DEFAULT '{}' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"reply_deadline" timestamp with time zone,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_review_direction" CHECK ("model_reviews"."reviewer_role" in ('mother_agency', 'local_agency', 'photographer', 'brand_client'))
);
--> statement-breakpoint
CREATE TABLE "moderation_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agency_review_id" uuid,
	"model_review_id" uuid,
	"actor_id" text,
	"action" text NOT NULL,
	"from_status" "review_status",
	"to_status" "review_status",
	"message" text,
	"internal_note" text,
	"previous" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moderation_one_review" CHECK (num_nonnulls("moderation_events"."agency_review_id", "moderation_events"."model_review_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "professional_relationships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"role" "member_role" NOT NULL,
	"agency_id" uuid,
	"target_agency_id" uuid,
	"target_model_id" uuid,
	"kind" "relationship_kind" NOT NULL,
	"started_on" date NOT NULL,
	"ended_on" date,
	"description" text NOT NULL,
	"status" "decision_status" DEFAULT 'pending' NOT NULL,
	"reason" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "relationship_one_target" CHECK (num_nonnulls("professional_relationships"."target_agency_id", "professional_relationships"."target_model_id") = 1),
	CONSTRAINT "relationship_direction" CHECK (
    ("professional_relationships"."target_agency_id" is not null and "professional_relationships"."role" in ('represented_model', 'mother_agency'))
    or ("professional_relationships"."target_model_id" is not null and "professional_relationships"."role" in ('mother_agency', 'local_agency', 'photographer', 'brand_client'))),
	CONSTRAINT "relationship_not_own_agency" CHECK ("professional_relationships"."agency_id" is null or "professional_relationships"."target_agency_id" is null or "professional_relationships"."agency_id" <> "professional_relationships"."target_agency_id")
);
--> statement-breakpoint
CREATE TABLE "review_appeals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dispute_id" uuid NOT NULL,
	"opened_by" text NOT NULL,
	"grounds" text NOT NULL,
	"status" "case_status" DEFAULT 'open' NOT NULL,
	"outcome" "appeal_outcome",
	"rationale" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "one_appeal_per_member" UNIQUE("dispute_id","opened_by")
);
--> statement-breakpoint
CREATE TABLE "review_disputes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agency_review_id" uuid,
	"model_review_id" uuid,
	"opened_by" text NOT NULL,
	"reason" text NOT NULL,
	"statement" text NOT NULL,
	"status" "case_status" DEFAULT 'open' NOT NULL,
	"assigned_to" text,
	"outcome" "dispute_outcome",
	"rationale" text,
	"policy_basis" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dispute_one_review" CHECK (num_nonnulls("review_disputes"."agency_review_id", "review_disputes"."model_review_id") = 1),
	CONSTRAINT "dispute_decision_complete" CHECK ("review_disputes"."status" <> 'decided' or num_nonnulls("review_disputes"."outcome", "review_disputes"."rationale", "review_disputes"."policy_basis", "review_disputes"."decided_by") = 4)
);
--> statement-breakpoint
CREATE TABLE "review_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"file_id" uuid NOT NULL,
	"relationship_id" uuid,
	"agency_review_id" uuid,
	"model_review_id" uuid,
	"dispute_id" uuid,
	"appeal_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_one_subject" CHECK (num_nonnulls("review_evidence"."relationship_id", "review_evidence"."agency_review_id", "review_evidence"."model_review_id", "review_evidence"."dispute_id", "review_evidence"."appeal_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "review_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agency_review_id" uuid,
	"model_review_id" uuid,
	"author_id" text NOT NULL,
	"body" text NOT NULL,
	"status" "response_status" DEFAULT 'in_moderation' NOT NULL,
	"reason" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "response_one_review" CHECK (num_nonnulls("review_responses"."agency_review_id", "review_responses"."model_review_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "review_scores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agency_review_id" uuid,
	"model_review_id" uuid,
	"dimension" "review_dimension" NOT NULL,
	"score" smallint NOT NULL,
	CONSTRAINT "review_scores_agency_unique" UNIQUE("agency_review_id","dimension"),
	CONSTRAINT "review_scores_model_unique" UNIQUE("model_review_id","dimension"),
	CONSTRAINT "review_score_range" CHECK ("review_scores"."score" between 1 and 5),
	CONSTRAINT "review_score_dimension" CHECK (
    ("review_scores"."agency_review_id" is not null and "review_scores"."model_review_id" is null and "review_scores"."dimension" in ('financial_transparency', 'payment_reliability', 'booking_opportunities', 'management', 'communication', 'accommodation', 'contract_transparency', 'overall_experience'))
    or ("review_scores"."model_review_id" is not null and "review_scores"."agency_review_id" is null and "review_scores"."dimension" in ('professionalism', 'punctuality', 'communication', 'reliability', 'work_ethic', 'contractual_compliance')))
);
--> statement-breakpoint
CREATE TABLE "booking_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"agency_id" uuid,
	"reference" text NOT NULL,
	"category" "job_category" NOT NULL,
	"country" text NOT NULL,
	"city" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_dates_ordered" CHECK ("booking_records"."ends_on" >= "booking_records"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "brand_associations" (
	"campaign_id" uuid PRIMARY KEY NOT NULL,
	"brand_name" text NOT NULL,
	"permission_confirmed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaign_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model_id" uuid NOT NULL,
	"title" text NOT NULL,
	"category" "job_category" NOT NULL,
	"year" smallint NOT NULL,
	"status" "decision_status" DEFAULT 'pending' NOT NULL,
	"evidence_file_id" uuid,
	"reason" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "financial_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "financial_report_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"category" "deduction_category" NOT NULL,
	"amount" numeric(15, 3) NOT NULL,
	"responsible_party" text NOT NULL,
	"note" text,
	CONSTRAINT "item_positive" CHECK ("financial_report_items"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "financial_report_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"reason" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "financial_report_version_unique" UNIQUE("report_id","version")
);
--> statement-breakpoint
CREATE TABLE "financial_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"booking_id" uuid NOT NULL,
	"currency" char(3) NOT NULL,
	"gross_amount" numeric(15, 3) NOT NULL,
	"invoice_status" "invoice_status" NOT NULL,
	"invoiced_amount" numeric(15, 3) DEFAULT '0' NOT NULL,
	"invoiced_on" date,
	"received_amount" numeric(15, 3) DEFAULT '0' NOT NULL,
	"received_on" date,
	"outstanding_amount" numeric(15, 3) DEFAULT '0' NOT NULL,
	"due_on" date,
	"deductions_amount" numeric(15, 3) DEFAULT '0' NOT NULL,
	"net_amount" numeric(15, 3) NOT NULL,
	"status" "report_status" DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"reason" text,
	"dispute_statement" text,
	"submitted_at" timestamp with time zone,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_not_negative" CHECK (least("financial_reports"."gross_amount", "financial_reports"."invoiced_amount", "financial_reports"."received_amount", "financial_reports"."outstanding_amount", "financial_reports"."deductions_amount") >= 0),
	CONSTRAINT "report_outstanding_exact" CHECK ("financial_reports"."outstanding_amount" = "financial_reports"."invoiced_amount" - "financial_reports"."received_amount"),
	CONSTRAINT "report_net_exact" CHECK ("financial_reports"."net_amount" = "financial_reports"."gross_amount" - "financial_reports"."deductions_amount"),
	CONSTRAINT "report_currency_code" CHECK ("financial_reports"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "financial_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"amount" numeric(15, 3) NOT NULL,
	"received_on" date NOT NULL,
	CONSTRAINT "transaction_positive" CHECK ("financial_transactions"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "abuse_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_id" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"category" text NOT NULL,
	"body" text NOT NULL,
	"status" "queue_status" DEFAULT 'open' NOT NULL,
	"resolution" text,
	"handled_by" text,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_logs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"actor_id" text,
	"as_staff" boolean DEFAULT false NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"reason" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file_access_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"file_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"allowed" boolean NOT NULL,
	"basis" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"purpose" "file_purpose" NOT NULL,
	"original_name" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"key_id" text NOT NULL,
	"wrapped_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "files_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"product" "product" NOT NULL,
	"status" "membership_status" DEFAULT 'pending' NOT NULL,
	"current_period_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"past_due_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_user_product_unique" UNIQUE("user_id","product")
);
--> statement-breakpoint
CREATE TABLE "notification_templates" (
	"type" text PRIMARY KEY NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"href" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "policy_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"version" integer NOT NULL,
	"body" text NOT NULL,
	"status" "policy_status" DEFAULT 'draft' NOT NULL,
	"legally_reviewed" boolean DEFAULT false NOT NULL,
	"created_by" text NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "policy_versions_unique" UNIQUE("slug","version")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stripe_customers" (
	"user_id" text PRIMARY KEY NOT NULL,
	"customer_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stripe_customers_customer_id_unique" UNIQUE("customer_id")
);
--> statement-breakpoint
CREATE TABLE "stripe_events" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"processed_at" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"stripe_subscription_id" text NOT NULL,
	"stripe_status" text NOT NULL,
	"price_id" text NOT NULL,
	"unit_amount" integer NOT NULL,
	"currency" text NOT NULL,
	"current_period_end" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_records_stripe_subscription_id_unique" UNIQUE("stripe_subscription_id")
);
--> statement-breakpoint
CREATE TABLE "support_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"topic" text NOT NULL,
	"subject" text NOT NULL,
	"status" "queue_status" DEFAULT 'open' NOT NULL,
	"assigned_to" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "support_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"author_id" text NOT NULL,
	"from_staff" boolean NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"file_id" uuid NOT NULL,
	"application_id" uuid,
	"guardian_relationship_id" uuid,
	"claim_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "verification_kind" NOT NULL,
	"user_id" text NOT NULL,
	"application_id" uuid,
	"guardian_relationship_id" uuid,
	"status" "decision_status" DEFAULT 'pending' NOT NULL,
	"reason" text,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verification_per_application" UNIQUE("application_id","kind")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_existing_agency_id_agency_profiles_id_fk" FOREIGN KEY ("existing_agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_handled_by_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_approvals" ADD CONSTRAINT "guardian_approvals_guardian_relationship_id_guardian_relationships_id_fk" FOREIGN KEY ("guardian_relationship_id") REFERENCES "public"."guardian_relationships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_consents" ADD CONSTRAINT "guardian_consents_guardian_relationship_id_guardian_relationships_id_fk" FOREIGN KEY ("guardian_relationship_id") REFERENCES "public"."guardian_relationships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_relationships" ADD CONSTRAINT "guardian_relationships_minor_user_id_users_id_fk" FOREIGN KEY ("minor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_relationships" ADD CONSTRAINT "guardian_relationships_guardian_user_id_users_id_fk" FOREIGN KEY ("guardian_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guardian_relationships" ADD CONSTRAINT "guardian_relationships_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_roles" ADD CONSTRAINT "staff_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "two_factors" ADD CONSTRAINT "two_factors_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_claims" ADD CONSTRAINT "agency_claims_agency_id_agency_profiles_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_claims" ADD CONSTRAINT "agency_claims_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_claims" ADD CONSTRAINT "agency_claims_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_private" ADD CONSTRAINT "agency_private_agency_id_agency_profiles_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_profiles" ADD CONSTRAINT "agency_profiles_logo_file_id_files_id_fk" FOREIGN KEY ("logo_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_representatives" ADD CONSTRAINT "agency_representatives_agency_id_agency_profiles_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_representatives" ADD CONSTRAINT "agency_representatives_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_views" ADD CONSTRAINT "agency_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_views" ADD CONSTRAINT "agency_views_agency_id_agency_profiles_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_client_profiles" ADD CONSTRAINT "brand_client_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_private" ADD CONSTRAINT "model_private_model_profile_id_model_profiles_id_fk" FOREIGN KEY ("model_profile_id") REFERENCES "public"."model_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_profiles" ADD CONSTRAINT "model_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_profiles" ADD CONSTRAINT "model_profiles_mother_agency_id_agency_profiles_id_fk" FOREIGN KEY ("mother_agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_profiles" ADD CONSTRAINT "model_profiles_profile_image_file_id_files_id_fk" FOREIGN KEY ("profile_image_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photographer_profiles" ADD CONSTRAINT "photographer_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_agencies" ADD CONSTRAINT "saved_agencies_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_agencies" ADD CONSTRAINT "saved_agencies_agency_id_agency_profiles_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_reviews" ADD CONSTRAINT "agency_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_reviews" ADD CONSTRAINT "agency_reviews_reviewer_agency_id_agency_profiles_id_fk" FOREIGN KEY ("reviewer_agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_reviews" ADD CONSTRAINT "agency_reviews_agency_id_agency_profiles_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agency_reviews" ADD CONSTRAINT "agency_reviews_relationship_id_professional_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."professional_relationships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_reviews" ADD CONSTRAINT "model_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_reviews" ADD CONSTRAINT "model_reviews_reviewer_agency_id_agency_profiles_id_fk" FOREIGN KEY ("reviewer_agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_reviews" ADD CONSTRAINT "model_reviews_model_id_model_profiles_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."model_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_reviews" ADD CONSTRAINT "model_reviews_relationship_id_professional_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."professional_relationships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_events" ADD CONSTRAINT "moderation_events_agency_review_id_agency_reviews_id_fk" FOREIGN KEY ("agency_review_id") REFERENCES "public"."agency_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_events" ADD CONSTRAINT "moderation_events_model_review_id_model_reviews_id_fk" FOREIGN KEY ("model_review_id") REFERENCES "public"."model_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD CONSTRAINT "professional_relationships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD CONSTRAINT "professional_relationships_agency_id_agency_profiles_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD CONSTRAINT "professional_relationships_target_agency_id_agency_profiles_id_fk" FOREIGN KEY ("target_agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD CONSTRAINT "professional_relationships_target_model_id_model_profiles_id_fk" FOREIGN KEY ("target_model_id") REFERENCES "public"."model_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD CONSTRAINT "professional_relationships_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_appeals" ADD CONSTRAINT "review_appeals_dispute_id_review_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."review_disputes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_appeals" ADD CONSTRAINT "review_appeals_opened_by_users_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_appeals" ADD CONSTRAINT "review_appeals_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_disputes" ADD CONSTRAINT "review_disputes_agency_review_id_agency_reviews_id_fk" FOREIGN KEY ("agency_review_id") REFERENCES "public"."agency_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_disputes" ADD CONSTRAINT "review_disputes_model_review_id_model_reviews_id_fk" FOREIGN KEY ("model_review_id") REFERENCES "public"."model_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_disputes" ADD CONSTRAINT "review_disputes_opened_by_users_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_disputes" ADD CONSTRAINT "review_disputes_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_disputes" ADD CONSTRAINT "review_disputes_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD CONSTRAINT "review_evidence_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD CONSTRAINT "review_evidence_relationship_id_professional_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."professional_relationships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD CONSTRAINT "review_evidence_agency_review_id_agency_reviews_id_fk" FOREIGN KEY ("agency_review_id") REFERENCES "public"."agency_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD CONSTRAINT "review_evidence_model_review_id_model_reviews_id_fk" FOREIGN KEY ("model_review_id") REFERENCES "public"."model_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD CONSTRAINT "review_evidence_dispute_id_review_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."review_disputes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD CONSTRAINT "review_evidence_appeal_id_review_appeals_id_fk" FOREIGN KEY ("appeal_id") REFERENCES "public"."review_appeals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_responses" ADD CONSTRAINT "review_responses_agency_review_id_agency_reviews_id_fk" FOREIGN KEY ("agency_review_id") REFERENCES "public"."agency_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_responses" ADD CONSTRAINT "review_responses_model_review_id_model_reviews_id_fk" FOREIGN KEY ("model_review_id") REFERENCES "public"."model_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_responses" ADD CONSTRAINT "review_responses_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_responses" ADD CONSTRAINT "review_responses_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_scores" ADD CONSTRAINT "review_scores_agency_review_id_agency_reviews_id_fk" FOREIGN KEY ("agency_review_id") REFERENCES "public"."agency_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_scores" ADD CONSTRAINT "review_scores_model_review_id_model_reviews_id_fk" FOREIGN KEY ("model_review_id") REFERENCES "public"."model_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_records" ADD CONSTRAINT "booking_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_records" ADD CONSTRAINT "booking_records_agency_id_agency_profiles_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_associations" ADD CONSTRAINT "brand_associations_campaign_id_campaign_records_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaign_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_records" ADD CONSTRAINT "campaign_records_model_id_model_profiles_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."model_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_records" ADD CONSTRAINT "campaign_records_evidence_file_id_files_id_fk" FOREIGN KEY ("evidence_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_records" ADD CONSTRAINT "campaign_records_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_evidence" ADD CONSTRAINT "financial_evidence_report_id_financial_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."financial_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_evidence" ADD CONSTRAINT "financial_evidence_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_report_items" ADD CONSTRAINT "financial_report_items_report_id_financial_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."financial_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_report_versions" ADD CONSTRAINT "financial_report_versions_report_id_financial_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."financial_reports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_reports" ADD CONSTRAINT "financial_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_reports" ADD CONSTRAINT "financial_reports_booking_id_booking_records_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_reports" ADD CONSTRAINT "financial_reports_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_report_id_financial_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."financial_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "abuse_reports" ADD CONSTRAINT "abuse_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "abuse_reports" ADD CONSTRAINT "abuse_reports_handled_by_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_access_log" ADD CONSTRAINT "file_access_log_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stripe_customers" ADD CONSTRAINT "stripe_customers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_records" ADD CONSTRAINT "subscription_records_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_case_id_support_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."support_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_documents" ADD CONSTRAINT "verification_documents_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_documents" ADD CONSTRAINT "verification_documents_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_documents" ADD CONSTRAINT "verification_documents_guardian_relationship_id_guardian_relationships_id_fk" FOREIGN KEY ("guardian_relationship_id") REFERENCES "public"."guardian_relationships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_documents" ADD CONSTRAINT "verification_documents_claim_id_agency_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."agency_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_records" ADD CONSTRAINT "verification_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_records" ADD CONSTRAINT "verification_records_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_records" ADD CONSTRAINT "verification_records_guardian_relationship_id_guardian_relationships_id_fk" FOREIGN KEY ("guardian_relationship_id") REFERENCES "public"."guardian_relationships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_records" ADD CONSTRAINT "verification_records_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "application_events_application_idx" ON "application_events" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE INDEX "applications_status_idx" ON "applications" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "consent_records_user_idx" ON "consent_records" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "data_requests_status_idx" ON "data_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "guardian_approvals_relationship_idx" ON "guardian_approvals" USING btree ("guardian_relationship_id","status");--> statement-breakpoint
CREATE INDEX "guardian_consents_relationship_idx" ON "guardian_consents" USING btree ("guardian_relationship_id","type","created_at");--> statement-breakpoint
CREATE INDEX "guardian_relationships_minor_idx" ON "guardian_relationships" USING btree ("minor_user_id");--> statement-breakpoint
CREATE INDEX "guardian_relationships_guardian_idx" ON "guardian_relationships" USING btree ("guardian_user_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "two_factors_user_idx" ON "two_factors" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verifications_identifier_idx" ON "verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "agency_claims_status_idx" ON "agency_claims" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "agency_profiles_listed_name_idx" ON "agency_profiles" USING btree ("listed","name");--> statement-breakpoint
CREATE INDEX "agency_profiles_place_idx" ON "agency_profiles" USING btree ("listed","country","city");--> statement-breakpoint
CREATE INDEX "agency_representatives_user_idx" ON "agency_representatives" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "agency_views_agency_idx" ON "agency_views" USING btree ("agency_id","viewed_at");--> statement-breakpoint
CREATE INDEX "model_profiles_visibility_idx" ON "model_profiles" USING btree ("visibility","professional_name");--> statement-breakpoint
CREATE UNIQUE INDEX "agency_review_per_relationship" ON "agency_reviews" USING btree ("relationship_id") WHERE status not in ('withdrawn', 'rejected');--> statement-breakpoint
CREATE INDEX "agency_reviews_agency_idx" ON "agency_reviews" USING btree ("agency_id","status");--> statement-breakpoint
CREATE INDEX "agency_reviews_status_idx" ON "agency_reviews" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "agency_reviews_reviewer_idx" ON "agency_reviews" USING btree ("reviewer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "model_review_per_relationship" ON "model_reviews" USING btree ("relationship_id") WHERE status not in ('withdrawn', 'rejected');--> statement-breakpoint
CREATE INDEX "model_reviews_model_idx" ON "model_reviews" USING btree ("model_id","status");--> statement-breakpoint
CREATE INDEX "model_reviews_status_idx" ON "model_reviews" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "model_reviews_reviewer_idx" ON "model_reviews" USING btree ("reviewer_id");--> statement-breakpoint
CREATE INDEX "moderation_events_agency_idx" ON "moderation_events" USING btree ("agency_review_id","created_at");--> statement-breakpoint
CREATE INDEX "moderation_events_model_idx" ON "moderation_events" USING btree ("model_review_id","created_at");--> statement-breakpoint
CREATE INDEX "relationships_user_idx" ON "professional_relationships" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "relationships_status_idx" ON "professional_relationships" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "review_appeals_status_idx" ON "review_appeals" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "review_disputes_status_idx" ON "review_disputes" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "review_evidence_file_idx" ON "review_evidence" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "review_evidence_relationship_idx" ON "review_evidence" USING btree ("relationship_id");--> statement-breakpoint
CREATE UNIQUE INDEX "response_per_agency_review" ON "review_responses" USING btree ("agency_review_id") WHERE status <> 'rejected';--> statement-breakpoint
CREATE UNIQUE INDEX "response_per_model_review" ON "review_responses" USING btree ("model_review_id") WHERE status <> 'rejected';--> statement-breakpoint
CREATE INDEX "review_responses_status_idx" ON "review_responses" USING btree ("status");--> statement-breakpoint
CREATE INDEX "booking_records_user_idx" ON "booking_records" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "campaign_records_model_idx" ON "campaign_records" USING btree ("model_id");--> statement-breakpoint
CREATE INDEX "campaign_records_status_idx" ON "campaign_records" USING btree ("status");--> statement-breakpoint
CREATE INDEX "financial_evidence_report_idx" ON "financial_evidence" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX "financial_evidence_file_idx" ON "financial_evidence" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "financial_report_items_report_idx" ON "financial_report_items" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX "financial_reports_user_idx" ON "financial_reports" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "financial_reports_status_idx" ON "financial_reports" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "financial_transactions_report_idx" ON "financial_transactions" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX "abuse_reports_status_idx" ON "abuse_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_logs_created_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "file_access_log_file_idx" ON "file_access_log" USING btree ("file_id","created_at");--> statement-breakpoint
CREATE INDEX "files_owner_idx" ON "files" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "memberships_status_idx" ON "memberships" USING btree ("status");--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("user_id","read_at","created_at");--> statement-breakpoint
CREATE INDEX "rate_limits_reset_idx" ON "rate_limits" USING btree ("reset_at");--> statement-breakpoint
CREATE INDEX "subscription_records_membership_idx" ON "subscription_records" USING btree ("membership_id");--> statement-breakpoint
CREATE INDEX "support_cases_status_idx" ON "support_cases" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "support_cases_user_idx" ON "support_cases" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "support_messages_case_idx" ON "support_messages" USING btree ("case_id","created_at");--> statement-breakpoint
CREATE INDEX "verification_documents_file_idx" ON "verification_documents" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "verification_documents_application_idx" ON "verification_documents" USING btree ("application_id");--> statement-breakpoint
CREATE INDEX "verification_records_status_idx" ON "verification_records" USING btree ("status","created_at");