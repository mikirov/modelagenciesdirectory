import "server-only";
import { and, eq, inArray, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { applications, modelPrivate, modelProfiles, userRoles } from "@/lib/db/schema";
import { ADULT_AGE, MODEL_ROLES } from "./constants";
import { adultCutoff, ageOn, today } from "./dates";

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

/**
 * The same rule as isUnder18, as a condition for queries that list or serve profiles.
 * A member with any recorded date of birth under 18 is a known minor, whatever role
 * the profile belongs to, so the guardian's decision to hide them holds everywhere.
 */
export function knownMinor(userId: SQLWrapper): SQL {
  const cutoff = adultCutoff(today());
  return sql`(exists (select 1 from ${modelProfiles} mp join ${modelPrivate} mpr on mpr.model_profile_id = mp.id where mp.user_id = ${userId} and mpr.date_of_birth > ${cutoff})
    or exists (select 1 from ${applications} a where a.user_id = ${userId} and a.role in ('freelance_model', 'represented_model') and a.date_of_birth > ${cutoff}))`;
}

/** The member still holds one of these roles: it was granted and has not been revoked. */
export function holdsRole(userId: SQLWrapper, roles: readonly string[]): SQL {
  return sql`exists (select 1 from ${userRoles} ur where ur.user_id = ${userId} and ur.role in (${sql.join(roles.map((role) => sql`${role}`), sql`, `)}) and ur.revoked_at is null)`;
}
