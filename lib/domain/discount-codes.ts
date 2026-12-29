import "server-only";
import { randomInt } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import Stripe from "stripe";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import { memberships, subscriptionRecords, users } from "@/lib/db/schema";
import { siteUrl } from "@/lib/env";
import type { Actor } from "@/lib/permissions/check";
import { getStripe } from "@/lib/stripe";
import { audit } from "./audit";
import { today } from "./dates";
import { DomainError, invalidField } from "./errors";
import { normalizeFreePassCode } from "./free-passes";

export const DISCOUNT_MONTHS = ["1", "3", "6", "12", "none"] as const;
export const DEFAULT_DISCOUNT_MONTHS: (typeof DISCOUNT_MONTHS)[number] = "3";
export const CODE_KINDS = ["single", "shared"] as const;
export const MAX_BATCH = 50;
/** Stripe cannot charge less than EUR 0.50, so a discount is either complete or leaves more than that. */
export const MAX_PARTIAL_PERCENT = 90;

/** Without 0, 1, I, L and O, which are easy to mix up when a code is typed. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTH = 6;
export const newDiscountCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

export interface Discount {
  percent: number;
  /** How many monthly payments it covers. null means all of them. */
  months: number | null;
}
export interface DiscountCode extends Discount {
  id: string;
  code: string;
}
export type DiscountCodeState = "ready" | "used" | "expired" | "off";

const EXPAND = ["data.promotion.coupon"];

/** Codes made in the Stripe Dashboard work too, as long as they take off a percentage. */
function read(promotion: Stripe.PromotionCode): DiscountCode | null {
  const { coupon } = promotion.promotion;
  if (!coupon || typeof coupon === "string" || !coupon.percent_off) return null;
  return {
    id: promotion.id, code: promotion.code, percent: coupon.percent_off,
    months: coupon.duration === "forever" ? null : coupon.duration === "once" ? 1 : (coupon.duration_in_months ?? 1),
  };
}

/** What people type or paste: any case, with spaces, or the whole link. */
const typedCode = (input: string): string | null => {
  const code = normalizeFreePassCode(input) ?? input.trim().split("/").at(-1)!.replace(/\s/g, "").toUpperCase();
  return /^[A-Z0-9-]{3,40}$/.test(code) ? code : null;
};

export async function findDiscountCode(input: string): Promise<DiscountCode | null> {
  const code = typedCode(input);
  if (!code) return null;
  const { data } = await getStripe().promotionCodes.list({ code, active: true, limit: 1, expand: EXPAND });
  return data[0] ? read(data[0]) : null;
}

/** Stripe counts how often a code is used in total, not by whom. */
export async function usedBefore(customer: string, promotionCodeId: string): Promise<boolean> {
  for await (const subscription of getStripe().subscriptions.list({ customer, status: "all", limit: 100 })) {
    if (subscription.metadata.promotionCode === promotionCodeId) return true;
  }
  return false;
}

/** The same answer from our own records, for pages that should not wait for Stripe. */
export async function usedOnRecord(db: Db, userId: string, promotionCodeId: string): Promise<boolean> {
  const [record] = await db.select({ id: subscriptionRecords.id }).from(subscriptionRecords).innerJoin(memberships, eq(memberships.id, subscriptionRecords.membershipId))
    .where(and(eq(memberships.userId, userId), eq(subscriptionRecords.promotionCodeId, promotionCodeId))).limit(1);
  return record !== undefined;
}

export const isRefusedCode = (error: unknown): boolean => error instanceof Stripe.errors.StripeInvalidRequestError && /promotion code|coupon/i.test(error.message);

async function couponFor({ percent, months }: Discount): Promise<string> {
  const id = `mad-${percent}-off-${months === null ? "always" : `${months}m`}`;
  const length = months === null ? "" : months === 1 ? " for 1 month" : ` for ${months} months`;
  try {
    await getStripe().coupons.create({
      id, name: percent === 100 ? `MAD. free${length}` : `MAD. ${percent}% off${length}`, percent_off: percent,
      ...(months === null ? { duration: "forever" as const } : { duration: "repeating" as const, duration_in_months: months }),
    });
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_already_exists")) throw error;
  }
  return id;
}

const count = (max: number) => z.coerce.number(f.code("bad_number")).int(f.code("bad_number")).min(1, f.code("bad_number")).max(max, f.code("bad_number"));

const newCodes = z.object({
  percent: count(100).refine((value) => value === 100 || value <= MAX_PARTIAL_PERCENT, f.code("bad_percent")),
  months: f.choice(DISCOUNT_MONTHS),
  kind: f.choice(CODE_KINDS),
  count: count(MAX_BATCH).default(1),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/, f.code("bad_code")).optional(),
  maxUses: count(100_000).optional(),
  lastDay: f.optionalDate.refine((value) => !value || value >= today(), f.code("date_in_past")),
  note: f.optionalText(80),
});

async function createCodes(db: Database, staff: Actor, input: z.output<typeof newCodes>): Promise<void> {
  const discount: Discount = { percent: input.percent, months: input.months === "none" ? null : Number(input.months) };
  const shared = input.kind === "shared";
  const coupon = await couponFor(discount);
  const create = (code: string) => getStripe().promotionCodes.create({
    code, promotion: { type: "coupon", coupon }, metadata: { kind: input.kind, ...(input.note ? { note: input.note } : {}) },
    ...(shared ? (input.maxUses ? { max_redemptions: input.maxUses } : {}) : { max_redemptions: 1 }),
    ...(input.lastDay ? { expires_at: Math.floor(Date.parse(`${input.lastDay}T23:59:59Z`) / 1000) } : {}),
  });
  if (shared && input.code) {
    if ((await getStripe().promotionCodes.list({ code: input.code, active: true, limit: 1 })).data.length > 0) throw invalidField("code", "code_taken");
    await create(input.code);
  } else {
    const codes = Array.from({ length: shared ? 1 : input.count }, newDiscountCode);
    const AT_ONCE = 5;
    for (let start = 0; start < codes.length; start += AT_ONCE) await Promise.all(codes.slice(start, start + AT_ONCE).map(create));
  }
  await audit(db, { actorId: staff.userId, asStaff: true, action: "discount_code.create", entityType: "coupon", entityId: coupon, details: { ...discount, kind: input.kind, count: shared ? 1 : input.count } });
}

function stateOf(promotion: Stripe.PromotionCode, now = Date.now()): DiscountCodeState {
  if (promotion.max_redemptions !== null && promotion.times_redeemed >= promotion.max_redemptions) return "used";
  if (promotion.expires_at !== null && promotion.expires_at * 1000 <= now) return "expired";
  return promotion.active ? "ready" : "off";
}

export const discountCodeUrl = (code: string): string => `${siteUrl()}/invited/${encodeURIComponent(code)}`;

export const CODE_PAGE_SIZE = 50;
/** null when Stripe cannot be reached. */
export async function discountCodeList(db: Db, after?: string) {
  try {
    const { data, has_more } = await getStripe().promotionCodes.list({ limit: CODE_PAGE_SIZE, expand: EXPAND, ...(after ? { starting_after: after } : {}) });
    const known = data.flatMap((promotion) => {
      const code = read(promotion);
      return code ? [{ ...code, promotion }] : [];
    });
    const members = known.length === 0 ? [] : await db.select({ promotionCodeId: subscriptionRecords.promotionCodeId, name: users.name, email: users.email })
      .from(subscriptionRecords).innerJoin(memberships, eq(memberships.id, subscriptionRecords.membershipId)).innerJoin(users, eq(users.id, memberships.userId))
      .where(inArray(subscriptionRecords.promotionCodeId, known.map(({ id }) => id)));
    return {
      next: has_more ? data.at(-1)!.id : null,
      rows: known.map(({ promotion, ...code }) => ({
        ...code, state: stateOf(promotion), note: promotion.metadata?.note ?? null, uses: promotion.times_redeemed, maxUses: promotion.max_redemptions,
        lastDay: promotion.expires_at === null ? null : new Date(promotion.expires_at * 1000),
        usedBy: promotion.max_redemptions === 1 ? (members.find((member) => member.promotionCodeId === code.id) ?? null) : null,
      })),
    };
  } catch (error) {
    if (error instanceof Stripe.errors.StripeError || error instanceof DomainError) return null;
    throw error;
  }
}

export const discountCodeOperations = [
  op({
    method: "POST", path: "/admin/discount-codes", tag: "Administration", summary: "Create discount codes: one for each person, or one that several people share", auth: { staff: "billing" }, output: dto.emptyDto,
    input: newCodes, limit: { max: 20, windowSeconds: 600 },
    handler: ({ db, actor, input }) => createCodes(db, actor, input),
  }),
  op({
    method: "POST", path: "/admin/discount-codes/:id/switch-off", tag: "Administration", summary: "Stop a code. Memberships that already use it keep their discount", auth: { staff: "billing" }, output: dto.emptyDto, input: z.object({}),
    handler: async ({ db, actor, params }) => {
      if (!/^promo_\w+$/.test(params.id!)) throw new DomainError("not_found");
      await getStripe().promotionCodes.update(params.id!, { active: false });
      await audit(db, { actorId: actor.userId, asStaff: true, action: "discount_code.switch_off", entityType: "promotion_code", entityId: params.id! });
    },
  }),
];
