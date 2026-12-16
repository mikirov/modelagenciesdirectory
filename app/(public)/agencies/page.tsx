import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PlaceLinks } from "@/components/directory/place-links";
import { DirectoryTabs } from "@/components/directory/public-directory-tabs";
import { PublicDirectoryList } from "@/components/directory/public-directory-list";
import { JsonLd } from "@/components/site/json-ld";
import { NotOpen } from "@/components/site/not-open";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { getDb } from "@/lib/db";
import { listedPlaces, placePath } from "@/lib/domain/places";
import { isConfigured } from "@/lib/env";
import { breadcrumbs, pageMetadata, webPage } from "@/lib/seo";
import type { Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("directory.public.agencies");
  return pageMetadata({
    title: t("metaTitle"),
    description: t("metaDescription"),
    path: "/agencies",
    share: { kind: "page", slug: "agencies", title: t("metaTitle") },
  });
}

export default async function DirectoryPage({ searchParams }: { searchParams: Promise<Query> }) {
  if (!isConfigured()) return <div className={`${WRAP} py-16`}><NotOpen directory /></div>;
  const [t, p, site, query] = await Promise.all([getTranslations("directory.public.agencies"), getTranslations("public.places"), getTranslations("site.nav"), searchParams]);
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/agencies" }])} />
      <JsonLd data={webPage(t("title"), t("metaDescription"), "/agencies")} />
      <PublicTitle title={t("title")} intro={t("intro")} />
      <DirectoryTabs active="agency" />
      <PublicDirectoryList type="agency" query={query} />
      <PlaceLinks title={p("countries")} places={(await listedPlaces(getDb())).map((country) => ({ ...country, href: placePath(country) }))} />
    </div>
  );
}
