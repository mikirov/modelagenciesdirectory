import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { SearchIcon } from "@/components/ui/icons";
import { EmptyState, Pagination } from "@/components/ui/primitives";
import { RatingSummary } from "@/components/ui/rating-summary";
import { getDb } from "@/lib/db";
import { getSettings } from "@/lib/auth/session";
import { reputationOf } from "@/lib/domain/reputation";
import { countryName } from "@/lib/domain/countries";
import {
  PUBLIC_DIRECTORY_PAGE_SIZE, publicDirectoryCountries, publicDirectoryPath, publicSummaryFilterSchema, publicSummaryPath,
  searchPublicDirectory, type PublicMemberType,
} from "@/lib/domain/public-directory";
import { readFilter } from "@/lib/ui/filter";
import { withQuery, type Query } from "@/lib/ui/query";

const COPY_NAMESPACE = {
  agency: "directory.public.agencies",
  model: "directory.public.models",
  photographer: "directory.public.photographers",
  brand: "directory.public.brands",
} as const;

export async function PublicDirectoryList({ type, query, country, path: listPath }: { type: PublicMemberType; query: Query; country?: string; path?: string }) {
  const read = readFilter(publicSummaryFilterSchema, query);
  const filter = country ? { ...read, country } : read;
  const db = getDb();
  const settings = await getSettings();
  const path = listPath ?? publicDirectoryPath(type);
  const [shared, copy, pages, { rows, total }, countries] = await Promise.all([
    getTranslations("directory.public.shared"),
    getTranslations(COPY_NAMESPACE[type]),
    getTranslations("directory.pages"),
    searchPublicDirectory(db, type, filter),
    country ? Promise.resolve<string[]>([]) : publicDirectoryCountries(db, type),
  ]);
  const labels = await getTranslations("labels");
  const ratings = await reputationOf(db, type, rows.map((row) => row.id), settings["reputation.minimum_reviews"]);
  const pageCount = Math.max(1, Math.ceil(total / PUBLIC_DIRECTORY_PAGE_SIZE));
  const filtered = Boolean(read.q) || (!country && Boolean(read.country)) || Boolean(read.kind);
  const countryOptions = countries
    .map((value) => ({ value, label: countryName(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <>
      <form method="get" action={path} role="search" aria-label={copy("title")} className="mb-6 sm:mb-10">
        <div className={`flex flex-wrap items-end gap-2 md:grid md:gap-4 ${country ? "md:grid-cols-[minmax(0,1fr)_12rem_auto]" : type === "agency" ? "md:grid-cols-[minmax(0,1fr)_12rem_12rem_auto]" : "md:grid-cols-[minmax(0,1fr)_16rem_auto]"}`}>
          <label className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] space-y-1.5 md:basis-auto md:order-1">
            <span className="block text-sm">{shared("name")}</span>
            <input type="search" name="q" defaultValue={filter.q} placeholder={copy("searchPlaceholder")} maxLength={100} enterKeyHint="search" className="control" />
          </label>
          <Button type="submit" aria-label={shared("search")} className="order-2 shrink-0 px-3 md:order-3 md:px-5"><SearchIcon className="size-4" /><span className="hidden md:inline">{shared("search")}</span></Button>
          {country ? null : (
            <label className="order-3 w-full space-y-1.5 md:order-2 md:w-auto">
              <span className="block text-sm">{shared("country")}</span>
              <select name="country" defaultValue={filter.country ?? ""} className="control">
                <option value="">{shared("any")}</option>
                {countryOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          )}
          {type === "agency" ? (
            <label className="order-4 w-full space-y-1.5 md:order-2 md:w-auto">
              <span className="block text-sm">{shared("agencyKind")}</span>
              <select name="kind" defaultValue={filter.kind ?? ""} className="control">
                <option value="">{shared("anyKind")}</option>
                <option value="mother">{labels("agencyKind.mother")}</option>
                <option value="local">{labels("agencyKind.local")}</option>
              </select>
            </label>
          ) : null}
        </div>
      </form>

      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3 sm:mb-6">
        <p role="status" className="figures font-medium">{shared("results", { count: total })}</p>
        {filtered ? <Link className="link" href={path}>{shared("clear")}</Link> : null}
      </div>

      {rows.length === 0 ? <EmptyState title={copy("emptyTitle")}>{copy("emptyBody")}</EmptyState> : (
        <ul className="grid grid-cols-2 gap-3 sm:gap-x-6 sm:gap-y-8 lg:grid-cols-4">
          {rows.map((summary) => {
            const logo = type === "agency" || type === "brand";
            return (
              <li key={summary.id}>
                <Link href={publicSummaryPath(summary)} className="group block h-full rounded-[1.1rem] bg-surface p-2.5 ring-1 ring-line transition-colors hover:ring-ink sm:rounded-card sm:p-3">
                  <div className="overflow-hidden rounded-control bg-sunken">
                    {summary.imageFileId ? (
                      <img
                        src={`/api/media/${summary.imageFileId}`}
                        alt={summary.name}
                        width={320}
                        height={400}
                        loading="lazy"
                        className={logo ? "aspect-[4/3] w-full object-contain p-2.5 sm:p-3" : "aspect-[4/5] w-full object-cover"}
                      />
                    ) : (
                      <div aria-hidden className={`grid w-full place-items-center bg-sunken ${logo ? "aspect-[4/3]" : "aspect-[4/5]"}`}>
                        <span className="display text-[2.25rem] text-control/60 sm:text-[3rem]">{summary.name.trim().charAt(0).toUpperCase()}</span>
                      </div>
                    )}
                  </div>
                  <h2 className="heading mt-2.5 text-[1.05rem] leading-tight decoration-gold underline-offset-4 group-hover:underline sm:mt-4 sm:text-[1.375rem]">{summary.name}</h2>
                  <p className="mt-0.5 text-sm text-soft sm:mt-1 sm:text-base">{[summary.city, countryName(summary.country)].filter(Boolean).join(", ")}</p>
                  <div className="mt-1.5">
                    <RatingSummary average={ratings.get(summary.id)?.average ?? null} count={ratings.get(summary.id)?.count ?? 0} label={`${summary.name}: ${(ratings.get(summary.id)?.average ?? 0).toFixed(1)} out of 5, ${ratings.get(summary.id)?.count ?? 0} reviews`} />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <Pagination
        page={filter.page}
        pageCount={pageCount}
        hrefFor={(page) => withQuery(path, country ? { ...query, country: undefined } : query, { page })}
        labels={{ nav: pages("nav"), previous: pages("previous"), next: pages("next"), position: pages("position", { page: filter.page, total: pageCount }) }}
      />
    </>
  );
}
