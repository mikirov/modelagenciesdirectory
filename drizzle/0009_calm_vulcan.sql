UPDATE "user_roles" SET "revoked_at" = now()
WHERE "revoked_at" IS NULL AND EXISTS (
  SELECT 1 FROM "user_roles" u2
  WHERE u2."user_id" = "user_roles"."user_id" AND u2."revoked_at" IS NULL
    AND (u2."granted_at" < "user_roles"."granted_at" OR (u2."granted_at" = "user_roles"."granted_at" AND u2."role"::text < "user_roles"."role"::text))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "user_roles_one_active_idx" ON "user_roles" USING btree ("user_id") WHERE "user_roles"."revoked_at" is null;