import "server-only";
import type { Db } from "@/lib/db";
import { limitWrongCodes } from "./code-guesses";
import { findDiscountCode, usedOnRecord, type DiscountCode } from "./discount-codes";
import { DomainError } from "./errors";
import { findFreePass, type FreePass } from "./free-passes";

export type FoundCode = { pass: FreePass; discount: null } | { pass: null; discount: DiscountCode };

export const lookUpCode = (db: Db, userId: string | null, input: string): Promise<FoundCode | null> => limitWrongCodes<FoundCode>(db, userId, async () => {
  const pass = await findFreePass(db, input);
  if (pass) return { pass, discount: null };
  const discount = await findDiscountCode(input);
  return discount ? { pass: null, discount } : null;
});

/** For pages: a code that cannot be checked right now is treated like one that does not work. */
export const lookUpCodeForPage = (db: Db, userId: string | null, input: string): Promise<FoundCode | "limited" | null> =>
  lookUpCode(db, userId, input).catch((error: unknown) => (error instanceof DomainError && error.code === "rate_limited" ? "limited" : null));

/** Whether a discount code opened during a running membership can be used once that membership is over. */
export async function codeWorksLater(db: Db, viewerId: string, holderId: string, input: string): Promise<boolean> {
  const found = await lookUpCodeForPage(db, viewerId, input);
  return found !== null && found !== "limited" && found.discount !== null && !(await usedOnRecord(db, holderId, found.discount.id));
}
