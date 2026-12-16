import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { SearchIcon } from "@/components/ui/icons";
import { EmptyState, Pagination } from "@/components/ui/primitives";
import { getDb } from "@/lib/db";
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
  const path = listPath ?? publicDirectoryPath(type);
  const [shared, copy, pages, { rows, total }, countries] = await Promise.all([
    getTranslations("directory.public.shared"),
    getTranslations(COPY_NAMESPACE[type]),
    getTranslations("directory.pages"),
    searchPublicDirectory(db, type, filter),
    country ? Promise.resolve<string[]>([]) : publicDirectoryCountries(db, type),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / PUBLIC_DIRECTORY_PAGE_SIZE));
  const filtered = Boolean(read.q) || (!country && Boolean(read.country));
  const countryOptions = countries
    .map((value) => ({ value, label: countryName(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <>
      <form method="get" action={path} role="search" aria-label={copy("title")} className="mb-10">
        <div className={`grid items-end gap-4 ${country ? "md:grid-cols-[minmax(0,1fr)_auto]" : "md:grid-cols-[minmax(0,1fr)_16rem_auto]"}`}>
          <label className="space-y-1.5">
            <span className="block text-sm">{shared("name")}</span>
            <input type="search" name="q" defaultValue={filter.q} placeholder={copy("searchPlaceholder")} maxLength={100} enterKeyHint="search" className="control" />
          </label>
          {country ? null : (
            <label className="space-y-1.5">
              <span className="block text-sm">{shared("country")}</span>
              <select name="country" defaultValue={filter.country ?? ""} className="control">
                <option value="">{shared("any")}</option>
                {countryOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          )}
          <Button type="submit"><SearchIcon className="size-4" />{shared("search")}</Button>
        </div>
      </form>

      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-4">
        <p role="status" className="figures font-medium">{shared("results", { count: total })}</p>
        {filtered ? <Link className="link" href={path}>{shared("clear")}</Link> : null}
      </div>

      {rows.length === 0 ? <EmptyState title={copy("emptyTitle")}>{copy("emptyBody")}</EmptyState> : (
        <ul className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {rows.map((summary) => (
            <li key={summary.id}>
              <Link href={publicSummaryPath(summary)} className="group block rounded-card bg-surface p-3 ring-1 ring-line transition-colors hover:ring-ink">
                <div className="overflow-hidden rounded-control bg-sunken">
                  {summary.imageFileId ? (
                    <img
                      src={`/api/media/${summary.imageFileId}`}
                      alt={summary.name}
                      width={320}
                      height={400}
                      loading="lazy"
                      className="aspect-[4/5] w-full object-cover"
                    />
                  ) : <div aria-hidden className="aspect-[4/5] w-full" />}
                </div>
                <h2 className="heading mt-4 text-[1.375rem] decoration-gold underline-offset-4 group-hover:underline">{summary.name}</h2>
                <p className="mt-1 text-soft">{countryName(summary.country)}</p>
              </Link>
            </li>
          ))}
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
