import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { canStaff, type Actor, type StaffArea } from "@/lib/permissions/check";
import { requireActor } from "./session";

/** For administration pages. People without a staff role see "not found", not a locked door. */
export async function requireStaff(area?: StaffArea): Promise<Actor> {
  const actor = await requireActor();
  if (actor.staffRoles.length === 0) notFound();
  if (!actor.secondFactorVerified) {
    if (actor.twoFactorEnabled) {
      const path = (await headers()).get("x-pathname") ?? "/admin";
      redirect(`/two-factor?next=${encodeURIComponent(path)}`);
    }
    redirect("/app/settings/security?required=1");
  }
  if (area && !canStaff(actor, area)) notFound();
  return actor;
}
