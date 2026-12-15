import type { ReactNode } from "react";
import { MemberShell } from "@/components/site/member-shell";
import { requireActor } from "@/lib/auth/session";

export const metadata = { robots: { index: false } };

export default async function MemberLayout({ children }: { children: ReactNode }) {
  return <MemberShell actor={await requireActor()}>{children}</MemberShell>;
}
