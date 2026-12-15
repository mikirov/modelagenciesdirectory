import { and, count, eq, inArray, isNull } from "drizzle-orm";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { SignOutButton } from "@/components/auth/security-panels";
import { getSettings } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { can, type Actor } from "@/lib/permissions/check";
import { Mark } from "./logo";
import { NavDrawer, type NavItem } from "./nav-drawer";
import { SideNav } from "./side-nav";

export async function MemberShell({ actor, children }: { actor: Actor; children: ReactNode }) {
  const t = await getTranslations("app.nav");
  const site = await getTranslations("site");
  const settings = await getSettings();
  const db = getDb();
  const [[unread], [ward]] = await Promise.all([
    db.select({ n: count() }).from(schema.notifications).where(and(eq(schema.notifications.userId, actor.userId), isNull(schema.notifications.readAt))),
    db.select({ n: count() }).from(schema.guardianRelationships).where(and(eq(schema.guardianRelationships.guardianUserId, actor.userId), inArray(schema.guardianRelationships.status, ["consented", "verified", "rejected", "withdrawn"]))),
  ]);
  const unreadCount = unread?.n ?? 0;
  const isGuardian = (ward?.n ?? 0) > 0;
  const member = actor.roles.length > 0;
  const canReview = actor.roles.some((role) => role !== "freelance_model");
  const isAgency = actor.roles.some((role) => role === "mother_agency" || role === "local_agency");

  const item = (href: string, label: string, show = true): NavItem[] => (show ? [{ href, label }] : []);
  const groups: Array<{ title?: string; items: NavItem[] }> = [
    { items: [...item("/app", t("home")), ...item("/app/guardian", t("guardian"), isGuardian)] },
    {
      title: t("research"),
      items: [
        ...item("/app/agencies", t("directory"), can(actor, "browse_directory", settings)),
        ...item("/app/saved", t("saved"), can(actor, "save_and_compare", settings)),
        ...item("/app/models", t("models"), can(actor, "browse_models", settings)),
        ...item("/app/insights", t("insights"), can(actor, "view_insights", settings)),
      ],
    },
    {
      title: t("work"),
      items: [
        ...item("/app/profile", t("modelProfile"), actor.modelProfileId !== null),
        ...item("/app/organisation", t("organisation"), isAgency),
        ...item("/app/relationships", t("relationships"), member && canReview),
        ...item("/app/reviews", t("reviews"), member && (canReview || actor.modelProfileId !== null)),
        ...item("/app/reports", t("reports"), can(actor, "submit_report", settings)),
        ...item("/app/cases", t("cases"), member && canReview),
      ],
    },
    {
      title: t("account"),
      items: [
        ...item("/app/notifications", t("notifications")),
        ...item("/app/membership", t("membership")),
        ...item("/app/settings", t("settings")),
        ...item("/app/support", t("support")),
        ...item("/admin", t("admin"), actor.staffRoles.length > 0),
      ],
    },
  ].filter((group) => group.items.length > 0);

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[92rem] items-center justify-between gap-6 px-5 py-3.5 md:px-8">
          <Link href="/app" className="block py-1"><Mark className="h-6" alt={site("metaTitle")} /></Link>
          <div className="flex items-center gap-6">
            <Link href="/app/notifications" className="flex min-h-11 items-center gap-2" aria-label={unreadCount > 0 ? t("unread", { count: unreadCount }) : t("notifications")}>
              <span className="hidden sm:inline">{t("notifications")}</span>
              {unreadCount > 0 ? <span className="figures min-w-6 rounded-full bg-ink px-1.5 text-center text-sm font-medium text-on-ink">{unreadCount}</span> : null}
            </Link>
            <NavDrawer groups={groups} labels={{ open: site("nav.menu"), close: site("nav.close"), nav: t("label") }} />
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-[92rem] lg:grid-cols-[15.5rem_1fr]">
        <aside className="hidden border-r border-line lg:block">
          <div className="sticky top-0 max-h-dvh overflow-y-auto px-8 py-9">
            <SideNav groups={groups} label={t("label")} />
            <div className="mt-8 border-t border-line pt-5 text-sm">
              <p className="truncate text-soft">{actor.email}</p>
              <SignOutButton className="mt-1 min-h-9" />
            </div>
          </div>
        </aside>
        <main id="content" tabIndex={-1} className="min-w-0 px-5 py-9 outline-none md:px-10 md:py-12">
          {children}
          <div className="mt-16 border-t border-line pt-5 text-sm lg:hidden">
            <p className="text-soft">{actor.email}</p>
            <SignOutButton className="mt-1 min-h-9" />
          </div>
        </main>
      </div>
    </div>
  );
}
