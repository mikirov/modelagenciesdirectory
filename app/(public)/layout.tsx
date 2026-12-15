import type { ReactNode } from "react";
import { PublicShell } from "@/components/site/chrome";
import { getActor } from "@/lib/auth/session";

export default async function PublicLayout({ children }: { children: ReactNode }) {
  return <PublicShell signedIn={(await getActor()) !== null}>{children}</PublicShell>;
}
