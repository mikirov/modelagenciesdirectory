import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AgencySearch } from "@/components/directory/agency-search";
import { NotOpen } from "@/components/site/not-open";
import { PageHeader } from "@/components/ui/primitives";
import { isConfigured } from "@/lib/env";
import type { Query } from "@/lib/ui/query";

export async function generateMetadata({ searchParams }: { searchParams: Promise<Query> }): Promise<Metadata> {
  const t = await getTranslations("directory");
  // Filtered views are the same content in another order, so only the plain page is indexed.
  const filtered = Object.keys(await searchParams).length > 0;
  return { title: t("title"), description: t("intro"), alternates: { canonical: "/agencies" }, robots: filtered ? { index: false, follow: true } : undefined };
}

export default async function DirectoryPage({ searchParams }: { searchParams: Promise<Query> }) {
  if (!isConfigured()) return <div className="mx-auto max-w-[84rem] px-5 py-16 md:px-10"><NotOpen directory /></div>;
  const t = await getTranslations("directory");
  return (
    <div className="mx-auto max-w-[84rem] px-5 py-12 md:px-10 md:py-16">
      <PageHeader title={t("title")} intro={t("intro")} />
      <AgencySearch query={await searchParams} path="/agencies" />
    </div>
  );
}
