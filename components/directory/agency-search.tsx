import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { FilterPanel } from "@/components/directory/filter-panel";
import { Badge, Chip, EmptyState, Pagination } from "@/components/ui/primitives";
import { RatingScale } from "@/components/ui/rating";
import { getActor, getSettings } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { hiddenFrom } from "@/lib/domain/blocks";
import { AGENCIES_PER_PAGE, agencyFilterSchema, AGENCY_SORTS, LISTING_STATES, listedCountries, searchAgencies, type PublicAgency } from "@/lib/domain/agencies";
import { MARKETS, type MemberRole } from "@/lib/domain/constants";
import { countryName } from "@/lib/domain/countries";
import { activeFacets, agencyFacetKeys, facetSpec, facetValue, type FacetKey, type FacetOption } from "@/lib/ui/facets";
import { readFilter } from "@/lib/ui/filter";
import { withQuery, type Query } from "@/lib/ui/query";

const facetLabels = {
  country: "country",
  city: "city",
  kind: "kind",
  market: "market",
  booking: "booking",
  state: "state",
  reviewed: "reviewed",
  sort: "sort",
} as const;

type ListedFacetKey = keyof typeof facetLabels;

const isListedFacet = (key: FacetKey): key is ListedFacetKey => key in facetLabels;

export async function AgencySearch({ query, path, roles = [] }: { query: Query; path: string; roles?: MemberRole[] }) {
  const filter = readFilter(agencyFilterSchema, query);
  const db = getDb();
  const settings = await getSettings();
  const [t, labels, { rows, total }, countries] = await Promise.all([getTranslations("directory"), getTranslations("labels"), getActor().then(async (actor) => searchAgencies(db, filter, settings, { hidden: actor ? await hiddenFrom(db, actor) : undefined })), listedCountries(db)]);
  const pageCount = Math.max(1, Math.ceil(total / AGENCIES_PER_PAGE));
  const minimum = settings["reputation.minimum_reviews"];
  const keys = agencyFacetKeys(roles);
  const open = activeFacets(filter, keys, "name");

  const facetOptions: Partial<Record<ListedFacetKey, FacetOption[]>> = {
    country: countries.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label)),
    kind: (["mother", "local"] as const).map((value) => ({ value, label: labels(`agencyKind.${value}`) })),
    market: MARKETS.map((value) => ({ value, label: labels(`job.${value}`) })),
    state: LISTING_STATES.map((value) => ({ value, label: t(`states.${value}`) })),
    booking: [{ value: "on_stay", label: t("onStay") }, { value: "direct", label: t("direct") }],
    sort: AGENCY_SORTS.map((value) => ({ value, label: t(`sorts.${value}`) })),
  };
  const facets = keys.filter(isListedFacet).map((key) => facetSpec(key, t(facetLabels[key]), facetOptions[key], facetValue(filter, key)));
  const filtered = Boolean(filter.q) || facets.some((facet) => facet.key !== "sort" && Boolean(facet.value));

  return (
    <>
      <FilterPanel
        action={path}
        ariaLabel={t("title")}
        search={{ name: "q", label: t("search"), value: filter.q }}
        facets={facets}
        summary={t("moreFilters")}
        applyLabel={t("apply")}
        anyLabel={t("any")}
        note={t("bookingHelp")}
        open={open}
      />

      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-4">
        <p role="status" className="figures font-medium">{t("results", { count: total })}</p>
        {filtered ? <Link className="link" href={path}>{t("clear")}</Link> : null}
      </div>
      {filter.sort === "reputation" ? <p className="mb-2 max-w-[70ch] text-sm text-soft">{t("sortNote", { minimum })}</p> : null}

      {rows.length === 0 ? <div className="mt-6"><EmptyState title={t("emptyTitle")}>{t("emptyBody")}</EmptyState></div> : (
        <ul className="border-t border-ink">
          {rows.map((agency) => <AgencyRow key={agency.id} agency={agency} href={`${path}/${agency.slug}`} />)}
        </ul>
      )}
      <Pagination
        page={filter.page} pageCount={pageCount} hrefFor={(page) => withQuery(path, query, { page })}
        labels={{ nav: t("pages.nav"), previous: t("pages.previous"), next: t("pages.next"), position: t("pages.position", { page: filter.page, total: pageCount }) }}
      />
    </>
  );
}

export async function AgencyRow({ agency, href, trailing }: { agency: PublicAgency; href: string; trailing?: React.ReactNode }) {
  const [t, labels] = await Promise.all([getTranslations("directory"), getTranslations("labels")]);
  const { reputation } = agency;
  return (
    <li className="relative grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-3 border-b border-line py-5 hover:bg-surface md:grid-cols-[1fr_13rem_14rem] md:gap-x-10 md:py-6 md:px-3">
      <div className="col-span-2 md:col-span-1">
        <h2 className="heading text-[1.5rem]">
          <Link href={href} className="decoration-gold decoration-1 underline-offset-[0.2em] after:absolute after:inset-0 hover:underline">{agency.name}</Link>
        </h2>
        <p className="mt-1 text-soft">{labels(`agencyKind.${agency.kind}`)}, {agency.city}, {countryName(agency.country)}</p>
        {agency.synthetic ? <p className="mt-2"><Chip>{t("synthetic")}</Chip></p> : null}
      </div>
      <Badge verified={agency.businessVerified} tone={agency.businessVerified ? "positive" : "neutral"}>{t(`states.${agency.businessVerified ? "verified" : agency.claimed ? "claimed" : "unclaimed"}`)}</Badge>
      <div className="flex items-center justify-end gap-2 md:gap-4">
        {reputation.average !== null ? (
          <>
            <RatingScale value={reputation.average} label={t("average", { score: reputation.average.toFixed(1), count: reputation.count })} />
            <span className="figures font-medium" aria-hidden>{reputation.average.toFixed(1)}</span>
            <span className="figures text-sm text-soft" aria-hidden>({reputation.count})</span>
          </>
        ) : (
          <span className="inline-flex items-center gap-2">
            <RatingScale value={0} dimmed label={t("reviews", { count: reputation.count })} />
            <span className="text-sm text-soft">{t("reviews", { count: reputation.count })}</span>
          </span>
        )}
        {trailing ? <span className="relative z-10">{trailing}</span> : null}
      </div>
    </li>
  );
}
