import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DirectorySections } from "@/components/directory/directory-sections";
import { FilterPanel } from "@/components/directory/filter-panel";
import { Chip, EmptyState, PageHeader, Pagination } from "@/components/ui/primitives";
import { RatingSummary } from "@/components/ui/rating-summary";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { MODELS_PER_PAGE, MODEL_SORTS, listedModelCountries, modelFilterSchema, modelReviewsVisible, searchModels } from "@/lib/domain/models";
import { activeFacets, facetSpec, facetValue, modelFacetKeys, type FacetKey, type FacetOption } from "@/lib/ui/facets";
import { readFilter } from "@/lib/ui/filter";
import { withQuery, type Query } from "@/lib/ui/query";

const facetLabels = {
  country: "country",
  city: "city",
  market: "market",
  booking: "booking",
  state: "state",
  reviewed: "reviewed",
  verifiedWork: "verifiedWork",
  workedWithMe: "workedWithMe",
  sort: "sort",
} as const;

type ListedFacetKey = keyof typeof facetLabels;

const isListedFacet = (key: FacetKey): key is ListedFacetKey => key in facetLabels;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.models"))("title") };
}

export default async function ModelsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { actor, settings } = await requireCapability("browse_models");
  const query = await searchParams;
  const filter = readFilter(modelFilterSchema, query);
  const db = getDb();
  const [t, d, { rows, total }, countries] = await Promise.all([
    getTranslations("profile.models"),
    getTranslations("directory"),
    searchModels(db, actor, settings, filter),
    listedModelCountries(db),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / MODELS_PER_PAGE));
  const reviewsVisible = modelReviewsVisible(settings);
  const minimum = settings["reputation.minimum_reviews"];
  const keys = modelFacetKeys(actor.activeRoles.length ? actor.activeRoles : actor.roles);
  const shownKeys = reviewsVisible ? keys : keys.filter((key) => key !== "reviewed");

  const facetOptions: Partial<Record<ListedFacetKey, FacetOption[]>> = {
    country: countries.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label)),
    sort: MODEL_SORTS.filter((value) => reviewsVisible || value !== "reputation").map((value) => ({ value, label: d(`sorts.${value}`) })),
  };
  const facets = shownKeys.filter(isListedFacet).map((key) => facetSpec(key, d(facetLabels[key]), facetOptions[key], facetValue(filter, key)));
  const filtered = Boolean(filter.q) || facets.some((facet) => facet.key !== "sort" && Boolean(facet.value));

  return (
    <>
      <DirectorySections active="models" actor={actor} settings={settings} />
      <PageHeader title={t("title")} intro={t("intro")} />
      <FilterPanel
        action="/app/models"
        ariaLabel={t("title")}
        search={{ name: "q", label: t("search"), value: filter.q }}
        facets={facets}
        summary={d("moreFilters")}
        applyLabel={t("apply")}
        anyLabel={d("any")}
        open={activeFacets(filter, shownKeys, "name")}
      />

      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-4">
        <p role="status" className="figures font-medium">{t("results", { count: total })}</p>
        {filtered ? <Link className="link" href="/app/models">{d("clear")}</Link> : null}
      </div>
      {filter.sort === "reputation" && reviewsVisible ? <p className="mb-2 max-w-[70ch] text-sm text-soft">{t("sortNote", { minimum })}</p> : null}

      {rows.length === 0 ? <EmptyState title={t("empty")}>{t("emptyBody")}</EmptyState> : (
        <ul className="border-t border-ink">
          {rows.map((model) => (
            <li key={model.id} className="relative grid items-center gap-x-10 gap-y-2 border-b border-line py-5 hover:bg-surface md:grid-cols-[1fr_auto] md:px-3">
              <div>
                <h2 className="heading text-[1.375rem]"><Link className="decoration-gold underline-offset-4 after:absolute after:inset-0 hover:underline" href={`/app/models/${model.slug}`}>{model.professionalName}</Link></h2>
                <p className="mt-1 text-soft">{[model.city, countryName(model.country)].filter(Boolean).join(", ")}</p>
                {model.verifiedWork || model.synthetic ? (
                  <p className="mt-2 flex flex-wrap gap-2">
                    {model.verifiedWork ? <Chip>{t("verifiedWork")}</Chip> : null}
                    {model.synthetic ? <Chip>{d("synthetic")}</Chip> : null}
                  </p>
                ) : null}
              </div>
              {model.reputation ? <div className="mt-2"><RatingSummary average={model.reputation.average} count={model.reputation.count} label={`${model.professionalName}: ${(model.reputation.average ?? 0).toFixed(1)} out of 5, ${model.reputation.count} reviews`} /></div> : null}
            </li>
          ))}
        </ul>
      )}
      <Pagination page={filter.page} pageCount={pageCount} hrefFor={(next) => withQuery("/app/models", query, { page: next })} labels={{ nav: d("pages.nav"), previous: d("pages.previous"), next: d("pages.next"), position: d("pages.position", { page: filter.page, total: pageCount }) }} />
    </>
  );
}
