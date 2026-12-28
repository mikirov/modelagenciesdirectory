import "server-only";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { passkeys, staffRoles, users } from "@/lib/db/schema";

export async function emailHasPasskey(db: Db, email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const [row] = await db.select({ id: passkeys.id }).from(users)
    .innerJoin(passkeys, eq(passkeys.userId, users.id))
    .where(eq(sql`lower(${users.email})`, normalized)).limit(1);
  return Boolean(row);
}

export async function hasPasskey(db: Db, userId: string): Promise<boolean> {
  const [row] = await db.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.userId, userId)).limit(1);
  return Boolean(row);
}

export const LAST_PASSKEY_ERROR = "LAST_PASSKEY_REQUIRES_TOTP";

export async function removingLastPasskeyNeedsTotp(db: Db, userId: string, passkeyId: string): Promise<boolean> {
  const [[user], [staff], rows] = await Promise.all([
    db.select({ twoFactorEnabled: users.twoFactorEnabled }).from(users).where(eq(users.id, userId)).limit(1),
    db.select({ role: staffRoles.role }).from(staffRoles).where(eq(staffRoles.userId, userId)).limit(1),
    db.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.userId, userId)),
  ]);
  if (!user || !staff || user.twoFactorEnabled) return false;
  return rows.length === 1 && rows[0]?.id === passkeyId;
}
