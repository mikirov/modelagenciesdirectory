import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { cache } from "react";
import { DirectoryTabs } from "@/components/directory/public-directory-tabs";
import { PublicDirectoryList } from "@/components/directory/public-directory-list";
import { JsonLd } from "@/components/site/json-ld";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { getDb } from "@/lib/db";
import { countryIndexable, findPlace } from "@/lib/domain/places";
import { publicSummaryFilterSchema } from "@/lib/domain/public-directory";
import { isConfigured } from "@/lib/env";
import { breadcrumbs, pageMetadata, webPage } from "@/lib/seo";
import { readFilter } from "@/lib/ui/filter";
import { withQuery, type Query } from "@/lib/ui/query";

type Props = { params: Promise<{ place: string[] }>; searchParams: Promise<Query> };

const find = cache(async (parts: string[]) => (isConfigured() && parts.length === 1 ? findPlace(getDb(), parts[0]) : null));
const pageNumber = (query: Query) => readFilter(publicSummaryFilterSchema, query).page;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { place: parts } = await params;
  const [t, found, query] = await Promise.all([getTranslations("public.places"), find(parts), searchParams]);
  if (!found) return { robots: { index: false } };
  const page = pageNumber(query);
  return pageMetadata({
    title: t("title", { place: found.name }), description: t("metaDescription", { count: found.country.count, place: found.name }),
    // Later pages show other agencies, so each is its own address, not a copy of the first. Only the first page carries the place's words.
    path: withQuery(found.path, {}, page > 1 ? { page } : {}), index: countryIndexable(found.country) && page <= 1,
    keywords: [found.name, "modelling agencies"],
    share: { kind: "place", slug: found.country.slug, title: t("title", { place: found.name }) },
  });
}

export default async function PlacePage({ params, searchParams }: Props) {
  const { place: parts } = await params;
  const [t, d, query, found] = await Promise.all([getTranslations("public.places"), getTranslations("directory.public.agencies"), searchParams, find(parts)]);
  if (!found) notFound();
  const { country, name, path } = found;
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: d("title"), path: "/agencies" }, { name, path }])} />
      <JsonLd data={webPage(t("title", { place: name }), t("metaDescription", { count: country.count, place: name }), path)} />
      <PublicTitle title={t("title", { place: name })} intro={t("intro", { count: country.count, place: name })}>
        <nav aria-label={t("trail")} className="mt-5">
          <ol className="flex flex-wrap gap-x-6">
            <li><Link className="link inline-flex min-h-11 items-center" href="/agencies">{t("all")}</Link></li>
          </ol>
        </nav>
      </PublicTitle>
      <DirectoryTabs active="agency" />
      <PublicDirectoryList type="agency" query={query} country={country.code} path={path} />
    </div>
  );
}
