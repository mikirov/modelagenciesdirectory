import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { Badge, DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { QUEUE_STATUSES, reportQueue, REPORTS_PER_PAGE } from "@/lib/domain/reports";
import { dateFormat } from "@/lib/i18n/format";
import { one, oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export default async function AdminReportsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("reports");
  const query = await searchParams;
  const page = pageOf(query);
  // A search without a chosen status looks everywhere.
  const status = one(query, "status") === "all" ? undefined : (oneOf(query, "status", ["waiting", ...QUEUE_STATUSES]) ?? (one(query, "q") ? undefined : "waiting"));
  const [t, common, labels, format, { rows, total }] = await Promise.all([getTranslations("finance.admin"), getTranslations("admin.common"), getTranslations("labels"), dateFormat(actor), reportQueue(getDb(), { status, q: one(query, "q"), page })]);
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <QueueFilters query={query} selects={[{ name: "status", label: common("status"), fallback: "waiting", options: [{ value: "waiting", label: t("waiting") }, ...QUEUE_STATUSES.map((value) => ({ value, label: labels(`report.${value}`) }))] }]} />
      <p role="status" className="figures mb-4 text-soft">{common("results", { count: total })}</p>
      {rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <DataTable
          caption={t("title")} rows={rows} rowKey={(row) => row.id}
          columns={[
            { key: "reference", header: t("reference"), cell: (row) => <Link className="link break-words font-medium" href={`/admin/reports/${row.id}`}>{row.reference}</Link> },
            { key: "member", header: t("member"), cell: (row) => row.name },
            { key: "category", header: t("category"), cell: (row) => labels(`job.${row.category}`) },
            { key: "version", header: t("version"), cell: (row) => row.version },
            { key: "status", header: common("status"), cell: (row) => <Badge tone={toneOf(row.status)}>{labels(`report.${row.status}`)}</Badge> },
            { key: "at", header: common("submitted"), cell: (row) => (row.submittedAt ? format.dateTime(row.submittedAt) : "") },
          ]}
        />
      )}
      <QueuePages path="/admin/reports" query={query} page={page} total={total} size={REPORTS_PER_PAGE} />
    </>
  );
}
