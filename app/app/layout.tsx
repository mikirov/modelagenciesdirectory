import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { MemberShell } from "@/components/site/member-shell";
import { requireActor } from "@/lib/auth/session";

export const metadata = { robots: { index: false } };

export default async function MemberLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor();
  if (actor.staffRoles.length > 0 && actor.twoFactorEnabled && !actor.secondFactorVerified) {
    const path = (await headers()).get("x-pathname") ?? "/app";
    redirect(`/two-factor?next=${encodeURIComponent(path)}`);
  }
  return <MemberShell actor={actor}>{children}</MemberShell>;
}
