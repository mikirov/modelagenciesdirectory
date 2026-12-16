import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { QueuePages } from "@/components/admin/filters";
import { ButtonLink } from "@/components/ui/button";
import { Badge, DataTable, EmptyState, Metric, Notice, PageHeader } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { formatMoney } from "@/lib/domain/money";
import { myReports, myTotals, REPORTS_PER_PAGE } from "@/lib/domain/reports";
import { dateFormat } from "@/lib/i18n/format";
import { can } from "@/lib/permissions/check";
import { pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("finance.list"))("title") };
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [actor, settings, query] = await Promise.all([requireActor(), getSettings(), searchParams]);
  const db = getDb();
  const page = pageOf(query);
  const [{ rows, total }, totals] = await Promise.all([myReports(db, actor.userId, page), myTotals(db, actor.userId)]);
  const allowed = can(actor, "submit_report", settings);
  // Someone who already has reports can always read them, also after a membership ends.
  if (!allowed && total === 0) await requireCapability("submit_report");
  const [t, amounts, labels, format, locale] = await Promise.all([getTranslations("finance.list"), getTranslations("finance.amount"), getTranslations("labels"), dateFormat(actor), getLocale()]);
  const add = <ButtonLink href="/app/reports/new">{t("new")}</ButtonLink>;
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} actions={allowed && total > 0 ? add : null} />
      {allowed ? null : <div className="mb-8"><Notice tone="caution">{t("closed")}</Notice></div>}
      {total === 0 ? <EmptyState title={t("empty")} action={add}>{t("emptyBody")}</EmptyState> : (
        <div className="space-y-12">
          {totals.length > 0 ? (
            <section>
              <h2 className="heading text-[1.5rem]">{t("totals")}</h2>
              <p className="mt-1.5 max-w-[62ch] text-sm text-soft">{t("totalsIntro")}</p>
              <div className="mt-5 space-y-5">
                {totals.map((sum) => {
                  const money = (value: string) => formatMoney(value, sum.currency, locale);
                  return (
                    <section key={sum.currency} className="rounded-[3px] bg-surface p-5 ring-1 ring-line md:p-7">
                      <h3 className="mb-5 flex flex-wrap items-baseline justify-between gap-3 font-semibold">{t("totalsIn", { currency: sum.currency })}<span className="figures text-sm font-normal text-soft">{t("reports", { count: sum.reports })}</span></h3>
                      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
                        <Metric label={amounts("gross")} value={money(sum.grossAmount)} note={amounts("grossNote")} />
                        <Metric label={amounts("invoiced")} value={money(sum.invoicedAmount)} note={amounts("invoicedNote")} />
                        <Metric label={amounts("received")} value={money(sum.receivedAmount)} note={amounts("receivedNote")} />
                        <Metric label={amounts("outstanding")} value={money(sum.outstandingAmount)} note={amounts("outstandingNote")} />
                        <Metric label={amounts("net")} value={money(sum.netAmount)} note={amounts("netNote")} />
                      </div>
                    </section>
                  );
                })}
              </div>
            </section>
          ) : null}
          <section>
            <h2 className="heading mb-4 text-[1.5rem]">{t("reportsTitle")}</h2>
            <DataTable
              caption={t("reportsTitle")} rows={rows} rowKey={(row) => row.id}
              columns={[
                { key: "job", header: t("job"), cell: (row) => <span className="block md:text-left"><Link className="link break-words font-medium" href={`/app/reports/${row.id}`}>{row.reference}</Link><span className="block text-sm text-soft">{[labels(`job.${row.category}`), row.agencyName, `${row.city}, ${countryName(row.country, locale)}`].filter(Boolean).join(", ")}</span></span> },
                { key: "period", header: t("period"), cell: (row) => format.day(row.startsOn) },
                { key: "status", header: t("status"), cell: (row) => <Badge tone={toneOf(row.status)}>{labels(`report.${row.status}`)}</Badge> },
                { key: "gross", header: amounts("gross"), align: "right", cell: (row) => <span className="whitespace-nowrap">{formatMoney(row.grossAmount, row.currency, locale)}</span> },
                { key: "outstanding", header: amounts("outstanding"), align: "right", cell: (row) => <span className="whitespace-nowrap">{formatMoney(row.outstandingAmount, row.currency, locale)}</span> },
                { key: "net", header: amounts("net"), align: "right", cell: (row) => <span className="whitespace-nowrap">{formatMoney(row.netAmount, row.currency, locale)}</span> },
              ]}
            />
            <QueuePages path="/app/reports" query={query} page={page} total={total} size={REPORTS_PER_PAGE} />
          </section>
        </div>
      )}
    </>
  );
}
