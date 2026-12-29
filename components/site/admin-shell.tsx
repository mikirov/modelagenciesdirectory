import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { canStaff, type Actor, type StaffArea } from "@/lib/permissions/check";
import { Mark } from "./logo";
import { NavDrawer } from "./nav-drawer";
import { SideNav } from "./side-nav";

type Key = "applications" | "verification" | "claims" | "relationships" | "reviews" | "cases" | "reports" | "abuse" | "support" | "privacy" | "agencies" | "models" | "photographers" | "brands" | "users" | "billing" | "sales" | "discount-codes" | "audit" | "policies" | "settings";
const AREAS: Record<Key, StaffArea> = {
  applications: "applications", verification: "verification", claims: "claims", relationships: "relationships", reviews: "moderation", cases: "cases",
  reports: "reports", abuse: "abuse", support: "support", privacy: "privacy", agencies: "claims", models: "users", photographers: "users", brands: "users", users: "users", billing: "billing", sales: "billing", "discount-codes": "billing", audit: "audit", policies: "policies", settings: "settings",
};
export const ADMIN_QUEUES = ["applications", "verification", "claims", "relationships", "reviews", "cases", "reports", "abuse", "support", "privacy"] satisfies Key[];
const RECORDS: Key[] = ["agencies", "models", "photographers", "brands", "users", "billing", "sales", "discount-codes"];
const PLATFORM: Key[] = ["audit", "policies", "settings"];

export const visibleAreas = <K extends Key>(actor: Actor, keys: K[]): K[] => keys.filter((key) => canStaff(actor, AREAS[key]));

export async function AdminShell({ actor, children }: { actor: Actor; children: ReactNode }) {
  const [t, site] = await Promise.all([getTranslations("admin"), getTranslations("site")]);
  const links = (keys: Key[]) => visibleAreas(actor, keys).map((key) => ({ href: `/admin/${key}`, label: t(`nav.${key}`) }));
  const groups = [
    { items: [{ href: "/admin", label: t("nav.home") }] },
    { title: t("nav.queues"), items: links(ADMIN_QUEUES) },
    { title: t("nav.records"), items: links(RECORDS) },
    { title: t("nav.platform"), items: links(PLATFORM) },
    { items: [{ href: "/app", label: t("nav.back") }] },
  ].filter((group) => group.items.length > 0);
  return (
    <div className="min-h-dvh">
      {/* Dark in both themes, because the ivory logo is only readable on a dark ground. */}
      <header className="border-b border-line bg-[#0b0b0b] text-[#f6f3ed]">
        <div className="mx-auto flex max-w-[100rem] items-center justify-between gap-6 px-5 py-3.5 md:px-8">
          <Link href="/admin" className="flex items-center gap-4 py-1" data-theme="dark">
            <span className="[&_.for-dark]:block [&_.for-light]:hidden"><Mark className="h-7" alt={site("metaTitle")} /></span>
            <span>{t("title")}</span>
          </Link>
          <NavDrawer groups={groups} labels={{ open: site("nav.menu"), close: site("nav.close"), nav: t("nav.label") }} />
        </div>
      </header>
      <div className="mx-auto grid max-w-[100rem] lg:grid-cols-[15.5rem_1fr]">
        <aside className="hidden border-r border-line lg:block">
          <div className="sticky top-0 max-h-dvh overflow-y-auto px-8 py-9"><SideNav groups={groups} label={t("nav.label")} /></div>
        </aside>
        <main id="content" tabIndex={-1} className="min-w-0 px-5 py-9 outline-none md:px-10 md:py-12">{children}</main>
      </div>
    </div>
  );
}
