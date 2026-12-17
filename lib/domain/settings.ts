import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { platformSettings } from "@/lib/db/schema";
import { audit } from "./audit";
import { MEMBER_ROLES, PRODUCTS, type Product } from "./constants";
import { DomainError, invalidField } from "./errors";

/**
 * How a membership is sold. The amount itself lives only in Stripe.
 * stripe: the active monthly price in Stripe, found by its lookup key. free: no payment after approval.
 * closed: not sold. null: not decided yet, which also keeps it closed.
 */
export const SALE_MODES = ["stripe", "free", "closed"] as const;
export type SaleMode = (typeof SALE_MODES)[number];
// Earlier versions stored an amount in cents here: 0 meant free, any other amount meant paid.
const sale = z.preprocess((value) => (typeof value === "number" ? (value === 0 ? "free" : "stripe") : value), z.enum(SALE_MODES).nullable());

/**
 * Everything the product owner can change. `pending` marks decisions listed as
 * open in section 23 of the specification: their defaults keep the feature
 * closed instead of guessing.
 */
export const SETTINGS = {
  "minors.registration_open": { schema: z.boolean(), fallback: false, group: "minors", pending: true },
  "minors.minimum_age": { schema: z.number().int().min(13).max(17).nullable(), fallback: null, group: "minors", pending: true },
  "pricing.freelance_model": { schema: sale, fallback: "stripe" as SaleMode | null, group: "pricing", pending: false },
  "pricing.represented_model": { schema: sale, fallback: "stripe" as SaleMode | null, group: "pricing", pending: false },
  "pricing.mother_agency": { schema: sale, fallback: "stripe" as SaleMode | null, group: "pricing", pending: false },
  "pricing.verified_agency": { schema: sale, fallback: "stripe" as SaleMode | null, group: "pricing", pending: false },
  "pricing.photographer": { schema: sale, fallback: "stripe" as SaleMode | null, group: "pricing", pending: false },
  "pricing.brand_client": { schema: sale, fallback: "stripe" as SaleMode | null, group: "pricing", pending: false },
  "billing.grace_days": { schema: z.number().int().min(0).max(30).nullable(), fallback: null, group: "pricing", pending: true },
  "billing.automatic_tax": { schema: z.boolean(), fallback: false, group: "pricing", pending: true },
  "entitlements.photographer.browse": { schema: z.boolean(), fallback: false, group: "entitlements", pending: true },
  "entitlements.brand_client.browse": { schema: z.boolean(), fallback: false, group: "entitlements", pending: true },
  "entitlements.mother_agency.reports": { schema: z.boolean(), fallback: false, group: "entitlements", pending: true },
  "entitlements.local_agency.reports": { schema: z.boolean(), fallback: false, group: "entitlements", pending: true },
  "visibility.model_reviews": { schema: z.enum(["subject_only", "eligible_members"]), fallback: "eligible_members", group: "visibility", pending: true },
  "visibility.public_agency_reviews": { schema: z.enum(["summary", "full"]), fallback: "summary", group: "visibility", pending: false },
  "reputation.minimum_reviews": { schema: z.number().int().min(1).max(50), fallback: 3, group: "visibility", pending: false },
  "reviews.reply_window_days": { schema: z.number().int().min(0).max(30), fallback: 7, group: "visibility", pending: false },
  "insights.minimum_group": { schema: z.number().int().min(5).max(500).nullable(), fallback: null, group: "insights", pending: true },
  "launch.countries": { schema: z.array(z.string().length(2)).nullable(), fallback: null, group: "launch", pending: true },
  "retention.evidence_days": { schema: z.number().int().min(30).max(3650).nullable(), fallback: null, group: "launch", pending: true },
} as const satisfies Record<string, { schema: z.ZodType; fallback: unknown; group: string; pending: boolean }>;

export type SettingKey = keyof typeof SETTINGS;
export type Settings = { [K in SettingKey]: z.infer<(typeof SETTINGS)[K]["schema"]> };

export const defaultSettings = (): Settings =>
  Object.fromEntries(Object.entries(SETTINGS).map(([key, def]) => [key, def.fallback])) as Settings;

export async function loadSettings(db: Db): Promise<Settings> {
  const rows = await db.select().from(platformSettings);
  const settings = defaultSettings() as Record<string, unknown>;
  for (const row of rows) {
    const definition = SETTINGS[row.key as SettingKey];
    const parsed = definition?.schema.safeParse(row.value);
    if (parsed?.success) settings[row.key] = parsed.data;
  }
  return settings as Settings;
}

export async function saveSetting(db: Db, staffId: string, key: string, value: unknown, reason: string, details: Record<string, unknown> = {}): Promise<void> {
  const definition = SETTINGS[key as SettingKey];
  if (!definition) throw new DomainError("not_found");
  const parsed = definition.schema.safeParse(value);
  if (!parsed.success) throw invalidField("value", "bad_choice");
  // "Not decided" is stored as a JSON null. A plain null would be an empty column, which the table refuses.
  const stored = parsed.data === null ? sql`'null'::jsonb` : (parsed.data as object);
  await db
    .insert(platformSettings)
    .values({ key, value: stored, updatedBy: staffId })
    .onConflictDoUpdate({ target: platformSettings.key, set: { value: stored, updatedBy: staffId, updatedAt: new Date() } });
  await audit(db, { actorId: staffId, asStaff: true, action: "settings.update", entityType: "setting", entityId: key, reason, details: { value: parsed.data, ...details } });
}

export const saleOf = (settings: Settings, product: Product): SaleMode => settings[`pricing.${product}`] ?? "closed";
/** Free account types are active as soon as they are approved. */
export const isFree = (settings: Settings, product: Product) => saleOf(settings, product) === "free";

export { MEMBER_ROLES, PRODUCTS };
