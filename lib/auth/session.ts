import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/lib/db";
import { defaultSettings, loadSettings } from "@/lib/domain/settings";
import { isConfigured } from "@/lib/env";
import type { Actor } from "@/lib/permissions/check";
import { loadActor } from "@/lib/permissions/load-actor";
import { getAuth } from "./server";

export const getSettings = cache(async () => (isConfigured() ? loadSettings(getDb()) : defaultSettings()));

/** The signed-in person with current permissions, or null. One lookup per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  if (!isConfigured()) return null;
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  return loadActor(getDb(), session.user.id, await getSettings());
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
