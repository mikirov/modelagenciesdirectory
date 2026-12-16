import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { SearchIcon } from "@/components/ui/icons";
import { Badge, Chip, EmptyState, Pagination } from "@/components/ui/primitives";
import { RatingScale } from "@/components/ui/rating";
import { getSettings } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { AGENCIES_PER_PAGE, agencyFilterSchema, AGENCY_SORTS, LISTING_STATES, listedCountries, searchAgencies, type PublicAgency } from "@/lib/domain/agencies";
import { MARKETS } from "@/lib/domain/constants";
import { countryName } from "@/lib/domain/countries";
import { withQuery, type Query } from "@/lib/ui/query";

/** Unusable values in the address are ignored one by one, so an old link still shows results. */
function readFilter(query: Query) {
  const clean = Object.fromEntries(Object.entries(query).filter(([, value]) => typeof value === "string" && value !== ""));
  const result = agencyFilterSchema.safeParse(clean);
  if (result.success) return result.data;
  for (const issue of result.error.issues) delete clean[String(issue.path[0])];
  return agencyFilterSchema.parse(clean);
}

export async function AgencySearch({ query, path }: { query: Query; path: string }) {
  const filter = readFilter(query);
  const db = getDb();
  const settings = await getSettings();
  const [t, labels, { rows, total }, countries] = await Promise.all([getTranslations("directory"), getTranslations("labels"), searchAgencies(db, filter, settings), listedCountries(db)]);
  const pageCount = Math.max(1, Math.ceil(total / AGENCIES_PER_PAGE));
  const minimum = settings["reputation.minimum_reviews"];
  const advanced = Boolean(filter.city || filter.market || filter.booking || filter.state || filter.reviewed);
  const filtered = advanced || Boolean(filter.q || filter.country || filter.kind);

  const select = (name: string, label: string, value: string | undefined, options: Array<{ value: string; label: string }>, any = true) => (
    <label className="space-y-1.5">
      <span className="block text-sm">{label}</span>
      <select name={name} defaultValue={value ?? ""} className="control">
        {any ? <option value="">{t("any")}</option> : null}
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );

  return (
    <>
      <form method="get" action={path} role="search" aria-label={t("title")} className="mb-10">
        <div className="flex items-end gap-3">
          <label className="min-w-0 flex-1 space-y-1.5">
            <span className="block text-sm">{t("search")}</span>
            <input type="search" name="q" defaultValue={filter.q} maxLength={100} className="control" />
          </label>
          <Button type="submit"><SearchIcon className="size-4" />{t("apply")}</Button>
        </div>
        {/* Folded on phones, so results start on the first screen. Always open on wide screens. */}
        <details className="filters mt-3" open={advanced || Boolean(filter.country || filter.kind) || filter.sort !== "name"}>
          <summary className="inline-flex min-h-11 items-center underline decoration-gold decoration-1 underline-offset-[0.3em]">{t("moreFilters")}</summary>
          <div className="mt-2 grid grid-cols-2 items-end gap-x-3 gap-y-4 lg:grid-cols-4 lg:gap-x-4">
            {select("country", t("country"), filter.country, countries.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label)))}
            <label className="space-y-1.5">
              <span className="block text-sm">{t("city")}</span>
              <input name="city" defaultValue={filter.city} maxLength={80} className="control" />
            </label>
            {select("kind", t("kind"), filter.kind, (["local", "mother"] as const).map((value) => ({ value, label: labels(`agencyKind.${value}`) })))}
            {select("market", t("market"), filter.market, MARKETS.map((value) => ({ value, label: labels(`job.${value}`) })))}
            {select("state", t("state"), filter.state, LISTING_STATES.map((value) => ({ value, label: t(`states.${value}`) })))}
            {select("booking", t("booking"), filter.booking, [{ value: "on_stay", label: t("onStay") }, { value: "direct", label: t("direct") }])}
            {select("sort", t("sort"), filter.sort, AGENCY_SORTS.map((value) => ({ value, label: t(`sorts.${value}`) })), false)}
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" name="reviewed" value="1" defaultChecked={filter.reviewed === "1"} className="size-5 shrink-0 accent-ink" />
              {t("reviewed")}
            </label>
          </div>
          <p className="mt-3 text-sm text-soft">{t("bookingHelp")}</p>
        </details>
      </form>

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
        ) : <span className="text-sm text-soft">{t("reviews", { count: reputation.count })}</span>}
        {trailing ? <span className="relative z-10">{trailing}</span> : null}
      </div>
    </li>
  );
}
