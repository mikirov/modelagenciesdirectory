CREATE TABLE "profile_claim_documents" (
	"claim_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	CONSTRAINT "profile_claim_documents_claim_id_file_id_pk" PRIMARY KEY("claim_id","file_id")
);
--> statement-breakpoint
CREATE TABLE "profile_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claimant_id" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"statement" text NOT NULL,
	"status" "decision_status" DEFAULT 'pending' NOT NULL,
	"reason" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profile_claim_target_type" CHECK ("profile_claims"."target_type" in ('model', 'photographer', 'brand', 'agency'))
);
--> statement-breakpoint
ALTER TABLE "profile_claim_documents" ADD CONSTRAINT "profile_claim_documents_claim_id_profile_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."profile_claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_claim_documents" ADD CONSTRAINT "profile_claim_documents_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_claims" ADD CONSTRAINT "profile_claims_claimant_id_users_id_fk" FOREIGN KEY ("claimant_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_claims" ADD CONSTRAINT "profile_claims_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "profile_claims_status_idx" ON "profile_claims" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "profile_claims_claimant_idx" ON "profile_claims" USING btree ("claimant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "profile_claims_pending_claimant_target_idx" ON "profile_claims" USING btree ("claimant_id","target_type","target_id") WHERE "profile_claims"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "profile_claims_pending_target_idx" ON "profile_claims" USING btree ("target_type","target_id") WHERE "profile_claims"."status" = 'pending';