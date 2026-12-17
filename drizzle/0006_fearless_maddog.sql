ALTER TABLE "model_profiles" ALTER COLUMN "visibility" SET DEFAULT 'members';--> statement-breakpoint
ALTER TABLE "agency_profiles" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agency_profiles" ADD COLUMN "claimable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "brand_client_profiles" ADD COLUMN "visibility" "profile_visibility" DEFAULT 'members' NOT NULL;--> statement-breakpoint
ALTER TABLE "brand_client_profiles" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "brand_client_profiles" ADD COLUMN "claimable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "model_profiles" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "model_profiles" ADD COLUMN "claimable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "photographer_profiles" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "photographer_profiles" ADD COLUMN "claimable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "professional_relationships" ADD COLUMN "archived_at" timestamp with time zone;