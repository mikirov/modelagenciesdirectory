import { getTranslations } from "next-intl/server";
import { QueuePages } from "@/components/admin/filters";
import { Badge, DataTable, EmptyState, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { getSettings } from "@/lib/auth/session";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { SALES_PAGE_SIZE, salesOverview } from "@/lib/domain/sales";
import { dateFormat } from "@/lib/i18n/format";
import { formatPrice } from "@/lib/i18n/money";
import { documentNumber } from "@/lib/sales/document";
import { sofia } from "@/lib/sales/sofia-time";
import { pageOf, type Query } from "@/lib/ui/query";

export default async function SalesPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("billing");
  const query = await searchParams;
  const page = pageOf(query);
  const [t, labels, format, settings, { rows, total, months, exceptions }] = await Promise.all([
    getTranslations("admin.sales"), getTranslations("labels"), dateFormat(actor), getSettings(), salesOverview(getDb(), page),
  ]);
  const thisMonth = sofia(new Date()).month;
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <div className="space-y-9">
        {settings["sales.shop_number"] ? null : <Notice tone="caution" title={t("off")}>{t("offBody")}</Notice>}
        {exceptions.length > 0 ? (
          <Panel title={t("exceptions")} intro={t("exceptionsIntro")}>
            <ul className="divide-y divide-line">
              {exceptions.map((row) => (
                <li key={row.stripeInvoiceId} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
                  <span>{t(`reason.${row.reason}`)}<span className="block break-all text-sm text-soft">{row.stripeInvoiceId}</span></span>
                  <span className="figures">{formatPrice(row.amount)}, {format.date(row.paidAt)}</span>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <Panel title={t("months")} intro={t("monthsIntro")}>
          {months.length === 0 ? <p className="text-soft">{t("noSales")}</p> : (
            <DataTable caption={t("months")} rows={months} rowKey={(row) => row.month} columns={[
              { key: "month", header: t("month"), cell: (row) => <span className="figures">{row.month}</span> },
              { key: "count", header: t("count"), cell: (row) => <span className="figures">{row.count}</span> },
              { key: "amount", header: t("total"), cell: (row) => <span className="figures">{formatPrice(row.amount)}</span> },
              { key: "refunded", header: t("refunded"), cell: (row) => <span className="figures">{formatPrice(row.refunded)}</span> },
              { key: "file", header: t("file"), align: "right", cell: (row) => (row.file
                ? <a className="link" href={`/api/sales/audit/${row.month}`}>{t("download", { version: row.file.version ?? 1 })}<span className="sr-only"> {row.month}</span></a>
                : <span className="text-soft">{row.count === 0 ? t("refundsOnly") : row.month === thisMonth ? t("notYet") : t("notPrepared")}</span>) },
            ]} />
          )}
        </Panel>
        {rows.length === 0 ? <EmptyState title={t("noSales")} /> : (
          <DataTable caption={t("documents")} rows={rows} rowKey={(row) => row.sale.id} columns={[
            { key: "number", header: t("number"), cell: ({ sale }) => <span className="figures">{documentNumber(sale.documentNumber)}{sale.livemode ? null : <span className="ml-2"><Badge tone="caution">{t("test")}</Badge></span>}<span className="block text-sm text-soft">{sale.orderNumber}</span></span> },
            { key: "paid", header: t("paid"), cell: ({ sale }) => <span className="figures">{sofia(sale.paidAt).date}</span> },
            { key: "member", header: t("customer"), cell: ({ sale }) => sale.buyerName || t("noName") },
            { key: "product", header: t("product"), cell: ({ sale }) => labels(`product.${sale.product}`) },
            { key: "amount", header: t("total"), cell: ({ sale }) => <span className="figures">{formatPrice(sale.amount)}</span> },
            { key: "email", header: t("email"), cell: (row) => (row.emailedAt ? format.date(row.emailedAt) : t("notSent")) },
            { key: "open", header: t("document"), align: "right", cell: (row) => (row.storedAt ? <a className="link" href={`/api/sales/${row.sale.id}`} target="_blank" rel="noopener noreferrer">{t("open")}<span className="sr-only"> {documentNumber(row.sale.documentNumber)}</span></a> : t("notStored")) },
          ]} />
        )}
        <QueuePages path="/admin/sales" query={query} page={page} total={total} size={SALES_PAGE_SIZE} />
      </div>
    </>
  );
}
