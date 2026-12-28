import "server-only";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { accounts, consentRecords, users } from "@/lib/db/schema";
import { audit } from "@/lib/domain/audit";

const CORRECTION_WINDOW_MS = 24 * 60 * 60 * 1000;

interface PasswordTools {
  hash(password: string): Promise<string>;
  verify(input: { hash: string; password: string }): Promise<boolean>;
}

export function readReplacedSignUp(value: unknown): { email: string; password: string } | null {
  if (typeof value !== "object" || value === null) return null;
  const { email, password } = value as Record<string, unknown>;
  if (typeof email !== "string" || typeof password !== "string" || password.length > 128) return null;
  return { email: email.trim().toLowerCase(), password };
}

/**
 * Removes a sign-up whose address was mistyped, so the link sent to that address stops working.
 * Only whoever knows its password can do this, and only while the address is unconfirmed.
 */
export async function removeMistypedSignUp(db: Db, replaced: { email: string; password: string }, passwords: PasswordTools): Promise<boolean> {
  const unconfirmed = and(eq(users.email, replaced.email), eq(users.emailVerified, false), gt(users.createdAt, new Date(Date.now() - CORRECTION_WINDOW_MS)));
  const [found] = await db.select({ id: users.id, hash: accounts.password }).from(users)
    .innerJoin(accounts, and(eq(accounts.userId, users.id), eq(accounts.providerId, "credential")))
    .where(unconfirmed);
  if (!found?.hash) {
    // Takes as long as a real check, so the answer time does not reveal whether the address signed up.
    await passwords.hash(replaced.password);
    return false;
  }
  if (!await passwords.verify({ hash: found.hash, password: replaced.password })) return false;
  try {
    return await db.transaction(async (tx) => {
      const [locked] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, found.id), unconfirmed)).for("update");
      if (!locked) return false;
      await tx.delete(consentRecords).where(eq(consentRecords.userId, found.id));
      await tx.delete(users).where(eq(users.id, found.id));
      await audit(tx, { actorId: found.id, action: "account.mistyped_removed", entityType: "user", entityId: found.id });
      return true;
    });
  } catch (error) {
    // Foreign keys refuse to delete an account that already holds records. It then stays as it was.
    console.error("Could not remove a mistyped sign-up", error instanceof Error ? error.name : "unknown");
    return false;
  }
}
