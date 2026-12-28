import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { canStaff, type Actor, type StaffArea } from "@/lib/permissions/check";
import { hasPasskey } from "./passkey";
import { requireActor } from "./session";

/** For administration pages. People without a staff role see "not found", not a locked door. */
export async function requireStaff(area?: StaffArea): Promise<Actor> {
  const actor = await requireActor();
  if (actor.staffRoles.length === 0) notFound();
  if (!actor.secondFactorVerified) {
    const next = encodeURIComponent((await headers()).get("x-pathname") ?? "/admin");
    if (actor.twoFactorEnabled || await hasPasskey(getDb(), actor.userId)) redirect(`/two-factor?next=${next}`);
    redirect(`/app/settings/security?required=1&next=${next}`);
  }
  if (area && !canStaff(actor, area)) notFound();
  return actor;
}
