import "server-only";
import type { Db } from "@/lib/db";
import { currentRequest } from "@/lib/mail";
import { giveBack, limitRate } from "./rate-limit";

const HOUR = 3600;
export const WRONG_CODES_PER_PERSON = 10;
export const WRONG_CODES_PER_ADDRESS = 30;

/**
 * Every way to try a code goes through here, so wrong guesses add up across all of them.
 * An attempt is counted before the lookup and given back when it was right, so attempts sent at the same moment cannot slip past the limit.
 */
export async function limitWrongCodes<Found>(db: Db, userId: string | null, find: () => Promise<Found | null>): Promise<Found | null> {
  const address = (await currentRequest())?.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const limits = [
    ...(userId ? [{ key: `wrong-code user ${userId}`, max: WRONG_CODES_PER_PERSON }] : []),
    ...(address ? [{ key: `wrong-code address ${address}`, max: WRONG_CODES_PER_ADDRESS }] : []),
  ];
  const keys = limits.map(({ key }) => key);
  for (const { key, max } of limits) await limitRate(db, key, max, HOUR);
  try {
    const found = await find();
    if (found) await giveBack(db, keys);
    return found;
  } catch (error) {
    await giveBack(db, keys);
    throw error;
  }
}
