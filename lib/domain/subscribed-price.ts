import type { subscriptionRecords } from "@/lib/db/schema";

export const discounted = (amount: number, percent: number): number => amount - Math.round((amount * percent) / 100);

export interface SubscribedPrice {
  full: number;
  /** What the next payments cost while the discount runs. */
  now: number;
  discountEndsAt: Date | null;
}

export function priceOf(record: Pick<typeof subscriptionRecords.$inferSelect, "unitAmount" | "discountPercent" | "discountEndsAt">, at = new Date()): SubscribedPrice {
  const running = record.discountPercent !== null && (record.discountEndsAt === null || record.discountEndsAt > at);
  return { full: record.unitAmount, now: running ? discounted(record.unitAmount, record.discountPercent!) : record.unitAmount, discountEndsAt: running ? record.discountEndsAt : null };
}
