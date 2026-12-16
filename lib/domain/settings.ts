import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { platformSettings } from "@/lib/db/schema";
import { audit } from "./audit";
import { DEFAULT_PRICES, MEMBER_ROLES, PRODUCTS, type Product } from "./constants";
import { DomainError, invalidField } from "./errors";

const price = z.number().int().min(0).max(100_000).nullable();

/**
 * Everything the product owner can change. `pending` marks decisions listed as
 * open in section 23 of the specification: their defaults keep the feature
 * closed instead of guessing.
 */
export const SETTINGS = {
  "minors.registration_open": { schema: z.boolean(), fallback: false, group: "minors", pending: true },
  "minors.minimum_age": { schema: z.number().int().min(13).max(17).nullable(), fallback: null, group: "minors", pending: true },
  "pricing.freelance_model": { schema: price, fallback: DEFAULT_PRICES.freelance_model, group: "pricing", pending: false },
  "pricing.represented_model": { schema: price, fallback: DEFAULT_PRICES.represented_model, group: "pricing", pending: false },
  "pricing.mother_agency": { schema: price, fallback: DEFAULT_PRICES.mother_agency, group: "pricing", pending: false },
  "pricing.verified_agency": { schema: price, fallback: DEFAULT_PRICES.verified_agency, group: "pricing", pending: false },
  "pricing.photographer": { schema: price, fallback: DEFAULT_PRICES.photographer, group: "pricing", pending: true },
  "pricing.brand_client": { schema: price, fallback: DEFAULT_PRICES.brand_client, group: "pricing", pending: true },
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

export const priceOf = (settings: Settings, product: Product): number | null => settings[`pricing.${product}`];

export { MEMBER_ROLES, PRODUCTS };
