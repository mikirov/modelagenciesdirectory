ALTER TABLE "subscription_records" ADD COLUMN "promotion_code_id" text;--> statement-breakpoint
ALTER TABLE "subscription_records" ADD COLUMN "discount_percent" double precision;--> statement-breakpoint
ALTER TABLE "subscription_records" ADD COLUMN "discount_ends_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "subscription_records_promotion_code_idx" ON "subscription_records" USING btree ("promotion_code_id");