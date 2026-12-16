import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Lockup, Mark } from "@/components/site/logo";
import { NotOpen } from "@/components/site/not-open";
import { isConfigured } from "@/lib/env";

/** Sign-in pages have nothing for a searcher, and their addresses can carry where someone was going. */
export const metadata: Metadata = { robots: { index: false, follow: true } };

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations("site");
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="hidden place-items-center bg-sunken lg:grid">
        <Link href="/"><Lockup className="w-[26rem]" alt={t("lockupAlt")} /></Link>
      </div>
      <main id="content" tabIndex={-1} className="flex flex-col justify-center px-5 py-12 outline-none sm:px-12 lg:px-20">
        <Link href="/" className="mb-12 self-start lg:hidden"><Mark className="h-7" alt={t("metaTitle")} /></Link>
        <div className="w-full max-w-md">{isConfigured() ? children : <NotOpen />}</div>
      </main>
    </div>
  );
}
