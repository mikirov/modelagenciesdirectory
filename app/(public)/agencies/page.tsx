import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AgencySearch } from "@/components/directory/agency-search";
import { PlaceLinks } from "@/components/directory/place-links";
import { JsonLd } from "@/components/site/json-ld";
import { NotOpen } from "@/components/site/not-open";
import { PageHeader } from "@/components/ui/primitives";
import { getDb } from "@/lib/db";
import { listedAgencyCount } from "@/lib/domain/agencies";
import { listedPlaces, placePath } from "@/lib/domain/places";
import { isConfigured } from "@/lib/env";
import { breadcrumbs, pageMetadata } from "@/lib/seo";
import type { Query } from "@/lib/ui/query";

export async function generateMetadata({ searchParams }: { searchParams: Promise<Query> }): Promise<Metadata> {
  const t = await getTranslations("directory");
  // Filtered views are the same content in another order, so only the plain page is indexed. An empty directory is not worth a result either.
  const filtered = Object.keys(await searchParams).length > 0;
  const listings = isConfigured() ? await listedAgencyCount(getDb()) : 0;
  return pageMetadata({ title: t("metaTitle"), description: t("metaDescription"), path: "/agencies", index: !filtered && listings > 0, share: { kind: "page", slug: "agencies", title: t("title") } });
}

export default async function DirectoryPage({ searchParams }: { searchParams: Promise<Query> }) {
  if (!isConfigured()) return <div className="mx-auto max-w-[84rem] px-5 py-16 md:px-10"><NotOpen directory /></div>;
  const [t, p, site] = await Promise.all([getTranslations("directory"), getTranslations("public.places"), getTranslations("site.nav")]);
  return (
    <div className="mx-auto max-w-[84rem] px-5 py-12 md:px-10 md:py-16">
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/agencies" }])} />
      <PageHeader title={t("title")} intro={t("intro")} />
      <AgencySearch query={await searchParams} path="/agencies" />
      <PlaceLinks title={p("countries")} places={(await listedPlaces(getDb())).map((country) => ({ ...country, href: placePath(country) }))} />
    </div>
  );
}
