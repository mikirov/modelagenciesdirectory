import type { ReactNode } from "react";
import { VerifiedIcon } from "./icons";

export type Tone = "neutral" | "positive" | "caution" | "negative";

const DOT: Record<Tone, string> = {
  neutral: "bg-control",
  positive: "bg-positive",
  caution: "bg-caution",
  negative: "bg-negative",
};

/** Status label. Meaning is always in the words; the dot only supports them. */
export function Badge({ tone = "neutral", verified = false, children }: { tone?: Tone; /** Shows the brand's seal in place of the dot. */ verified?: boolean; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-[0.8125rem] font-medium text-ink">
      {verified ? <VerifiedIcon className="size-[1.125rem] text-gold-text" /> : <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[tone]}`} />}
      {children}
    </span>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-block rounded-control bg-sunken px-2 py-0.5 text-[0.8125rem] text-ink">
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  intro,
  actions,
  back,
}: {
  title: ReactNode;
  intro?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="mb-8 md:mb-10">
      {back ? <div className="mb-3 text-sm">{back}</div> : null}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="max-w-[62ch]">
          <h1 className="display text-[2.125rem] md:text-[2.75rem]">{title}</h1>
          {intro ? <p className="mt-3 text-base text-soft">{intro}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
      </div>
    </div>
  );
}

export function Panel({
  title,
  intro,
  actions,
  children,
  className = "",
  id,
}: {
  title?: ReactNode;
  intro?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`rounded-card bg-surface p-5 ring-1 ring-line md:p-7 ${className}`}>
      {title ? (
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-4">
          <div className="max-w-[62ch]">
            <h2 className="caps text-[1.0625rem]">{title}</h2>
            {intro ? <p className="mt-1.5 text-sm text-soft">{intro}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

const NOTICE: Record<Tone, string> = {
  neutral: "border-gold",
  positive: "border-positive",
  caution: "border-caution",
  negative: "border-negative",
};

export function Notice({
  tone = "neutral",
  title,
  children,
  role,
  actions,
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  role?: "status" | "alert";
  actions?: ReactNode;
}) {
  return (
    <div role={role} className={`rounded-r-control border-l-[3px] bg-sunken px-5 py-4 ${NOTICE[tone]}`}>
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div className={`max-w-[70ch] ${title ? "mt-1" : ""}`}>{children}</div> : null}
      {actions ? <div className="mt-3 flex flex-wrap gap-3">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-card bg-sunken px-6 py-12 md:px-10">
      <p className="heading text-[1.375rem]">{title}</p>
      {children ? <p className="mt-2 max-w-[56ch] text-soft">{children}</p> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}

export function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <div aria-hidden className="load-bar mb-8 w-48" />
      <Skeleton className="h-10 w-2/5" />
      <Skeleton className="h-4 w-3/5" />
      <Skeleton className="mt-8 h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

export function Details({
  items,
  columns = 1,
}: {
  items: Array<{ label: ReactNode; value: ReactNode } | null | false | "" | undefined>;
  columns?: 1 | 2;
}) {
  const shown = items.filter((item): item is { label: ReactNode; value: ReactNode } => Boolean(item));
  return (
    <dl className={`grid gap-x-10 gap-y-4 ${columns === 2 ? "sm:grid-cols-2" : ""}`}>
      {shown.map((item, index) => (
        <div key={index}>
          <dt className="text-sm text-soft">{item.label}</dt>
          <dd className="mt-0.5 break-words">{item.value || "–"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Timeline({
  items,
}: {
  items: Array<{ key: string; title: ReactNode; at?: ReactNode; detail?: ReactNode; tone?: Tone }>;
}) {
  return (
    <ol className="relative space-y-6 border-l border-line pl-6">
      {items.map((item) => (
        <li key={item.key} className="relative">
          <span
            aria-hidden
            className={`absolute -left-[1.83rem] top-[0.45rem] size-2.5 rounded-full ring-4 ring-surface ${DOT[item.tone ?? "neutral"]}`}
          />
          <p className="font-medium">{item.title}</p>
          {item.at ? <p className="figures text-sm text-soft">{item.at}</p> : null}
          {item.detail ? <div className="mt-1 text-sm">{item.detail}</div> : null}
        </li>
      ))}
    </ol>
  );
}

export function Metric({
  label,
  value,
  note,
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div>
      <p className="text-sm text-soft">{label}</p>
      <p className="figures mt-1 text-[1.5rem] font-medium leading-tight">{value}</p>
      {note ? <p className="mt-1 text-sm text-soft">{note}</p> : null}
    </div>
  );
}

export function Accordion({ items }: { items: Array<{ key: string; title: ReactNode; body: ReactNode }> }) {
  return (
    <div className="divide-y divide-line border-y border-line">
      {items.map((item) => (
        <details key={item.key} className="group">
          <summary className="flex list-none items-center justify-between gap-6 py-4 text-base font-medium [&::-webkit-details-marker]:hidden">
            {item.title}
            <span aria-hidden className="relative size-3 shrink-0">
              <span className="absolute left-0 top-1/2 h-px w-3 bg-ink" />
              <span className="absolute left-1/2 top-0 h-3 w-px bg-ink transition-transform group-open:scale-y-0" />
            </span>
          </summary>
          <div className="max-w-[66ch] pb-6 text-soft">{item.body}</div>
        </details>
      ))}
    </div>
  );
}

export function Tabs({
  items,
  current,
  label,
}: {
  items: Array<{ href: string; label: ReactNode; key: string }>;
  current: string;
  label: string;
}) {
  return (
    <nav aria-label={label} className="mb-5 overflow-x-auto border-b border-line [scrollbar-width:none] sm:mb-7 [&::-webkit-scrollbar]:hidden">
      <ul className="flex gap-5 sm:gap-7">
        {items.map((item) => (
          <li key={item.key}>
            <a
              href={item.href}
              aria-current={item.key === current ? "page" : undefined}
              className="-mb-px block whitespace-nowrap border-b-2 border-transparent py-2.5 text-[0.9375rem] text-soft hover:text-ink aria-[current=page]:border-ink aria-[current=page]:font-medium aria-[current=page]:text-ink sm:py-3 sm:text-base"
            >
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "right";
  sortHref?: string;
  sorted?: "ascending" | "descending";
}

/** Data table. On phones each row becomes a labelled block instead of scrolling sideways. */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
}: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
}) {
  return (
    <table className="w-full border-collapse text-left">
      <caption className="sr-only">{caption}</caption>
      <thead className="hidden md:table-header-group">
        <tr className="border-b border-ink">
          {columns.map((column) => (
            <th
              key={column.key}
              scope="col"
              aria-sort={column.sorted}
              className={`py-2.5 pr-5 text-sm font-medium text-soft last:pr-0 ${column.align === "right" ? "text-right" : ""}`}
            >
              {column.sortHref ? (
                <a href={column.sortHref} className="hover:text-ink">
                  {column.header}
                  <span aria-hidden>{column.sorted === "ascending" ? " ↑" : column.sorted === "descending" ? " ↓" : ""}</span>
                </a>
              ) : (
                column.header
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="block md:table-row-group">
        {rows.map((row) => (
          <tr key={rowKey(row)} className="block border-b border-line py-4 md:table-row md:py-0">
            {columns.map((column) => (
              <td
                key={column.key}
                className={`figures flex justify-between gap-6 py-1 align-top md:table-cell md:py-3.5 md:pr-5 md:last:pr-0 ${column.align === "right" ? "md:text-right" : ""}`}
              >
                <span className="text-sm text-soft md:hidden">{column.header}</span>
                <span className="min-w-0 text-right md:[text-align:inherit]">{column.cell(row)}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Pagination({
  page,
  pageCount,
  hrefFor,
  labels,
}: {
  page: number;
  pageCount: number;
  hrefFor: (page: number) => string;
  labels: { nav: string; previous: string; next: string; position: string };
}) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label={labels.nav} className="figures mt-8 flex items-center justify-between gap-6">
      {page > 1 ? (
        <a className="link py-2" rel="prev" href={hrefFor(page - 1)}>{labels.previous}</a>
      ) : (
        <span />
      )}
      <span className="text-soft">{labels.position}</span>
      {page < pageCount ? (
        <a className="link py-2" rel="next" href={hrefFor(page + 1)}>{labels.next}</a>
      ) : (
        <span />
      )}
    </nav>
  );
}
