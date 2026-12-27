CREATE TABLE "free_passes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"recipient" text,
	"months" integer,
	"expires_at" timestamp with time zone NOT NULL,
	"claimed_by" text,
	"claimed_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "free_passes_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "free_pass_id" uuid;--> statement-breakpoint
ALTER TABLE "free_passes" ADD CONSTRAINT "free_passes_claimed_by_users_id_fk" FOREIGN KEY ("claimed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "free_passes" ADD CONSTRAINT "free_passes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "free_passes_claimed_by_idx" ON "free_passes" USING btree ("claimed_by");--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_free_pass_id_free_passes_id_fk" FOREIGN KEY ("free_pass_id") REFERENCES "public"."free_passes"("id") ON DELETE no action ON UPDATE no action;