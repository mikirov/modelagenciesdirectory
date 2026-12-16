import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { Badge, Chip, DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { applicationQueue, PAGE_SIZE } from "@/lib/domain/applications";
import { ADULT_AGE, APPLICATION_STATUSES, MEMBER_ROLES } from "@/lib/domain/constants";
import { ageOn, today } from "@/lib/domain/dates";
import { dateFormat } from "@/lib/i18n/format";
import { one, oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

const STATUSES = APPLICATION_STATUSES.filter((status) => status !== "draft");

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("applications");
  const query = await searchParams;
  const page = pageOf(query);
  const status = one(query, "status") === "all" ? undefined : (oneOf(query, "status", STATUSES) ?? (one(query, "q") ? undefined : "submitted"));
  const [t, labels, format, { rows, total }] = await Promise.all([
    getTranslations("admin"), getTranslations("labels"), dateFormat(actor),
    applicationQueue(getDb(), { status, role: oneOf(query, "role", MEMBER_ROLES), q: one(query, "q"), page }),
  ]);
  return (
    <>
      <PageHeader title={t("applications.title")} intro={t("common.results", { count: total })} />
      <QueueFilters
        query={query}
        selects={[
          { name: "status", label: t("common.status"), fallback: "submitted", options: STATUSES.map((value) => ({ value, label: labels(`application.${value}`) })) },
          { name: "role", label: t("common.role"), options: MEMBER_ROLES.map((value) => ({ value, label: labels(`role.${value}`) })) },
        ]}
      />
      {rows.length === 0 ? <EmptyState title={t("common.none")}>{t("common.noneBody")}</EmptyState> : (
        <DataTable
          caption={t("applications.title")} rows={rows} rowKey={(row) => row.id}
          columns={[
            { key: "name", header: t("common.applicant"), cell: (row) => (
              <span className="inline-flex flex-wrap items-center gap-3">
                {row.profileImageFileId ? <img src={`/api/media/${row.profileImageFileId}`} alt={row.name} width={32} height={32} loading="lazy" className="size-8 shrink-0 rounded-control bg-sunken object-cover ring-1 ring-line" /> : null}
                <Link className="link font-medium" href={`/admin/applications/${row.id}`}>{row.name}</Link>
                {row.dateOfBirth && ageOn(row.dateOfBirth, today()) < ADULT_AGE ? <Chip>{t("applications.under18")}</Chip> : null}
                {row.assignedTo === actor.userId ? <span className="text-sm text-soft">{t("common.assigned")}</span> : null}
              </span>
            ) },
            { key: "role", header: t("common.role"), cell: (row) => labels(`role.${row.role}`) },
            { key: "status", header: t("common.status"), cell: (row) => <Badge tone={toneOf(row.status)}>{labels(`application.${row.status}`)}</Badge> },
            { key: "at", header: t("common.submitted"), cell: (row) => (row.submittedAt ? format.dateTime(row.submittedAt) : "") },
          ]}
        />
      )}
      <QueuePages path="/admin/applications" query={query} page={page} total={total} size={PAGE_SIZE} />
    </>
  );
}
