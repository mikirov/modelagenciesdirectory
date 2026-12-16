import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { Badge, DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { QUEUE_STATUSES, SUPPORT_TOPICS } from "@/lib/domain/constants";
import { isSupportTopic, SUPPORT_PAGE_SIZE, supportQueue } from "@/lib/domain/support";
import { dateFormat } from "@/lib/i18n/format";
import { one, oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export default async function AdminSupportPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("support");
  const query = await searchParams;
  const page = pageOf(query);
  const [t, common, topics, labels, format, { rows, total }] = await Promise.all([
    getTranslations("member.adminSupport"), getTranslations("admin.common"), getTranslations("member.support.topics"), getTranslations("labels.queue"), dateFormat(actor),
    supportQueue(getDb(), { status: oneOf(query, "status", QUEUE_STATUSES), topic: oneOf(query, "topic", SUPPORT_TOPICS), q: one(query, "q"), page }),
  ]);
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <QueueFilters query={query} selects={[
        { name: "status", label: common("status"), options: QUEUE_STATUSES.map((value) => ({ value, label: labels(value) })) },
        { name: "topic", label: t("topic"), options: SUPPORT_TOPICS.map((value) => ({ value, label: topics(value) })) },
      ]} />
      {rows.length === 0 ? <EmptyState title={common("none")} /> : (
        <DataTable caption={t("title")} rows={rows} rowKey={(row) => row.case.id} columns={[
          { key: "subject", header: t("subject"), cell: (row) => <Link className="link inline-flex min-h-11 items-center break-words font-medium" href={`/admin/support/${row.case.id}`}>{row.case.subject}</Link> },
          { key: "topic", header: t("topic"), cell: (row) => (isSupportTopic(row.case.topic) ? topics(row.case.topic) : row.case.topic) },
          { key: "from", header: t("from"), cell: (row) => <>{row.name}<span className="block break-all text-sm text-soft">{row.email}</span></> },
          { key: "updated", header: t("updated"), cell: (row) => format.dateTime(row.case.updatedAt) },
          { key: "status", header: common("status"), cell: (row) => <Badge tone={toneOf(row.case.status)}>{labels(row.case.status)}</Badge> },
        ]} />
      )}
      <QueuePages path="/admin/support" query={query} page={page} total={total} size={SUPPORT_PAGE_SIZE} />
    </>
  );
}
