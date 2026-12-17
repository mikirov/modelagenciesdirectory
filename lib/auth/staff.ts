import "server-only";
import { notFound, redirect } from "next/navigation";
import { canStaff, type Actor, type StaffArea } from "@/lib/permissions/check";
import { requireActor } from "./session";

/** For administration pages. People without a staff role see "not found", not a locked door. */
export async function requireStaff(area?: StaffArea): Promise<Actor> {
  const actor = await requireActor();
  if (actor.staffRoles.length === 0) notFound();
  if (!actor.secondFactorVerified) redirect("/app/settings/security?required=1");
  if (area && !canStaff(actor, area)) notFound();
  return actor;
}
