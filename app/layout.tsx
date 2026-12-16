import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { isIndexable, siteUrl } from "@/lib/env";
import { fontVariables } from "./fonts";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("site");
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: t("metaTitle"), template: "%s | MAD." },
    description: t("metaDescription"),
    applicationName: "MAD. Model Agencies Directory",
    openGraph: { siteName: t("metaTitle"), type: "website", locale: "en" },
    twitter: { card: "summary_large_image" },
    formatDetection: { telephone: false, address: false, email: false },
    // Applies to every page: nothing is indexed until the real domain is connected.
    ...(isIndexable() ? {} : { robots: { index: false, follow: false } }),
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f6f3ed",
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
        <NextIntlClientProvider messages={{ ui: messages.ui, auth: messages.auth }}>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
