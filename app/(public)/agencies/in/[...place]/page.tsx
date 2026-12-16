import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { cache } from "react";
import { AgencyRow } from "@/components/directory/agency-search";
import { PlaceLinks } from "@/components/directory/place-links";
import { JsonLd } from "@/components/site/json-ld";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { Pagination } from "@/components/ui/primitives";
import { getSettings } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { AGENCIES_PER_PAGE, agencyFilterSchema, searchAgencies } from "@/lib/domain/agencies";
import { findPlace, cityIndexable, countryIndexable, placePath } from "@/lib/domain/places";
import { isConfigured } from "@/lib/env";
import { absolute, breadcrumbs, pageMetadata } from "@/lib/seo";
import { withQuery, type Query } from "@/lib/ui/query";

type Props = { params: Promise<{ place: string[] }>; searchParams: Promise<Query> };

const find = cache(async (countrySlug: string | undefined, citySlug: string | undefined, depth: number) => (isConfigured() && depth <= 2 ? findPlace(getDb(), countrySlug, citySlug) : null));

const pageNumber = (query: Query) => agencyFilterSchema.shape.page.catch(1).parse(query.page);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { place: parts } = await params;
  const [t, found, query] = await Promise.all([getTranslations("public.places"), find(parts[0], parts[1], parts.length), searchParams]);
  if (!found) return { robots: { index: false } };
  const indexable = found.city ? cityIndexable(found.city) : countryIndexable(found.country);
  return pageMetadata({
    title: t("title", { place: found.name }), description: t("metaDescription", { count: found.place.count, place: found.name }),
    // Later pages show other agencies, so each is its own address, not a copy of the first. Only the first page carries the place's words.
    path: withQuery(found.path, {}, pageNumber(query) > 1 ? { page: pageNumber(query) } : {}), index: indexable && pageNumber(query) <= 1,
    keywords: [found.name, found.country.name, "modelling agencies"],
    share: { kind: "place", slug: found.path.replace("/agencies/in/", ""), title: t("title", { place: found.name }) },
  });
}

export default async function PlacePage({ params, searchParams }: Props) {
  const { place: parts } = await params;
  const [t, d, query, found] = await Promise.all([getTranslations("public.places"), getTranslations("directory"), searchParams, find(parts[0], parts[1], parts.length)]);
  if (!found) notFound();
  const { country, city, name, path } = found;
  const page = pageNumber(query);
  const { rows, total } = await searchAgencies(getDb(), agencyFilterSchema.parse({ country: country.code, page }), await getSettings(), city ? { cityNames: city.spellings } : undefined);
  const pageCount = Math.max(1, Math.ceil(total / AGENCIES_PER_PAGE));
  const listed = rows.filter((row) => !row.synthetic);
  const trail = [{ name: d("title"), path: "/agencies" }, { name: country.name, path: placePath(country) }, ...(city ? [{ name: city.name, path }] : [])];
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs(trail)} />
      <JsonLd data={{ "@context": "https://schema.org", "@type": "ItemList", name: t("title", { place: name }), numberOfItems: listed.length, itemListElement: listed.map((row, index) => ({ "@type": "ListItem", position: (page - 1) * AGENCIES_PER_PAGE + index + 1, name: row.name, url: absolute(`/agencies/${row.slug}`) })) }} />
      <PublicTitle title={t("title", { place: name })} intro={t("intro", { count: total, place: name })}>
        <nav aria-label={t("trail")} className="mt-5">
          <ol className="flex flex-wrap gap-x-6">
            {trail.slice(0, -1).map((item) => <li key={item.path}><Link className="link inline-flex min-h-11 items-center" href={item.path}>{item.path === "/agencies" ? t("all") : t("title", { place: item.name })}</Link></li>)}
          </ol>
        </nav>
      </PublicTitle>
      <ul className="border-t border-ink">{rows.map((agency) => <AgencyRow key={agency.id} agency={agency} href={`/agencies/${agency.slug}`} />)}</ul>
      <Pagination
        page={page} pageCount={pageCount} hrefFor={(next) => withQuery(path, query, { page: next })}
        labels={{ nav: d("pages.nav"), previous: d("pages.previous"), next: d("pages.next"), position: d("pages.position", { page, total: pageCount }) }}
      />
      {country.cities.length > 1 ? <PlaceLinks title={t("cities")} places={country.cities.filter((item) => item !== city).map((item) => ({ ...item, href: placePath(country, item) }))} /> : null}
    </div>
  );
}
