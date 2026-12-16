import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { Badge, DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { MEMBER_ROLES } from "@/lib/domain/constants";
import { PEOPLE_FILTERS, PEOPLE_PER_PAGE, searchPeople } from "@/lib/domain/people";
import { one, oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export default async function PeoplePage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireStaff("users");
  const query = await searchParams;
  const page = pageOf(query);
  const [t, common, labels, { rows, total }] = await Promise.all([
    getTranslations("platform.people"), getTranslations("admin.common"), getTranslations("labels"),
    searchPeople(getDb(), { q: one(query, "q"), role: oneOf(query, "role", MEMBER_ROLES), status: oneOf(query, "status", PEOPLE_FILTERS), page }),
  ]);
  const none = <span className="text-soft">{t("none")}</span>;
  return (
    <>
      <PageHeader title={t("title")} intro={`${t("intro")} ${common("results", { count: total })}.`} />
      <QueueFilters query={query} selects={[
        { name: "role", label: common("role"), options: MEMBER_ROLES.map((value) => ({ value, label: labels(`role.${value}`) })) },
        { name: "status", label: t("access"), options: PEOPLE_FILTERS.map((value) => ({ value, label: t(`statuses.${value}`) })) },
      ]} />
      {rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <DataTable caption={t("title")} rows={rows} rowKey={(row) => row.id} columns={[
          { key: "name", header: t("name"), cell: (row) => (
            <span className="inline-flex items-center gap-3">
              {row.photoFileId ? <img src={`/api/media/${row.photoFileId}`} alt={row.name} width={40} height={40} loading="lazy" className="size-10 shrink-0 rounded-control bg-sunken object-cover ring-1 ring-line" /> : null}
              <span><Link className="link font-medium" href={`/admin/users/${row.id}`}>{row.name}</Link><span className="block break-all text-sm text-soft">{row.email}</span></span>
            </span>
          ) },
          { key: "access", header: t("access"), cell: (row) => (
            <span className="inline-flex flex-col items-end gap-1 md:items-start">
              <Badge tone={row.suspendedAt ? "negative" : row.emailVerified ? "positive" : "caution"}>{row.suspendedAt ? t("statuses.suspended") : row.emailVerified ? t("active") : t("statuses.unconfirmed")}</Badge>
              {row.staffRoles.length > 0 ? <span className="text-sm text-soft">{t("statuses.staff")}</span> : null}
            </span>
          ) },
          { key: "roles", header: t("roles"), cell: (row) => (row.roles.length === 0 ? none : row.roles.map((role) => <span key={role} className="block">{labels(`role.${role}`)}</span>)) },
          { key: "applications", header: t("applications"), cell: (row) => (row.applications.length === 0 ? none : <span className="inline-flex flex-col items-end gap-1 md:items-start">{row.applications.map((item) => <Badge key={item.id} tone={toneOf(item.status)}>{labels(`application.${item.status}`)}</Badge>)}</span>) },
          { key: "memberships", header: t("memberships"), cell: (row) => (row.memberships.length === 0 ? none : <span className="inline-flex flex-col items-end gap-1 md:items-start">{row.memberships.map((item) => <Badge key={item.product} tone={toneOf(item.status)}>{labels(`membership.${item.status}`)}</Badge>)}</span>) },
        ]} />
      )}
      <QueuePages path="/admin/users" query={query} page={page} total={total} size={PEOPLE_PER_PAGE} />
    </>
  );
}
