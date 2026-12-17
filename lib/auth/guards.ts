import "server-only";
import { redirect } from "next/navigation";
import type { MemberRole } from "@/lib/domain/constants";
import type { Settings } from "@/lib/domain/settings";
import { decide, type Actor } from "@/lib/permissions/check";
import type { Capability } from "@/lib/permissions/matrix";
import { getSettings, requireActor } from "./session";

/** For member pages. Sends people to the step that unlocks the page instead of a dead end. */
export async function requireCapability(capability: Capability, options?: { membershipPending?: string }): Promise<{ actor: Actor; settings: Settings; role: MemberRole }> {
  const [actor, settings] = await Promise.all([requireActor(), getSettings()]);
  const decision = decide(actor, capability, settings);
  if (decision.allowed) return { actor, settings, role: decision.role };
  if (decision.code === "membership_inactive") redirect(options?.membershipPending ?? "/app/membership");
  if (decision.code === "not_approved") redirect("/app/application");
  redirect("/app");
}
