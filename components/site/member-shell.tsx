import { and, count, eq, inArray, isNull } from "drizzle-orm";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { SignOutButton } from "@/components/auth/security-panels";
import { BellIcon } from "@/components/ui/icons";
import { getSettings } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { can, type Actor } from "@/lib/permissions/check";
import { Mark } from "./logo";
import { NavDrawer, type NavItem } from "./nav-drawer";
import { OfflineNotice } from "./offline-notice";
import { SideNav } from "./side-nav";
import { TabBar, type TabItem } from "./tab-bar";

const MENU = "member-menu";

export async function MemberShell({ actor, children }: { actor: Actor; children: ReactNode }) {
  const t = await getTranslations("app.nav");
  const [site, m] = await Promise.all([getTranslations("site"), getTranslations("member")]);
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
  // Freelance models write no reviews, but always keep their right to reply to one.
  const reviewsItem = canReview ? { href: "/app/reviews", label: t("reviews") } : { href: "/app/reviews?view=about", label: m("tabs.aboutMe") };
  const isAgency = actor.roles.includes("mother_agency");
  const isModel = actor.roles.some((role) => role === "freelance_model" || role === "represented_model");

  const item = (href: string, label: string, show = true): NavItem[] => (show ? [{ href, label }] : []);
  const groups: Array<{ title?: string; items: NavItem[] }> = [
    { items: [...item("/app", t("home")), ...item("/app/guardian", t("guardian"), isGuardian)] },
    {
      title: t("research"),
      items: [
        ...item("/app/agencies", t("directory"), can(actor, "browse_directory", settings)),
        ...item("/app/saved", t("saved"), can(actor, "save_and_compare", settings)),
        ...item("/app/models", t("models"), can(actor, "browse_models", settings)),
        ...item("/app/photographers", t("photographers"), can(actor, "browse_photographers", settings)),
        ...item("/app/brands", t("brands"), can(actor, "browse_brands", settings)),
        ...item("/app/insights", t("insights"), can(actor, "view_insights", settings)),
      ],
    },
    {
      title: t("work"),
      items: [
        ...item("/app/profile", t("modelProfile"), actor.hasIndividualProfile),
        ...item("/app/organisation", t("organisation"), isAgency),
        ...item("/app/contracts", t("contracts"), member && isModel),
        ...item("/app/relationships", t("relationships"), member && canReview && !isModel),
        ...item(reviewsItem.href, reviewsItem.label, member && (canReview || actor.modelProfileId !== null)),
        ...item("/app/reports", t("reports"), can(actor, "submit_report", settings)),
        ...item("/app/cases", t("cases"), member && canReview),
      ],
    },
    {
      title: t("account"),
      items: [
        ...item("/app/claims", m("claims.title")),
        ...item("/app/notifications", t("notifications")),
        ...item("/app/membership", t("membership")),
        ...item("/app/settings", t("settings")),
        ...item("/app/support", t("support")),
        ...item("/admin", t("admin"), actor.staffRoles.length > 0),
      ],
    },
  ].filter((group) => group.items.length > 0);

  // Home, then at most two places that matter most to this person, then notifications and the menu.
  const tab = (href: string, label: string, icon: TabItem["icon"], show: boolean): TabItem[] => (show ? [{ href, label, icon }] : []);
  const places = [
    ...tab("/app/guardian", m("tabs.guardian"), "shield", isGuardian),
    ...tab("/app/application", m("tabs.application"), "document", !member && !isGuardian),
    ...tab("/app/membership", m("tabs.membership"), "card", member && actor.activeRoles.length === 0),
    ...tab("/app/agencies", m("tabs.directory"), "search", can(actor, "browse_directory", settings)),
    ...tab("/app/models", m("tabs.models"), "people", can(actor, "browse_models", settings) && !isAgency),
    ...tab("/app/photographers", m("tabs.photographers"), "people", can(actor, "browse_photographers", settings)),
    ...tab("/app/brands", m("tabs.brands"), "people", can(actor, "browse_brands", settings)),
    ...tab("/app/reviews", m("tabs.reviews"), "review", member && canReview),
    ...tab("/app/saved", m("tabs.saved"), "bookmark", can(actor, "save_and_compare", settings)),
  ].slice(0, 2);
  const tabs: TabItem[] = [
    { href: "/app", label: m("tabs.home"), icon: "home" }, ...places,
    { href: "/app/notifications", label: m("tabs.notifications"), icon: "bell", ...(unreadCount > 0 ? { badge: { count: unreadCount, label: m("tabs.unread", { count: unreadCount }) } } : {}) },
  ];

  return (
    <div className="has-tabbar min-h-dvh">
      <OfflineNotice text={m("offline")} />
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[92rem] items-center justify-between gap-6 px-5 py-3.5 md:px-8">
          <Link href="/agencies" className="block py-1"><Mark className="h-7" alt={site("metaTitle")} /></Link>
          {/* Below lg the tab bar has both of these. */}
          <div className="flex items-center gap-6">
            <Link href="/app/notifications" className="hidden min-h-11 items-center gap-2 lg:flex" aria-label={unreadCount > 0 ? t("unread", { count: unreadCount }) : t("notifications")}>
              <BellIcon dot={unreadCount > 0} className="size-6" />
              <span>{t("notifications")}</span>
              {unreadCount > 0 ? <span className="figures font-medium">{unreadCount}</span> : null}
            </Link>
            <NavDrawer
              id={MENU} trigger={false} groups={groups} labels={{ open: site("nav.menu"), close: site("nav.close"), nav: t("label") }}
              footer={<div className="text-sm"><p className="break-all text-soft">{actor.email}</p><Link className="link inline-flex min-h-11 items-center" href="/legal/privacy">{site("nav.privacy")}</Link><SignOutButton className="mt-1 min-h-11" /></div>}
            />
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-[92rem] lg:grid-cols-[15.5rem_1fr]">
        <aside className="hidden border-r border-line lg:block">
          <div className="sticky top-0 max-h-dvh overflow-y-auto px-8 py-9">
            <SideNav groups={groups} label={t("label")} />
            <div className="mt-8 border-t border-line pt-5 text-sm">
              <p className="truncate text-soft">{actor.email}</p>
              <Link className="link inline-flex min-h-9 items-center" href="/legal/privacy">{site("nav.privacy")}</Link>
              <SignOutButton className="mt-1 min-h-9" />
            </div>
          </div>
        </aside>
        <main id="content" tabIndex={-1} className="min-w-0 px-5 py-9 outline-none md:px-10 md:py-12">
          {children}
        </main>
      </div>
      <TabBar items={tabs} label={m("tabs.label")} menu={{ label: m("tabs.menu"), dialogId: MENU }} />
    </div>
  );
}
