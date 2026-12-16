import "server-only";
import { Decimal } from "decimal.js";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Db } from "@/lib/db";
import { notificationTemplates, platformSettings, users } from "@/lib/db/schema";
import { audit } from "./audit";
import { isCountry } from "./countries";
import { DomainError, invalidField } from "./errors";
import { saveSetting, SETTINGS, type SettingKey, type Settings } from "./settings";

export type SettingInput =
  | { kind: "price" } | { kind: "boolean" } | { kind: "countries" }
  | { kind: "integer"; min: number; max: number; unit: "years" | "days" | "reviews" | "records"; optional?: boolean }
  | { kind: "choice"; values: readonly string[] };

/** How each setting is asked for. The limits repeat the schema, and a test keeps them the same. */
export const SETTING_INPUTS: Record<SettingKey, SettingInput> = {
  "minors.registration_open": { kind: "boolean" },
  "minors.minimum_age": { kind: "integer", min: 13, max: 17, unit: "years", optional: true },
  "pricing.freelance_model": { kind: "price" },
  "pricing.represented_model": { kind: "price" },
  "pricing.mother_agency": { kind: "price" },
  "pricing.verified_agency": { kind: "price" },
  "pricing.photographer": { kind: "price" },
  "pricing.brand_client": { kind: "price" },
  "billing.grace_days": { kind: "integer", min: 0, max: 30, unit: "days", optional: true },
  "billing.automatic_tax": { kind: "boolean" },
  "entitlements.photographer.browse": { kind: "boolean" },
  "entitlements.brand_client.browse": { kind: "boolean" },
  "entitlements.mother_agency.reports": { kind: "boolean" },
  "entitlements.local_agency.reports": { kind: "boolean" },
  "visibility.model_reviews": { kind: "choice", values: ["subject_only", "eligible_members"] },
  "visibility.public_agency_reviews": { kind: "choice", values: ["summary", "full"] },
  "reputation.minimum_reviews": { kind: "integer", min: 1, max: 50, unit: "reviews" },
  "reviews.reply_window_days": { kind: "integer", min: 0, max: 30, unit: "days" },
  "insights.minimum_group": { kind: "integer", min: 5, max: 500, unit: "records", optional: true },
  "launch.countries": { kind: "countries" },
  "retention.evidence_days": { kind: "integer", min: 30, max: 3650, unit: "days", optional: true },
};

/** Turns a form answer into the stored value. Prices arrive in euros and are stored as cents. */
export function parseSettingValue(key: SettingKey, raw: unknown): unknown {
  const input = SETTING_INPUTS[key];
  const empty = raw === undefined || raw === null || raw === "";
  if (input.kind === "boolean") {
    if (typeof raw !== "boolean") throw invalidField("value", "bad_choice");
    return raw;
  }
  if (input.kind === "countries") {
    const codes = empty ? [] : raw;
    if (!Array.isArray(codes) || !codes.every((code) => typeof code === "string" && isCountry(code))) throw invalidField("value", "bad_country");
    // An empty list would close the site to everyone, so no selection means no limit.
    return codes.length === 0 ? null : [...new Set(codes as string[])].sort();
  }
  if (input.kind === "choice") {
    if (!input.values.includes(raw as string)) throw invalidField("value", "bad_choice");
    return raw;
  }
  if (input.kind === "price") {
    if (empty) return null;
    // Text only: a bare number could be read as cents or as euros.
    if (typeof raw !== "string" || !/^\d{1,4}(?:[.,]\d+)?$/.test(raw.trim())) throw invalidField("value", "bad_amount");
    const cents = new Decimal(raw.trim().replace(",", ".")).times(100);
    if (!cents.isInteger()) throw invalidField("value", "bad_precision");
    if (cents.gt(100_000)) throw invalidField("value", "bad_amount");
    return cents.toNumber();
  }
  if (empty) {
    if (input.optional) return null;
    throw invalidField("value", "required");
  }
  const number = typeof raw === "number" ? raw : typeof raw === "string" && /^\d{1,5}$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  if (!Number.isInteger(number) || number < input.min || number > input.max) throw invalidField("value", "bad_number");
  return number;
}

/** A decision stays open until someone records a real answer. Clearing the answer opens it again. */
export const isDecisionOpen = (key: SettingKey, stored: { value: unknown } | undefined) => SETTINGS[key].pending && (stored === undefined || stored.value === null);

export const storedSettings = (db: Db) =>
  db.select({ key: platformSettings.key, value: platformSettings.value, updatedAt: platformSettings.updatedAt, updatedBy: users.name }).from(platformSettings).leftJoin(users, eq(users.id, platformSettings.updatedBy));

export const SETTING_GROUPS = ["minors", "pricing", "entitlements", "visibility", "insights", "launch"] as const;
export const settingsIn = (group: (typeof SETTING_GROUPS)[number]) => (Object.keys(SETTINGS) as SettingKey[]).filter((key) => SETTINGS[key].group === group);
export type { SettingKey, Settings };

// --- Notification email -----------------------------------------------------

export const TEMPLATE = "update";
export async function emailTemplate(db: Db) {
  const [row] = await db.select().from(notificationTemplates).where(eq(notificationTemplates.type, TEMPLATE)).limit(1);
  return row ?? null;
}

/**
 * The subject shows on lock screens and in shared inboxes. These words would
 * tell a bystander what a message is about.
 */
const REVEALING = /\b(?:reviews?|disputes?|appeals?|pay|payments?|paid|unpaid|invoices?|refunds?|subscriptions?|memberships?|guardians?|parents?|minors?|child|children|under 18|reject\w*|approv\w*|declin\w*|decisions?|decided|suspend\w*|report|reports|reported|evidence|complaints?|abuse\w*|harass\w*|money|earnings?|fees?|prices?|identity|passport)\b|[€$£]/i;
export const isNeutralSubject = (subject: string) => !REVEALING.test(subject);

export const settingOperations = [
  op({
    method: "POST", path: "/admin/settings/:key", tag: "Administration", summary: "Change one platform setting. Prices are sent in euros, as text", auth: { staff: "settings" }, output: dto.emptyDto,
    // Forms leave empty answers out, so a missing value means "not decided".
    input: z.object({ value: z.unknown().optional(), reason: f.reason, legalReviewConfirmed: z.boolean().default(false) }),
    handler: async ({ db, actor, params, input }) => {
      const key = params.key as SettingKey;
      if (!Object.hasOwn(SETTINGS, key)) throw new DomainError("not_found");
      const value = parseSettingValue(key, input.value);
      const opensMinors = key === "minors.registration_open" && value === true;
      if (opensMinors && !input.legalReviewConfirmed) throw invalidField("legalReviewConfirmed", "must_agree");
      await db.transaction((tx) => saveSetting(tx, actor.userId, key, value, input.reason, opensMinors ? { legalReviewConfirmed: true } : {}));
    },
  }),
  op({
    method: "POST", path: "/admin/notification-template", tag: "Administration", summary: "Change the text of notification emails", auth: { staff: "settings" }, output: dto.emptyDto,
    input: z.object({
      subject: f.text(120, 5).refine((value) => !/[\r\n]/.test(value), f.code("invalid")).refine(isNeutralSubject, f.code("subject_not_neutral")), body: f.text(1000, 20), reason: f.reason,
    }),
    handler: ({ db, actor, input }) => db.transaction(async (tx) => {
      const values = { subject: input.subject, body: input.body, updatedBy: actor.userId, updatedAt: new Date() };
      await tx.insert(notificationTemplates).values({ type: TEMPLATE, ...values }).onConflictDoUpdate({ target: notificationTemplates.type, set: values });
      await audit(tx, { actorId: actor.userId, asStaff: true, action: "template.update", entityType: "notification_template", entityId: TEMPLATE, reason: input.reason });
    }),
  }),
  op({
    method: "DELETE", path: "/admin/notification-template", tag: "Administration", summary: "Go back to the standard notification email", auth: { staff: "settings" }, output: dto.emptyDto, input: z.object({ reason: f.reason }),
    handler: ({ db, actor, input }) => db.transaction(async (tx) => {
      const [row] = await tx.delete(notificationTemplates).where(eq(notificationTemplates.type, TEMPLATE)).returning();
      if (!row) throw new DomainError("wrong_state");
      await audit(tx, { actorId: actor.userId, asStaff: true, action: "template.reset", entityType: "notification_template", entityId: TEMPLATE, reason: input.reason });
    }),
  }),
];
