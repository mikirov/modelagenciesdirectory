import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DirectorySections } from "@/components/directory/directory-sections";
import { FilterPanel } from "@/components/directory/filter-panel";
import { Chip, EmptyState, PageHeader, Pagination } from "@/components/ui/primitives";
import { RatingSummary } from "@/components/ui/rating-summary";
import { reputationOf } from "@/lib/domain/reputation";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { PHOTOGRAPHERS_PER_PAGE, PHOTOGRAPHER_SORTS, listedPhotographerCountries, photographerFilterSchema, searchPhotographers } from "@/lib/domain/photographers";
import { activeFacets, facetSpec, facetValue, photographerFacetKeys, type FacetKey, type FacetOption } from "@/lib/ui/facets";
import { readFilter } from "@/lib/ui/filter";
import { withQuery, type Query } from "@/lib/ui/query";
import { linkLabel } from "@/lib/ui/links";

const facetLabels = {
  country: "country",
  city: "city",
  relationship: "relationshipVerified",
  sort: "sort",
} as const;

type ListedFacetKey = keyof typeof facetLabels;

const isListedFacet = (key: FacetKey): key is ListedFacetKey => key in facetLabels;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.photographers"))("title") };
}

export default async function PhotographersPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { actor, settings } = await requireCapability("browse_photographers");
  const query = await searchParams;
  const filter = readFilter(photographerFilterSchema, query);
  const db = getDb();
  const [t, d, { rows, total }, countries] = await Promise.all([
    getTranslations("profile.photographers"),
    getTranslations("directory"),
    searchPhotographers(db, actor, settings, filter),
    listedPhotographerCountries(db),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / PHOTOGRAPHERS_PER_PAGE));
  const ratings = await reputationOf(db, "photographer", rows.map((row) => row.userId), settings["reputation.minimum_reviews"]);
  const keys = photographerFacetKeys(actor.activeRoles.length ? actor.activeRoles : actor.roles);
  const shownKeys = keys.filter((key) => key !== "search");

  const facetOptions: Partial<Record<ListedFacetKey, FacetOption[]>> = {
    country: countries.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label)),
    sort: PHOTOGRAPHER_SORTS.map((value) => ({ value, label: t(`sorts.${value}`) })),
  };
  const facets = shownKeys.filter(isListedFacet).map((key) => facetSpec(key, d(facetLabels[key]), facetOptions[key], facetValue(filter, key)));
  const filtered = Boolean(filter.q) || facets.some((facet) => facet.key !== "sort" && Boolean(facet.value));

  return (
    <>
      <DirectorySections active="photographers" actor={actor} settings={settings} />
      <PageHeader title={t("title")} intro={t("intro")} />
      <FilterPanel
        action="/app/photographers"
        ariaLabel={t("title")}
        search={{ name: "q", label: t("search"), value: filter.q }}
        facets={facets}
        summary={d("moreFilters")}
        applyLabel={d("apply")}
        anyLabel={d("any")}
        open={activeFacets(filter, shownKeys, "name")}
      />

      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-4">
        <p role="status" className="figures font-medium">{t("results", { count: total })}</p>
        {filtered ? <Link className="link" href="/app/photographers">{d("clear")}</Link> : null}
      </div>

      {rows.length === 0 ? <EmptyState title={t("empty")}>{t("emptyBody")}</EmptyState> : (
        <ul className="border-t border-ink">
          {rows.map((photographer) => (
            <li key={photographer.userId} className="relative grid items-center gap-x-10 gap-y-2 border-b border-line py-5 hover:bg-surface md:grid-cols-[1fr_auto] md:px-3">
              <div>
                <h2 className="heading text-[1.375rem]">
                  <Link className="decoration-gold underline-offset-4 after:absolute after:inset-0 hover:underline" href={`/app/photographers/${photographer.userId}`}>{photographer.professionalName}</Link>
                </h2>
                <p className="mt-1 text-soft">{[photographer.city, countryName(photographer.country)].filter(Boolean).join(", ")}</p>
                {photographer.hasVerifiedRelationship ? <p className="mt-2"><Chip>{t("verifiedRelationship")}</Chip></p> : null}
                <div className="mt-2"><RatingSummary average={ratings.get(photographer.userId)?.average ?? null} count={ratings.get(photographer.userId)?.count ?? 0} label={`${photographer.professionalName}: ${(ratings.get(photographer.userId)?.average ?? 0).toFixed(1)} out of 5, ${ratings.get(photographer.userId)?.count ?? 0} reviews`} /></div>
              </div>
              <p className="relative z-10 text-sm">
                <span className="text-soft">{t("portfolio")}</span>{" "}
                <a className="link" href={photographer.portfolioUrl} target="_blank" rel="noopener noreferrer nofollow">{linkLabel(photographer.portfolioUrl)}</a>
              </p>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={filter.page} pageCount={pageCount} hrefFor={(next) => withQuery("/app/photographers", query, { page: next })} labels={{ nav: d("pages.nav"), previous: d("pages.previous"), next: d("pages.next"), position: d("pages.position", { page: filter.page, total: pageCount }) }} />
    </>
  );
}
