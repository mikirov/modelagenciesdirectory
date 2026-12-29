CREATE TABLE "audit_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"month" text NOT NULL,
	"version" integer NOT NULL,
	"storage_key" text NOT NULL,
	"key_id" text NOT NULL,
	"wrapped_key" text NOT NULL,
	"sha256" text NOT NULL,
	"sale_count" integer NOT NULL,
	"sale_total" integer NOT NULL,
	"refund_total" integer NOT NULL,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_files_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "audit_files_month_version" UNIQUE("month","version")
);
--> statement-breakpoint
CREATE TABLE "sale_documents" (
	"sale_id" uuid PRIMARY KEY NOT NULL,
	"storage_key" text NOT NULL,
	"key_id" text NOT NULL,
	"wrapped_key" text NOT NULL,
	"sha256" text NOT NULL,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_documents_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "sale_exceptions" (
	"stripe_invoice_id" text PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"amount" integer NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"stripe_refund_id" text NOT NULL,
	"amount" integer NOT NULL,
	"refunded_at" timestamp with time zone NOT NULL,
	"failed_at" timestamp with time zone,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_refunds_stripe_refund_id_unique" UNIQUE("stripe_refund_id")
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_number" bigint NOT NULL,
	"order_number" text NOT NULL,
	"shop_number" text NOT NULL,
	"stripe_invoice_id" text NOT NULL,
	"charge_id" text NOT NULL,
	"user_id" text NOT NULL,
	"product" "product" NOT NULL,
	"livemode" boolean NOT NULL,
	"buyer_name" text NOT NULL,
	"seller" jsonb NOT NULL,
	"list_amount" integer NOT NULL,
	"amount" integer NOT NULL,
	"vat_rate" integer NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	CONSTRAINT "sales_document_number_unique" UNIQUE("document_number"),
	CONSTRAINT "sales_order_number_unique" UNIQUE("order_number"),
	CONSTRAINT "sales_stripe_invoice_id_unique" UNIQUE("stripe_invoice_id"),
	CONSTRAINT "sales_charge_id_unique" UNIQUE("charge_id")
);
--> statement-breakpoint
ALTER TABLE "sale_documents" ADD CONSTRAINT "sale_documents_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_refunds" ADD CONSTRAINT "sale_refunds_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_refunds_sale_idx" ON "sale_refunds" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "sale_refunds_refunded_idx" ON "sale_refunds" USING btree ("refunded_at");--> statement-breakpoint
CREATE INDEX "sales_paid_idx" ON "sales" USING btree ("paid_at");--> statement-breakpoint
CREATE INDEX "sales_user_idx" ON "sales" USING btree ("user_id","paid_at");--> statement-breakpoint
CREATE TRIGGER sales_append_only BEFORE UPDATE OR DELETE ON "sales"
  FOR EACH ROW EXECUTE FUNCTION mad_refuse_change();
--> statement-breakpoint
CREATE TRIGGER sale_documents_no_delete BEFORE DELETE ON "sale_documents"
  FOR EACH ROW EXECUTE FUNCTION mad_refuse_change();
--> statement-breakpoint
CREATE TRIGGER sale_refunds_no_delete BEFORE DELETE ON "sale_refunds"
  FOR EACH ROW EXECUTE FUNCTION mad_refuse_change();
--> statement-breakpoint
CREATE TRIGGER audit_files_no_delete BEFORE DELETE ON "audit_files"
  FOR EACH ROW EXECUTE FUNCTION mad_refuse_change();
