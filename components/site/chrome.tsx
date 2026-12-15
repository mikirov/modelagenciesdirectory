import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Mark } from "./logo";
import { NavDrawer } from "./nav-drawer";
import { ThemeSwitch, type Theme } from "./theme-switch";

export async function PublicHeader({ signedIn }: { signedIn: boolean }) {
  const t = await getTranslations("site");
  const links = [
    { href: "/agencies", label: t("nav.directory") },
    { href: "/how-it-works", label: t("nav.how") },
    { href: "/membership", label: t("nav.membership") },
    { href: "/trust", label: t("nav.trust") },
    { href: "/about", label: t("nav.about") },
  ];
  const account = signedIn
    ? [{ href: "/app", label: t("nav.member") }]
    : [
        { href: "/sign-in", label: t("nav.signIn") },
        { href: "/sign-up", label: t("nav.apply") },
      ];

  return (
    <header className="border-b border-line">
      <div className="mx-auto flex max-w-[84rem] items-center justify-between gap-8 px-5 py-4 md:px-10">
        <Link href="/" className="block shrink-0 py-1">
          <Mark className="h-6 md:h-7" alt={t("metaTitle")} />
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
            <>
              <Link href="/sign-in" className="py-2 decoration-gold underline-offset-8 hover:underline">{t("nav.signIn")}</Link>
              <ButtonLink href="/sign-up">{t("nav.apply")}</ButtonLink>
            </>
          )}
        </div>
        <NavDrawer
          groups={[{ items: links }, { items: account }]}
          labels={{ open: t("nav.menu"), close: t("nav.close"), nav: t("nav.label") }}
        />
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
    { href: "/about", label: t("nav.about") },
  ];
  const policies = ["terms", "privacy", "cookies", "subscriptions", "reviews", "conduct", "child-safety", "data-requests"] as const;
  const legal = await getTranslations("legal");

  return (
    <footer className="mt-24 bg-sunken">
      <div className="mx-auto max-w-[84rem] px-5 py-14 md:px-10">
        <div className="grid gap-12 md:grid-cols-[1.4fr_1fr_1.6fr]">
          <div>
            <Mark className="h-9" />
            <p className="heading mt-5 text-[1.1875rem]">{t("tagline")}</p>
            <p className="mt-6 text-sm">{t("footer.founder")}</p>
            <p className="mt-2 max-w-[38ch] text-sm text-soft">{t("footer.independence")}</p>
          </div>
          <nav aria-labelledby="footer-explore">
            <p id="footer-explore" className="text-sm text-soft">{t("footer.explore")}</p>
            <ul className="mt-3 space-y-1">
              {explore.map((link) => (
                <li key={link.href}><Link className="inline-block py-1 hover:underline" href={link.href}>{link.label}</Link></li>
              ))}
            </ul>
          </nav>
          <nav aria-labelledby="footer-rules">
            <p id="footer-rules" className="text-sm text-soft">{t("footer.rules")}</p>
            <ul className="mt-3 gap-x-8 space-y-1 sm:columns-2">
              {policies.map((slug) => (
                <li key={slug}><Link className="inline-block py-1 hover:underline" href={`/legal/${slug}`}>{legal(`titles.${slug}`)}</Link></li>
              ))}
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

export async function PublicShell({ children, signedIn = false }: { children: ReactNode; signedIn?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader signedIn={signedIn} />
      <main id="content" tabIndex={-1} className="flex-1 outline-none">{children}</main>
      <SiteFooter />
    </div>
  );
}
