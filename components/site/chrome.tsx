import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { getSettings } from "@/lib/auth/session";
import type { Actor } from "@/lib/permissions/check";
import { CookieBanner } from "./cookie-banner";
import { directoryLinks } from "./directory-links";
import { Mark, WideMark } from "./logo";
import { NavDrawer } from "./nav-drawer";
import { ThemeSwitch, type Theme } from "./theme-switch";

export async function PublicHeader({ actor }: { actor: Actor | null }) {
  const signedIn = actor !== null;
  const [t, directory] = await Promise.all([getTranslations("site"), signedIn ? getSettings().then((settings) => directoryLinks(actor, settings)) : null]);
  const sections = directory && directory.items.length > 0 ? [directory] : [];
  const links = [
    { href: "/agencies", label: t("nav.directory") },
    { href: "/how-it-works", label: t("nav.how") },
    { href: "/membership", label: t("nav.membership") },
    { href: "/trust", label: t("nav.trust") },
    { href: "/about", label: t("nav.about") },
  ];
  const site = [{ href: "/", label: t("nav.home") }, ...links, { href: "/guides", label: t("nav.guides") }];
  const account = signedIn
    ? [{ href: "/app", label: t("nav.member") }]
    : [{ href: "/auth", label: t("nav.auth") }];

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ground lg:static">
      <div className="mx-auto flex max-w-[84rem] items-center justify-between gap-8 px-5 py-2.5 md:px-10 lg:py-4">
        <Link href={signedIn ? "/app" : "/agencies"} className="block shrink-0 py-2">
          <span className="block xl:hidden"><Mark className="h-7 md:h-8" alt={t("metaTitle")} /></span>
          <span className="hidden xl:block"><WideMark className="h-12" alt={t("metaTitle")} /></span>
        </Link>
        <nav aria-label={t("nav.label")} className="hidden lg:block">
          <ul className="flex gap-8">
            {links.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="py-2 decoration-gold underline-offset-8 hover:underline">{link.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="hidden items-center gap-5 lg:flex">
          {signedIn ? (
            <ButtonLink href="/app">{t("nav.member")}</ButtonLink>
          ) : (
            <ButtonLink href="/auth">{t("nav.auth")}</ButtonLink>
          )}
        </div>
        <div className="flex items-center gap-5 lg:hidden">
          <Link href={signedIn ? "/app" : "/auth"} className="flex min-h-11 items-center font-medium underline decoration-gold underline-offset-8">{signedIn ? t("nav.member") : t("nav.auth")}</Link>
          <NavDrawer
            groups={signedIn ? [{ items: account }, ...sections, { title: t("nav.site"), items: sections.length > 0 ? site.filter((link) => link.href !== "/agencies") : site }] : [{ items: site }, { items: account }]}
            labels={{ open: t("nav.menu"), close: t("nav.close"), nav: t("nav.label") }}
          />
        </div>
      </div>
    </header>
  );
}

export async function SiteFooter() {
  const t = await getTranslations("site");
  const jar = await cookies();
  const theme = (jar.get("mad-theme")?.value as Theme) ?? "light";
  const explore = [
    { href: "/agencies", label: t("nav.directory") },
    { href: "/how-it-works", label: t("nav.how") },
    { href: "/membership", label: t("nav.membership") },
    { href: "/trust", label: t("nav.trust") },
    { href: "/guides", label: t("nav.guides") },
    { href: "/about", label: t("nav.about") },
  ];
  const policies = ["terms", "privacy", "cookies", "subscriptions", "reviews", "conduct", "child-safety", "data-requests"] as const;
  const legal = await getTranslations("legal");
  const withdraw = await getTranslations("public.withdraw");

  return (
    <footer className="bg-sunken">
      <div className="mx-auto max-w-[84rem] px-5 py-14 md:px-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[1.4fr_1fr_1.6fr] md:gap-12">
          <div className="col-span-2 md:col-span-1">
            <WideMark className="h-auto w-full max-w-80" alt={t("metaTitle")} />
            <p className="heading mt-5 text-[1.1875rem]">{t("tagline")}</p>
            <p className="mt-6 text-sm">{t("footer.founder")}</p>
            <p className="mt-2 max-w-[38ch] text-sm text-soft">{t("footer.independence")}</p>
          </div>
          <nav aria-labelledby="footer-explore">
            <p id="footer-explore" className="caps text-[0.8125rem]">{t("footer.explore")}</p>
            <ul className="mt-3 space-y-1">
              {explore.map((link) => (
                <li key={link.href}><Link className="inline-flex min-h-11 items-center py-1.5 hover:underline" href={link.href}>{link.label}</Link></li>
              ))}
            </ul>
          </nav>
          <nav aria-labelledby="footer-rules">
            <p id="footer-rules" className="caps text-[0.8125rem]">{t("footer.rules")}</p>
            <ul className="mt-3 gap-x-8 space-y-1 sm:columns-2">
              {policies.map((slug) => (
                <li key={slug}><Link className="inline-flex min-h-11 items-center py-1.5 hover:underline" href={`/legal/${slug}`}>{legal(`titles.${slug}`)}</Link></li>
              ))}
              <li><Link className="inline-flex min-h-11 items-center py-1.5 hover:underline" href="/withdraw">{withdraw("link")}</Link></li>
            </ul>
          </nav>
        </div>
        <div className="mt-12 flex flex-wrap items-center justify-between gap-5">
          <ThemeSwitch
            initial={theme}
            labels={{ legend: t("footer.theme"), light: t("footer.light"), dark: t("footer.dark"), system: t("footer.system") }}
          />
        </div>
      </div>
    </footer>
  );
}

export async function PublicShell({ children, actor = null }: { children: ReactNode; actor?: Actor | null }) {
  const [jar, t] = await Promise.all([cookies(), getTranslations("site")]);
  const showCookieBanner = jar.get("mad-cookie-banner")?.value !== "dismissed";
  return (
    <div className={`flex min-h-dvh flex-col ${showCookieBanner ? "pb-40 md:pb-16" : ""}`}>
      <PublicHeader actor={actor} />
      {showCookieBanner ? <CookieBanner labels={{ title: t("cookie.title"), body: t("cookie.body"), policy: t("cookie.policy"), dismiss: t("cookie.dismiss") }} /> : null}
      <main id="content" tabIndex={-1} className="flex-1 outline-none">{children}</main>
      <SiteFooter />
    </div>
  );
}
