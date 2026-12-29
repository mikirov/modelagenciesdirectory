import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DirectorySections } from "@/components/directory/directory-sections";
import { FilterPanel } from "@/components/directory/filter-panel";
import { EmptyState, PageHeader, Pagination } from "@/components/ui/primitives";
import { RatingSummary } from "@/components/ui/rating-summary";
import { reputationOf } from "@/lib/domain/reputation";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { BRANDS_PER_PAGE, BRAND_SORTS, brandFilterSchema, listedBrandCountries, searchBrands } from "@/lib/domain/brands";
import { countryName } from "@/lib/domain/countries";
import { activeFacets, facetSpec, facetValue, type FacetKey, type FacetOption } from "@/lib/ui/facets";
import { readFilter } from "@/lib/ui/filter";
import { withQuery, type Query } from "@/lib/ui/query";
import { linkLabel } from "@/lib/ui/links";

const facetLabels = {
  country: "country",
  sort: "sort",
} as const;

type ListedFacetKey = keyof typeof facetLabels;

const isListedFacet = (key: FacetKey): key is ListedFacetKey => key in facetLabels;

const SHOWN_KEYS: FacetKey[] = ["search", "country", "sort"];

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.brands"))("title") };
}

export default async function BrandsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { actor, settings } = await requireCapability("browse_brands");
  const query = await searchParams;
  const filter = readFilter(brandFilterSchema, query);
  const db = getDb();
  const [t, d, { rows, total }, countries] = await Promise.all([
    getTranslations("profile.brands"),
    getTranslations("directory"),
    searchBrands(db, actor, settings, filter),
    listedBrandCountries(db),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / BRANDS_PER_PAGE));
  const ratings = await reputationOf(db, "brand", rows.map((row) => row.userId), settings["reputation.minimum_reviews"]);

  const facetOptions: Partial<Record<ListedFacetKey, FacetOption[]>> = {
    country: countries.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label)),
    sort: BRAND_SORTS.map((value) => ({ value, label: t(`sorts.${value}`) })),
  };
  const facets = SHOWN_KEYS.filter(isListedFacet).map((key) => facetSpec(key, d(facetLabels[key]), facetOptions[key], facetValue(filter, key)));
  const filtered = Boolean(filter.q) || facets.some((facet) => facet.key !== "sort" && Boolean(facet.value));

  return (
    <>
      <DirectorySections active="brands" actor={actor} settings={settings} />
      <PageHeader title={t("title")} intro={t("intro")} />
      <FilterPanel
        action="/app/brands"
        ariaLabel={t("title")}
        search={{ name: "q", label: t("search"), value: filter.q }}
        facets={facets}
        summary={d("moreFilters")}
        applyLabel={d("apply")}
        anyLabel={d("any")}
        open={activeFacets(filter, SHOWN_KEYS, "name")}
      />

      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-4">
        <p role="status" className="figures font-medium">{t("results", { count: total })}</p>
        {filtered ? <Link className="link" href="/app/brands">{d("clear")}</Link> : null}
      </div>

      {rows.length === 0 ? <EmptyState title={t("empty")}>{t("emptyBody")}</EmptyState> : (
        <ul className="border-t border-ink">
          {rows.map((brand) => (
            <li key={brand.userId} className="relative grid items-center gap-x-10 gap-y-2 border-b border-line py-5 hover:bg-surface md:grid-cols-[1fr_auto] md:px-3">
              <div>
                <h2 className="heading text-[1.375rem]">
                  <Link className="decoration-gold underline-offset-4 after:absolute after:inset-0 hover:underline" href={`/app/brands/${brand.userId}`}>{brand.companyName}</Link>
                </h2>
                <p className="mt-1 text-soft">{countryName(brand.country)}</p>
                <div className="mt-2"><RatingSummary average={ratings.get(brand.userId)?.average ?? null} count={ratings.get(brand.userId)?.count ?? 0} label={`${brand.companyName}: ${(ratings.get(brand.userId)?.average ?? 0).toFixed(1)} out of 5, ${ratings.get(brand.userId)?.count ?? 0} reviews`} /></div>
              </div>
              {brand.website ? (
                <p className="relative z-10 text-sm">
                  <span className="text-soft">{t("website")}</span>{" "}
                  <a className="link" href={brand.website} target="_blank" rel="noopener noreferrer nofollow">{linkLabel(brand.website)}</a>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <Pagination page={filter.page} pageCount={pageCount} hrefFor={(next) => withQuery("/app/brands", query, { page: next })} labels={{ nav: d("pages.nav"), previous: d("pages.previous"), next: d("pages.next"), position: d("pages.position", { page: filter.page, total: pageCount }) }} />
    </>
  );
}
