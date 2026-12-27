ALTER TABLE "brand_client_profiles" ADD COLUMN "public_listing" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "model_profiles" ADD COLUMN "public_listing" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "photographer_profiles" ADD COLUMN "public_listing" boolean DEFAULT true NOT NULL;