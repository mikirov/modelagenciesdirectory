import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { guardianRelationships, users } from "@/lib/db/schema";
import { isUnder18 } from "./age";
import { isErased } from "./constants";

export interface Contact {
  id: string;
  email: string;
  name: string;
  isGuardian: boolean;
}

/** Who receives messages about a member: the guardian while the member is under 18. Nobody for a deleted account. */
export async function contactOf(db: Db, userId: string): Promise<Contact | null> {
  const [person] = await db.select({ id: users.id, email: users.email, name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  if (!person || isErased(person.email)) return null;
  const [guardian] = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(guardianRelationships)
    .innerJoin(users, eq(users.id, guardianRelationships.guardianUserId))
    .where(and(eq(guardianRelationships.minorUserId, userId), inArray(guardianRelationships.status, ["consented", "verified"])))
    .limit(1);
  // From 18 on, messages go to the member, and the former guardian learns nothing new.
  return guardian && (await isUnder18(db, userId)) ? { ...guardian, isGuardian: true } : { ...person, isGuardian: false };
}
