ALTER TYPE "public"."review_dimension" ADD VALUE 'transportation' BEFORE 'contract_transparency';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'attitude' BEFORE 'contractual_compliance';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'adaptability' BEFORE 'contractual_compliance';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'preparation' BEFORE 'contractual_compliance';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'respect';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'working_environment';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'creative_direction';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'image_quality';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'image_delivery';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'organisation';--> statement-breakpoint
ALTER TYPE "public"."review_dimension" ADD VALUE 'working_conditions';--> statement-breakpoint
CREATE TABLE "agency_review_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agency_review_id" uuid NOT NULL,
	"question" text NOT NULL,
	"answer" boolean NOT NULL,
	CONSTRAINT "agency_review_answer_unique" UNIQUE("agency_review_id","question"),
	CONSTRAINT "agency_review_answer_question" CHECK ("agency_review_answers"."question" in ('informed_rate', 'commissions_communicated', 'deductions_explained', 'paid_agreed_amount', 'paid_on_time', 'unexpected_expenses', 'accommodation_charges', 'website_charge', 'written_confirmations', 'cancellations_communicated', 'treated_professionally', 'respected_terms'))
);
--> statement-breakpoint
CREATE TABLE "brand_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reviewer_id" text NOT NULL,
	"reviewer_role" "member_role" NOT NULL,
	"reviewer_agency_id" uuid,
	"brand_id" text NOT NULL,
	"relationship_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"status" "review_status" DEFAULT 'submitted' NOT NULL,
	"flags" text[] DEFAULT '{}' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"reply_deadline" timestamp with time zone,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "photographer_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reviewer_id" text NOT NULL,
	"reviewer_role" "member_role" NOT NULL,
	"reviewer_agency_id" uuid,
	"photographer_id" text NOT NULL,
	"relationship_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"status" "review_status" DEFAULT 'submitted' NOT NULL,
	"flags" text[] DEFAULT '{}' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"reply_deadline" timestamp with time zone,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "relationship_contracts" (
	"relationship_id" uuid PRIMARY KEY NOT NULL,
	"earnings_amount" integer,
	"earnings_currency" text DEFAULT 'EUR' NOT NULL,
	"agency_percent" smallint,
	"model_percent" smallint,
	"expense_fairness" smallint,
	"website_charged" boolean,
	CONSTRAINT "contract_earnings_nonnegative" CHECK ("relationship_contracts"."earnings_amount" is null or "relationship_contracts"."earnings_amount" >= 0),
	CONSTRAINT "contract_agency_percent_range" CHECK ("relationship_contracts"."agency_percent" is null or "relationship_contracts"."agency_percent" between 0 and 100),
	CONSTRAINT "contract_model_percent_range" CHECK ("relationship_contracts"."model_percent" is null or "relationship_contracts"."model_percent" between 0 and 100),
	CONSTRAINT "contract_expense_fairness_range" CHECK ("relationship_contracts"."expense_fairness" is null or "relationship_contracts"."expense_fairness" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "agency_reviews" DROP CONSTRAINT "agency_review_direction";--> statement-breakpoint
ALTER TABLE "model_reviews" DROP CONSTRAINT "model_review_direction";--> statement-breakpoint
ALTER TABLE "moderation_events" DROP CONSTRAINT "moderation_one_review";--> statement-breakpoint
ALTER TABLE "professional_relationships" DROP CONSTRAINT "relationship_direction";--> statement-breakpoint
ALTER TABLE "professional_relationships" DROP CONSTRAINT "relationship_one_target";--> statement-breakpoint
ALTER TABLE "review_disputes" DROP CONSTRAINT "dispute_one_review";--> statement-breakpoint
ALTER TABLE "review_evidence" DROP CONSTRAINT "evidence_one_subject";--> statement-breakpoint
ALTER TABLE "review_responses" DROP CONSTRAINT "response_one_review";--> statement-breakpoint
ALTER TABLE "review_scores" DROP CONSTRAINT "review_score_dimension";--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "user_roles" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "agency_reviews" ALTER COLUMN "reviewer_role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "brand_reviews" ALTER COLUMN "reviewer_role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "model_reviews" ALTER COLUMN "reviewer_role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "photographer_reviews" ALTER COLUMN "reviewer_role" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "professional_relationships" ALTER COLUMN "role" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."member_role";--> statement-breakpoint
CREATE TYPE "public"."member_role" AS ENUM('freelance_model', 'represented_model', 'mother_agency', 'photographer', 'brand_client', 'local_agency');--> statement-breakpoint
ALTER TABLE "applications" ALTER COLUMN "role" SET DATA TYPE "public"."member_role" USING "role"::"public"."member_role";--> statement-breakpoint
ALTER TABLE "user_roles" ALTER COLUMN "role" SET DATA TYPE "public"."member_role" USING "role"::"public"."member_role";--> statement-breakpoint
ALTER TABLE "agency_reviews" ALTER COLUMN "reviewer_role" SET DATA TYPE "public"."member_role" USING "reviewer_role"::"public"."member_role";--> statement-breakpoint
ALTER TABLE "brand_reviews" ALTER COLUMN "reviewer_role" SET DATA TYPE "public"."member_role" USING "reviewer_role"::"public"."member_role";--> statement-breakpoint
ALTER TABLE "model_reviews" ALTER COLUMN "reviewer_role" SET DATA TYPE "public"."member_role" USING "reviewer_role"::"public"."member_role";--> statement-breakpoint
ALTER TABLE "photographer_reviews" ALTER COLUMN "reviewer_role" SET DATA TYPE "public"."member_role" USING "reviewer_role"::"public"."member_role";--> statement-breakpoint
ALTER TABLE "professional_relationships" ALTER COLUMN "role" SET DATA TYPE "public"."member_role" USING "role"::"public"."member_role";--> statement-breakpoint
ALTER TABLE "memberships" ALTER COLUMN "product" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "withdrawal_requests" ALTER COLUMN "product" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."product";--> statement-breakpoint
CREATE TYPE "public"."product" AS ENUM('freelance_model', 'represented_model', 'mother_agency', 'photographer', 'brand_client', 'verified_agency');--> statement-breakpoint
ALTER TABLE "memberships" ALTER COLUMN "product" SET DATA TYPE "public"."product" USING "product"::"public"."product";--> statement-breakpoint
ALTER TABLE "withdrawal_requests" ALTER COLUMN "product" SET DATA TYPE "public"."product" USING "product"::"public"."product";--> statement-breakpoint
ALTER TABLE "moderation_events" ADD COLUMN "photographer_review_id" uuid;--> statement-breakpoint
ALTER TABLE "moderation_events" ADD COLUMN "brand_review_id" uuid;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD COLUMN "target_photographer_id" text;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD COLUMN "target_brand_id" text;--> statement-breakpoint
ALTER TABLE "review_disputes" ADD COLUMN "photographer_review_id" uuid;--> statement-breakpoint
ALTER TABLE "review_disputes" ADD COLUMN "brand_review_id" uuid;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD COLUMN "photographer_review_id" uuid;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD COLUMN "brand_review_id" uuid;--> statement-breakpoint
ALTER TABLE "review_responses" ADD COLUMN "photographer_review_id" uuid;--> statement-breakpoint
ALTER TABLE "review_responses" ADD COLUMN "brand_review_id" uuid;--> statement-breakpoint
ALTER TABLE "review_scores" ADD COLUMN "photographer_review_id" uuid;--> statement-breakpoint
ALTER TABLE "review_scores" ADD COLUMN "brand_review_id" uuid;--> statement-breakpoint
ALTER TABLE "agency_review_answers" ADD CONSTRAINT "agency_review_answers_agency_review_id_agency_reviews_id_fk" FOREIGN KEY ("agency_review_id") REFERENCES "public"."agency_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_reviews" ADD CONSTRAINT "brand_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_reviews" ADD CONSTRAINT "brand_reviews_reviewer_agency_id_agency_profiles_id_fk" FOREIGN KEY ("reviewer_agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_reviews" ADD CONSTRAINT "brand_reviews_brand_id_brand_client_profiles_user_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brand_client_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_reviews" ADD CONSTRAINT "brand_reviews_relationship_id_professional_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."professional_relationships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photographer_reviews" ADD CONSTRAINT "photographer_reviews_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photographer_reviews" ADD CONSTRAINT "photographer_reviews_reviewer_agency_id_agency_profiles_id_fk" FOREIGN KEY ("reviewer_agency_id") REFERENCES "public"."agency_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photographer_reviews" ADD CONSTRAINT "photographer_reviews_photographer_id_photographer_profiles_user_id_fk" FOREIGN KEY ("photographer_id") REFERENCES "public"."photographer_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photographer_reviews" ADD CONSTRAINT "photographer_reviews_relationship_id_professional_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."professional_relationships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationship_contracts" ADD CONSTRAINT "relationship_contracts_relationship_id_professional_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."professional_relationships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "brand_review_per_relationship" ON "brand_reviews" USING btree ("relationship_id") WHERE status not in ('withdrawn', 'rejected');--> statement-breakpoint
CREATE INDEX "brand_reviews_brand_idx" ON "brand_reviews" USING btree ("brand_id","status");--> statement-breakpoint
CREATE INDEX "brand_reviews_status_idx" ON "brand_reviews" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "brand_reviews_reviewer_idx" ON "brand_reviews" USING btree ("reviewer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "photographer_review_per_relationship" ON "photographer_reviews" USING btree ("relationship_id") WHERE status not in ('withdrawn', 'rejected');--> statement-breakpoint
CREATE INDEX "photographer_reviews_photographer_idx" ON "photographer_reviews" USING btree ("photographer_id","status");--> statement-breakpoint
CREATE INDEX "photographer_reviews_status_idx" ON "photographer_reviews" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "photographer_reviews_reviewer_idx" ON "photographer_reviews" USING btree ("reviewer_id");--> statement-breakpoint
ALTER TABLE "moderation_events" ADD CONSTRAINT "moderation_events_photographer_review_id_photographer_reviews_id_fk" FOREIGN KEY ("photographer_review_id") REFERENCES "public"."photographer_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_events" ADD CONSTRAINT "moderation_events_brand_review_id_brand_reviews_id_fk" FOREIGN KEY ("brand_review_id") REFERENCES "public"."brand_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD CONSTRAINT "professional_relationships_target_photographer_id_photographer_profiles_user_id_fk" FOREIGN KEY ("target_photographer_id") REFERENCES "public"."photographer_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD CONSTRAINT "professional_relationships_target_brand_id_brand_client_profiles_user_id_fk" FOREIGN KEY ("target_brand_id") REFERENCES "public"."brand_client_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_disputes" ADD CONSTRAINT "review_disputes_photographer_review_id_photographer_reviews_id_fk" FOREIGN KEY ("photographer_review_id") REFERENCES "public"."photographer_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_disputes" ADD CONSTRAINT "review_disputes_brand_review_id_brand_reviews_id_fk" FOREIGN KEY ("brand_review_id") REFERENCES "public"."brand_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD CONSTRAINT "review_evidence_photographer_review_id_photographer_reviews_id_fk" FOREIGN KEY ("photographer_review_id") REFERENCES "public"."photographer_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_evidence" ADD CONSTRAINT "review_evidence_brand_review_id_brand_reviews_id_fk" FOREIGN KEY ("brand_review_id") REFERENCES "public"."brand_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_responses" ADD CONSTRAINT "review_responses_photographer_review_id_photographer_reviews_id_fk" FOREIGN KEY ("photographer_review_id") REFERENCES "public"."photographer_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_responses" ADD CONSTRAINT "review_responses_brand_review_id_brand_reviews_id_fk" FOREIGN KEY ("brand_review_id") REFERENCES "public"."brand_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_scores" ADD CONSTRAINT "review_scores_photographer_review_id_photographer_reviews_id_fk" FOREIGN KEY ("photographer_review_id") REFERENCES "public"."photographer_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_scores" ADD CONSTRAINT "review_scores_brand_review_id_brand_reviews_id_fk" FOREIGN KEY ("brand_review_id") REFERENCES "public"."brand_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "moderation_events_photographer_idx" ON "moderation_events" USING btree ("photographer_review_id","created_at");--> statement-breakpoint
CREATE INDEX "moderation_events_brand_idx" ON "moderation_events" USING btree ("brand_review_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "response_per_photographer_review" ON "review_responses" USING btree ("photographer_review_id") WHERE status <> 'rejected';--> statement-breakpoint
CREATE UNIQUE INDEX "response_per_brand_review" ON "review_responses" USING btree ("brand_review_id") WHERE status <> 'rejected';--> statement-breakpoint
ALTER TABLE "review_scores" ADD CONSTRAINT "review_scores_photographer_unique" UNIQUE("photographer_review_id","dimension");--> statement-breakpoint
ALTER TABLE "review_scores" ADD CONSTRAINT "review_scores_brand_unique" UNIQUE("brand_review_id","dimension");--> statement-breakpoint
ALTER TABLE "agency_reviews" ADD CONSTRAINT "agency_review_direction" CHECK ("agency_reviews"."reviewer_role" in ('freelance_model', 'represented_model', 'mother_agency', 'local_agency', 'photographer', 'brand_client'));--> statement-breakpoint
ALTER TABLE "model_reviews" ADD CONSTRAINT "model_review_direction" CHECK ("model_reviews"."reviewer_role" in ('freelance_model', 'represented_model', 'mother_agency', 'local_agency', 'photographer', 'brand_client'));--> statement-breakpoint
ALTER TABLE "moderation_events" ADD CONSTRAINT "moderation_one_review" CHECK (num_nonnulls("moderation_events"."agency_review_id", "moderation_events"."model_review_id", "moderation_events"."photographer_review_id", "moderation_events"."brand_review_id") = 1);--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD CONSTRAINT "relationship_one_target" CHECK (num_nonnulls("professional_relationships"."target_agency_id", "professional_relationships"."target_model_id", "professional_relationships"."target_photographer_id", "professional_relationships"."target_brand_id") = 1);--> statement-breakpoint
ALTER TABLE "review_disputes" ADD CONSTRAINT "dispute_one_review" CHECK (num_nonnulls("review_disputes"."agency_review_id", "review_disputes"."model_review_id", "review_disputes"."photographer_review_id", "review_disputes"."brand_review_id") = 1);--> statement-breakpoint
ALTER TABLE "review_evidence" ADD CONSTRAINT "evidence_one_subject" CHECK (num_nonnulls("review_evidence"."relationship_id", "review_evidence"."agency_review_id", "review_evidence"."model_review_id", "review_evidence"."photographer_review_id", "review_evidence"."brand_review_id", "review_evidence"."dispute_id", "review_evidence"."appeal_id") = 1);--> statement-breakpoint
ALTER TABLE "review_responses" ADD CONSTRAINT "response_one_review" CHECK (num_nonnulls("review_responses"."agency_review_id", "review_responses"."model_review_id", "review_responses"."photographer_review_id", "review_responses"."brand_review_id") = 1);--> statement-breakpoint
ALTER TABLE "review_scores" ADD CONSTRAINT "review_score_dimension" CHECK (
    (num_nonnulls("review_scores"."agency_review_id", "review_scores"."model_review_id", "review_scores"."photographer_review_id", "review_scores"."brand_review_id") = 1)
    and (
      ("review_scores"."agency_review_id" is not null and "review_scores"."dimension" in ('financial_transparency', 'payment_reliability', 'booking_opportunities', 'management', 'communication', 'accommodation', 'transportation', 'contract_transparency', 'overall_experience'))
      or ("review_scores"."model_review_id" is not null and "review_scores"."dimension" in ('professionalism', 'punctuality', 'communication', 'reliability', 'work_ethic', 'attitude', 'adaptability', 'preparation', 'contractual_compliance', 'overall_experience'))
      or ("review_scores"."photographer_review_id" is not null and "review_scores"."dimension" in ('professionalism', 'communication', 'punctuality', 'respect', 'working_environment', 'creative_direction', 'image_quality', 'image_delivery', 'contract_transparency', 'overall_experience'))
      or ("review_scores"."brand_review_id" is not null and "review_scores"."dimension" in ('professionalism', 'communication', 'punctuality', 'payment_reliability', 'financial_transparency', 'organisation', 'respect', 'working_conditions', 'contractual_compliance', 'overall_experience'))
    ));