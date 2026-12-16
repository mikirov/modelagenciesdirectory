import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/primitives";
import { one, withQuery, type Query } from "@/lib/ui/query";

/** Plain GET form: filters live in the address, so views can be bookmarked and shared. */
export async function QueueFilters({
  query,
  search = true,
  searchLabel,
  inputs = [],
  keep = [],
  selects,
}: {
  query: Query;
  search?: boolean;
  searchLabel?: string;
  /** Extra fields, for example dates. */
  inputs?: Array<{ name: string; label: string; type?: "text" | "date" }>;
  /** Parts of the address that are not fields but have to survive, for example the open tab. */
  keep?: string[];
  selects: Array<{ name: string; label: string; options: Array<{ value: string; label: string }>; fallback?: string }>;
}) {
  const t = await getTranslations("admin.common");
  return (
    <form method="get" className="mb-7 flex flex-wrap items-end gap-4">
      {keep.map((name) => (one(query, name) ? <input key={name} type="hidden" name={name} value={one(query, name)} /> : null))}
      {search ? (
        <label className="w-full space-y-1.5 sm:w-64">
          <span className="block text-sm">{searchLabel ?? t("search")}</span>
          <input name="q" type="search" defaultValue={one(query, "q")} placeholder={t("searchHelp")} className="control" />
        </label>
      ) : null}
      {selects.map((select) => (
        <label key={select.name} className="space-y-1.5">
          <span className="block text-sm">{select.label}</span>
          <select name={select.name} defaultValue={one(query, select.name) ?? select.fallback ?? ""} className="control">
            <option value={select.fallback ? "all" : ""}>{t("all")}</option>
            {select.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      ))}
      {inputs.map((input) => (
        <label key={input.name} className="space-y-1.5">
          <span className="block text-sm">{input.label}</span>
          <input name={input.name} type={input.type ?? "text"} defaultValue={one(query, input.name)} className="control" />
        </label>
      ))}
      <Button type="submit" variant="secondary">{t("filter")}</Button>
    </form>
  );
}

export async function QueuePages({ path, query, page, total, size }: { path: string; query: Query; page: number; total: number; size: number }) {
  const t = await getTranslations("admin.common");
  const pageCount = Math.max(1, Math.ceil(total / size));
  return (
    <Pagination
      page={page} pageCount={pageCount} hrefFor={(next) => withQuery(path, query, { page: next })}
      labels={{ nav: t("pages"), previous: t("previous"), next: t("next"), position: t("position", { page, total: pageCount }) }}
    />
  );
}
