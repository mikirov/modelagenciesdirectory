import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { applications, modelPrivate, modelProfiles } from "@/lib/db/schema";
import { ADULT_AGE, MODEL_ROLES } from "./constants";
import { ageOn, today } from "./dates";

/**
 * Whether a member is under 18 today. Control by a guardian ends at 18 by
 * itself, so everything a guardian does or sees asks this first. The youngest
 * recorded age counts, so a second application cannot lift the safeguards.
 */
export async function isUnder18(db: Db, userId: string): Promise<boolean> {
  const [profile, forms] = await Promise.all([
    db.select({ born: modelPrivate.dateOfBirth }).from(modelProfiles).innerJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id)).where(eq(modelProfiles.userId, userId)),
    db.select({ born: applications.dateOfBirth }).from(applications).where(and(eq(applications.userId, userId), inArray(applications.role, [...MODEL_ROLES]))),
  ]);
  return [...profile, ...forms].some((row) => row.born !== null && ageOn(row.born, today()) < ADULT_AGE);
}
