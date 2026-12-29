import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AgencySourceLink, ApproveAgencyButton } from "@/components/admin/agency-approval";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { OpButton } from "@/components/form/op-button";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Chip, DataTable, EmptyState, Notice, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb, schema } from "@/lib/db";
import { AGENCIES_PER_PAGE, searchAgenciesForStaff, staffAgencyFilterSchema, type StaffAgency } from "@/lib/domain/agencies";
import { agencySources, awaitingApprovalCount } from "@/lib/domain/agency-imports";
import { countryName } from "@/lib/domain/countries";
import { readFilter } from "@/lib/ui/filter";
import type { Query } from "@/lib/ui/query";

export default async function AdminAgenciesPage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireStaff("claims");
  const query = await searchParams;
  const filter = readFilter(staffAgencyFilterSchema, query);
  const db = getDb();
  const [{ rows, total }, [t, common, d, labels, countries]] = await Promise.all([
    searchAgenciesForStaff(db, filter),
    Promise.all([
      getTranslations("admin"), getTranslations("admin.common"), getTranslations("directory"), getTranslations("labels"),
      db.selectDistinct({ country: schema.agencyProfiles.country }).from(schema.agencyProfiles).then((rows) => rows.map((row) => row.country)),
    ]),
  ]);
  const countryOptions = countries.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label));
  const reviewing = filter.approval === "waiting";
  const [waiting, sources] = await Promise.all([
    reviewing ? 0 : awaitingApprovalCount(db),
    reviewing ? agencySources(db, rows.map((row) => row.id)) : null,
  ]);
  return (
    <>
      <PageHeader title={t("agencies.title")} intro={`${t("agencies.listIntro")} ${common("results", { count: total })}.`} actions={<ButtonLink href="/admin/agencies/new">{t("agencies.new")}</ButtonLink>} />
      {waiting > 0 ? (
        <div className="mb-6"><Notice title={t("agencies.waitingTitle", { count: waiting })}>
          {t("agencies.waitingBody")} <Link className="link" href="/admin/agencies?approval=waiting">{t("agencies.review")}</Link>
        </Notice></div>
      ) : null}
      <QueueFilters
        query={query}
        searchLabel={common("search")}
        selects={[
          { name: "country", label: d("country"), options: countryOptions },
          { name: "kind", label: t("agencies.kind"), options: (["mother", "local"] as const).map((value) => ({ value, label: labels(`agencyKind.${value}`) })) },
          { name: "listed", label: t("agencies.listed"), options: [{ value: "true", label: t("agencies.visible") }, { value: "false", label: t("agencies.hidden") }] },
          { name: "state", label: common("status"), options: (["unclaimed", "claimed", "verified"] as const).map((value) => ({ value, label: d(`states.${value}`) })) },
          { name: "approval", label: t("agencies.approval"), options: [{ value: "waiting", label: t("agencies.waiting") }] },
          { name: "archived", label: t("profiles.archivedFilter"), options: [{ value: "active", label: t("models.active") }, { value: "archived", label: t("profiles.archived") }] },
          { name: "claimable", label: t("profiles.claimableFilter"), options: [{ value: "true", label: t("profiles.yes") }, { value: "false", label: t("profiles.no") }] },
          { name: "sort", label: d("sort"), fallback: reviewing ? "importance" : "name", options: [{ value: "importance", label: t("agencies.importance") }, { value: "name", label: d("sorts.name") }, { value: "newest", label: d("sorts.newest") }, { value: "updated", label: d("sorts.updated") }] },
        ]}
      />
      {reviewing && rows.length > 0 ? (
        <div className="mb-6">
          <OpButton
            action="/api/v1/admin/agencies/approve" body={{ ids: rows.map((row) => row.id) }} label={t("agencies.approvePage", { count: rows.length })}
            confirm={{ title: t("agencies.approvePageTitle", { count: rows.length }), body: t("agencies.approveBody"), confirmLabel: t("agencies.approve") }}
          />
        </div>
      ) : null}
      {rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <DataTable caption={t("agencies.title")} rows={rows} rowKey={(row) => row.id} columns={[
          { key: "name", header: t("agencies.name"), cell: (row) => <span className="inline-flex flex-wrap items-center gap-2"><Link className="link font-medium" href={`/admin/agencies/${row.id}`}>{row.name}</Link>{row.archived ? <Badge tone="caution">{t("profiles.archived")}</Badge> : null}{row.claimable ? <Chip>{t("profiles.claimable")}</Chip> : null}</span> },
          { key: "kind", header: t("agencies.kind"), cell: (row) => labels(`agencyKind.${row.kind}`) },
          { key: "place", header: t("agencies.city"), cell: (row) => `${row.city}, ${countryName(row.country)}` },
          { key: "state", header: common("status"), cell: (row) => <Badge verified={row.businessVerified} tone={row.claimed ? "positive" : "neutral"}>{d(`states.${row.businessVerified ? "verified" : row.claimed ? "claimed" : "unclaimed"}`)}</Badge> },
          ...(sources ? [
            { key: "website", header: t("agencies.website"), cell: (row: StaffAgency) => (row.website ? <a className="link break-all" href={row.website} target="_blank" rel="noreferrer">{new URL(row.website).hostname.replace(/^www\./, "")}</a> : common("notProvided")) },
            { key: "source", header: t("agencies.source"), cell: (row: StaffAgency) => <AgencySourceLink source={sources.get(row.id)} /> },
            { key: "approve", header: t("agencies.approval"), cell: (row: StaffAgency) => <ApproveAgencyButton id={row.id} name={row.name} /> },
          ] : [
            { key: "listed", header: t("agencies.visible"), cell: (row: StaffAgency) => (row.listed ? t("agencies.visible") : t("agencies.hidden")) },
          ]),
        ]} />
      )}
      <QueuePages path="/admin/agencies" query={query} page={filter.page} total={total} size={AGENCIES_PER_PAGE} />
    </>
  );
}
