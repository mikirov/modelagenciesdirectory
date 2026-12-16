import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SearchIcon } from "@/components/ui/icons";
import type { FacetSpec } from "@/lib/ui/facets";

export function FilterPanel({
  action,
  search,
  facets,
  summary,
  applyLabel,
  anyLabel,
  note,
  open,
  ariaLabel,
}: {
  action: string;
  search: { name: string; label: string; value?: string };
  facets: FacetSpec[];
  summary: string;
  applyLabel: string;
  anyLabel: string;
  note?: ReactNode;
  open: boolean;
  ariaLabel?: string;
}) {
  return (
    <form method="get" action={action} role="search" aria-label={ariaLabel} className="mb-10">
      <div className="flex items-end gap-3">
        <label className="min-w-0 flex-1 space-y-1.5">
          <span className="block text-sm">{search.label}</span>
          <input type="search" name={search.name} defaultValue={search.value} maxLength={100} className="control" />
        </label>
        <Button type="submit"><SearchIcon className="size-4" />{applyLabel}</Button>
      </div>
      {/* Folded on phones, so results start on the first screen. Always open on wide screens. */}
      <details className="filters mt-3" open={open}>
        <summary className="inline-flex min-h-11 items-center underline decoration-gold decoration-1 underline-offset-[0.3em]">{summary}</summary>
        <div className="mt-2 grid grid-cols-2 items-end gap-x-3 gap-y-4 lg:grid-cols-4 lg:gap-x-4">
          {facets.map((facet) => <FacetControl key={facet.key} facet={facet} anyLabel={anyLabel} />)}
        </div>
        {note ? <p className="mt-3 text-sm text-soft">{note}</p> : null}
      </details>
    </form>
  );
}

function FacetControl({ facet, anyLabel }: { facet: FacetSpec; anyLabel: string }) {
  if (facet.kind === "toggle") {
    const toggleValue = facet.toggleValue ?? "1";
    return (
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" name={facet.key} value={toggleValue} defaultChecked={facet.value === toggleValue} className="size-5 shrink-0 accent-ink" />
        {facet.label}
      </label>
    );
  }
  return (
    <label className="space-y-1.5">
      <span className="block text-sm">{facet.label}</span>
      {facet.kind === "select" ? (
        <select name={facet.key} defaultValue={facet.value ?? ""} className="control">
          {facet.any ? <option value="">{anyLabel}</option> : null}
          {facet.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : (
        <input name={facet.key} defaultValue={facet.value} maxLength={facet.maxLength} className="control" />
      )}
    </label>
  );
}
