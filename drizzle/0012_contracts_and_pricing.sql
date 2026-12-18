UPDATE "platform_settings" SET "value" = '"stripe"'::jsonb, "updated_at" = now() WHERE "key" LIKE 'pricing.%' AND ("value" IS NULL OR "value" = 'null'::jsonb);
