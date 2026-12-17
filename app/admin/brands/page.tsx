import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Chip, DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { BRANDS_PER_PAGE, BRAND_SORTS, brandCountriesForStaff, searchBrandsForStaff, staffBrandFilterSchema } from "@/lib/domain/brands";
import { countryName } from "@/lib/domain/countries";
import { dateFormat } from "@/lib/i18n/format";
import { readFilter } from "@/lib/ui/filter";
import type { Query } from "@/lib/ui/query";

export default async function AdminBrandsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("users");
  const query = await searchParams;
  const filter = readFilter(staffBrandFilterSchema, query);
  const db = getDb();
  const [t, d, common, format, countries] = await Promise.all([
    getTranslations("admin"), getTranslations("directory"), getTranslations("admin.common"), dateFormat(actor), brandCountriesForStaff(db),
  ]);
  const { rows, total } = await searchBrandsForStaff(db, filter);
  const countryOptions = countries.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label));
  return (
    <>
      <PageHeader title={t("brands.title")} intro={`${t("brands.intro")} ${common("results", { count: total })}.`} actions={<ButtonLink href="/admin/brands/new">{t("brands.new")}</ButtonLink>} />
      <QueueFilters
        query={query}
        searchLabel={common("search")}
        selects={[
          { name: "country", label: d("country"), options: countryOptions },
          { name: "visibility", label: t("brands.visibility"), options: [{ value: "private", label: t("profiles.private") }, { value: "members", label: t("profiles.members") }] },
          { name: "archived", label: t("profiles.archivedFilter"), options: [{ value: "active", label: t("brands.active") }, { value: "archived", label: t("profiles.archived") }] },
          { name: "claimable", label: t("profiles.claimableFilter"), options: [{ value: "true", label: t("profiles.yes") }, { value: "false", label: t("profiles.no") }] },
          { name: "sort", label: d("sort"), fallback: "name", options: BRAND_SORTS.map((value) => ({ value, label: d(`sorts.${value}`) })) },
        ]}
      />
      {rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <DataTable caption={t("brands.title")} rows={rows} rowKey={(row) => row.userId} columns={[
          { key: "name", header: t("brands.companyName"), cell: (row) => <span className="inline-flex flex-wrap items-center gap-2"><Link className="link font-medium" href={`/admin/brands/${row.userId}`}>{row.companyName}</Link>{row.claimable ? <Chip>{t("profiles.claimable")}</Chip> : null}</span> },
          { key: "country", header: t("brands.country"), cell: (row) => countryName(row.country) },
          { key: "representative", header: t("brands.representativeName"), cell: (row) => <>{row.representativeName}<span className="block text-sm text-soft">{row.position}</span></> },
          { key: "visibility", header: t("brands.visibility"), cell: (row) => <Badge tone={row.visibility === "members" ? "positive" : "neutral"}>{t(row.visibility === "members" ? "brands.visible" : "brands.hidden")}</Badge> },
          { key: "account", header: t("brands.account"), cell: (row) => <><Link className="link font-medium" href={`/admin/users/${row.userId}`}>{row.ownerName}</Link><span className="block break-all text-sm text-soft">{row.ownerEmail}</span>{row.placeholder ? <Chip>{t("profiles.placeholder")}</Chip> : null}</> },
          { key: "created", header: t("brands.created"), cell: (row) => format.date(row.createdAt) },
          { key: "status", header: common("status"), cell: (row) => <span className="inline-flex flex-wrap items-center gap-2">{row.archived ? <Badge tone="caution">{t("profiles.archived")}</Badge> : null}<Badge tone={row.suspended ? "negative" : "positive"}>{t(row.suspended ? "brands.suspended" : "brands.active")}</Badge></span> },
        ]} />
      )}
      <QueuePages path="/admin/brands" query={query} page={filter.page} total={total} size={BRANDS_PER_PAGE} />
    </>
  );
}
