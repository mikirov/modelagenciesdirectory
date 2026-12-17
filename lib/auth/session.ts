import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb, schema, type Db } from "@/lib/db";
import { defaultSettings, loadSettings } from "@/lib/domain/settings";
import { isConfigured } from "@/lib/env";
import type { Actor } from "@/lib/permissions/check";
import { loadActor } from "@/lib/permissions/load-actor";
import { getAuth } from "./server";

export const getSettings = cache(async () => (isConfigured() ? loadSettings(getDb()) : defaultSettings()));

export async function sessionSecondFactorVerified(db: Db, sessionId: string): Promise<boolean> {
  const [row] = await db.select({ verifiedAt: schema.sessions.secondFactorVerifiedAt }).from(schema.sessions)
    .where(eq(schema.sessions.id, sessionId)).limit(1);
  return row?.verifiedAt != null;
}

/** The signed-in person with current permissions, or null. One lookup per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  if (!isConfigured()) return null;
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const db = getDb();
  const secondFactorVerified = await sessionSecondFactorVerified(db, session.session.id);
  return loadActor(db, session.user.id, await getSettings(), { secondFactorVerified });
});

/** For pages that need an account. Sends visitors to sign in and brings them back. */
export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) {
    const path = (await headers()).get("x-pathname") ?? "/app";
    redirect(`/sign-in?next=${encodeURIComponent(path)}`);
  }
  return actor;
}
