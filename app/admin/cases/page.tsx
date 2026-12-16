import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueuePages } from "@/components/admin/filters";
import { Badge, DataTable, EmptyState, PageHeader, Panel, Tabs } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { caseQueue, CASES_PER_PAGE, decidedCases } from "@/lib/domain/cases";
import { namesOf } from "@/lib/domain/names";
import { dateFormat } from "@/lib/i18n/format";
import type { Actor } from "@/lib/permissions/check";
import { one, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export default async function CaseQueuePage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("cases");
  const query = await searchParams;
  const view = one(query, "view") === "decided" ? "decided" : "open";
  const [t, p] = await Promise.all([getTranslations("admin.cases"), getTranslations("platform.cases")]);
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <Tabs label={p("tabs")} current={view} items={[{ key: "open", href: "/admin/cases", label: p("open") }, { key: "decided", href: "/admin/cases?view=decided", label: p("decided") }]} />
      {view === "open" ? <OpenCases actor={actor} /> : <Decided actor={actor} query={query} />}
    </>
  );
}

async function OpenCases({ actor }: { actor: Actor }) {
  const [t, p, common, labels, format, { disputes, appeals }] = await Promise.all([
    getTranslations("admin.cases"), getTranslations("platform.cases"), getTranslations("admin.common"), getTranslations("labels"), dateFormat(actor), caseQueue(getDb()),
  ]);
  const names = await namesOf(getDb(), disputes.map((row) => row.dispute.assignedTo));
  if (disputes.length + appeals.length === 0) return <EmptyState title={t("none")} />;
  return (
    <div className="space-y-6">
      <Panel title={t("disputes")}>
        {disputes.length === 0 ? <p className="text-soft">{common("none")}</p> : (
          <DataTable caption={t("disputes")} rows={disputes} rowKey={(row) => row.dispute.id} columns={[
            { key: "review", header: t("review"), cell: (row) => <Link className="link font-medium" href={`/admin/cases/${row.dispute.id}`}>{row.title}</Link> },
            { key: "about", header: p("about"), cell: (row) => row.target },
            { key: "status", header: common("status"), cell: (row) => <Badge tone={toneOf(row.dispute.status)}>{labels(`case.${row.dispute.status}`)}</Badge> },
            { key: "mine", header: p("assigned"), cell: (row) => (row.dispute.assignedTo === actor.userId ? common("assigned") : (names.get(row.dispute.assignedTo ?? "") ?? <span className="text-soft">{p("nobody")}</span>)) },
            { key: "at", header: p("opened"), cell: (row) => format.dateTime(row.dispute.createdAt) },
          ]} />
        )}
      </Panel>
      <Panel title={t("appeals")}>
        {appeals.length === 0 ? <p className="text-soft">{common("none")}</p> : (
          <DataTable caption={t("appeals")} rows={appeals} rowKey={(row) => row.appeal.id} columns={[
            { key: "review", header: t("review"), cell: (row) => <Link className="link font-medium" href={`/admin/cases/${row.appeal.disputeId}`}>{row.title}</Link> },
            { key: "about", header: p("about"), cell: (row) => row.target },
            { key: "status", header: common("status"), cell: (row) => <span className="inline-flex flex-col items-end gap-1 md:items-start"><Badge tone={toneOf(row.appeal.status)}>{labels(`case.${row.appeal.status}`)}</Badge>{row.decidedBy === actor.userId ? <span className="text-sm text-soft">{p("mine")}</span> : null}</span> },
            { key: "at", header: p("opened"), cell: (row) => format.dateTime(row.appeal.createdAt) },
          ]} />
        )}
      </Panel>
    </div>
  );
}

async function Decided({ actor, query }: { actor: Actor; query: Query }) {
  const page = pageOf(query);
  const [t, p, labels, format, { rows, total }] = await Promise.all([getTranslations("admin.cases"), getTranslations("platform.cases"), getTranslations("labels.disputeOutcome"), dateFormat(actor), decidedCases(getDb(), page)]);
  if (rows.length === 0) return <EmptyState title={p("noDecided")} />;
  return (
    <>
      <DataTable caption={p("decided")} rows={rows} rowKey={(row) => row.dispute.id} columns={[
        { key: "review", header: t("review"), cell: (row) => <Link className="link font-medium" href={`/admin/cases/${row.dispute.id}`}>{row.title}</Link> },
        { key: "about", header: p("about"), cell: (row) => row.target },
        { key: "outcome", header: p("outcome"), cell: (row) => labels(row.dispute.outcome!) },
        { key: "at", header: p("decided"), cell: (row) => (row.dispute.decidedAt ? format.dateTime(row.dispute.decidedAt) : "") },
      ]} />
      <QueuePages path="/admin/cases" query={query} page={page} total={total} size={CASES_PER_PAGE} />
    </>
  );
}
