import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/site/admin-shell";
import { requireStaff } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "Administration", robots: { index: false } };

/** Each page checks its own area as well. Layouts are not re-run on every navigation. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell actor={await requireStaff()}>{children}</AdminShell>;
}
