UPDATE "agency_profiles" SET "archived_at" = COALESCE("archived_at", now()), "listed" = false, "claimable" = false, "updated_at" = now() WHERE "kind" = 'local';
--> statement-breakpoint
UPDATE "user_roles" SET "revoked_at" = COALESCE("revoked_at", now()) WHERE "role" = 'local_agency' AND "revoked_at" IS NULL;
--> statement-breakpoint
UPDATE "memberships" SET "status" = 'cancelled', "updated_at" = now() WHERE "product" = 'verified_agency' AND "status" IN ('pending', 'active', 'past_due');
--> statement-breakpoint
UPDATE "applications" SET "status" = 'withdrawn', "updated_at" = now() WHERE "role" = 'local_agency' AND "status" NOT IN ('approved', 'rejected', 'withdrawn');
