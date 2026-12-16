ALTER TABLE "applications" ADD COLUMN "profile_image_file_id" uuid;--> statement-breakpoint
ALTER TABLE "brand_client_profiles" ADD COLUMN "profile_image_file_id" uuid;--> statement-breakpoint
ALTER TABLE "photographer_profiles" ADD COLUMN "profile_image_file_id" uuid;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_profile_image_file_id_files_id_fk" FOREIGN KEY ("profile_image_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_client_profiles" ADD CONSTRAINT "brand_client_profiles_profile_image_file_id_files_id_fk" FOREIGN KEY ("profile_image_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photographer_profiles" ADD CONSTRAINT "photographer_profiles_profile_image_file_id_files_id_fk" FOREIGN KEY ("profile_image_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;