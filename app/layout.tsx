import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { isIndexable, siteUrl } from "@/lib/env";
import { DEFAULT_KEYWORDS, pageMetadata } from "@/lib/seo";
import { fontVariables } from "./fonts";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("site");
  const home = pageMetadata({ title: t("metaTitle"), description: t("metaDescription"), path: "/" });
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: t("metaTitle"), template: "%s | MAD." },
    description: t("metaDescription"),
    keywords: DEFAULT_KEYWORDS,
    applicationName: "MAD. Model Agencies Directory",
    // Pages inherit this only when they do not call pageMetadata, such as sign-in.
    openGraph: home.openGraph,
    twitter: home.twitter,
    // Proves to Google and Bing who owns the site. The codes are public, not secret.
    verification: { google: process.env.GOOGLE_SITE_VERIFICATION || undefined, other: process.env.BING_SITE_VERIFICATION ? { "msvalidate.01": process.env.BING_SITE_VERIFICATION } : undefined },
    formatDetection: { telephone: false, address: false, email: false },
    appleWebApp: { capable: true, title: "MAD.", statusBarStyle: "default" },
    // Applies to every page: nothing is indexed until the real domain is connected.
    robots: isIndexable()
      ? { index: true, follow: true, "max-image-preview": "large", "max-video-preview": -1, "max-snippet": -1 }
      : { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f3ed" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0b" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [locale, messages, jar, t] = await Promise.all([
    getLocale(),
    getMessages(),
    cookies(),
    getTranslations("site"),
  ]);
  const theme = jar.get("mad-theme")?.value;

  return (
    <html lang={locale} className={fontVariables} data-theme={theme === "dark" || theme === "system" ? theme : "light"}>
      <body>
        <a
          href="#content"
          className="fixed left-4 top-4 z-50 -translate-y-24 rounded-control bg-ink px-4 py-3 text-on-ink focus:translate-y-0"
        >
          {t("skip")}
        </a>
        {/* Only the text client components use is sent to the browser. */}
        <NextIntlClientProvider messages={{ ui: messages.ui, auth: messages.auth, apply: { status: { invite: messages.apply.status.invite } } }}>{children}</NextIntlClientProvider>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
