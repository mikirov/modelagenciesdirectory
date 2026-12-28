import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Chip, DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { PHOTOGRAPHERS_PER_PAGE, PHOTOGRAPHER_SORTS, photographerCountriesForStaff, searchPhotographersForStaff, staffPhotographerFilterSchema } from "@/lib/domain/photographers";
import { dateFormat } from "@/lib/i18n/format";
import { readFilter } from "@/lib/ui/filter";
import type { Query } from "@/lib/ui/query";

export default async function AdminPhotographersPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("users");
  const query = await searchParams;
  const filter = readFilter(staffPhotographerFilterSchema, query);
  const db = getDb();
  const [t, d, common, format, countries] = await Promise.all([
    getTranslations("admin"), getTranslations("directory"), getTranslations("admin.common"), dateFormat(actor), photographerCountriesForStaff(db),
  ]);
  const { rows, total } = await searchPhotographersForStaff(db, filter);
  const countryOptions = countries.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label));
  return (
    <>
      <PageHeader title={t("photographers.title")} intro={`${t("photographers.intro")} ${common("results", { count: total })}.`} actions={<ButtonLink href="/admin/photographers/new">{t("photographers.new")}</ButtonLink>} />
      <QueueFilters
        query={query}
        searchLabel={common("search")}
        inputs={[{ name: "city", label: d("city") }]}
        selects={[
          { name: "country", label: d("country"), options: countryOptions },
          { name: "visibility", label: t("photographers.visibility"), options: [{ value: "private", label: t("models.private") }, { value: "members", label: t("models.members") }] },
          { name: "archived", label: t("profiles.archivedFilter"), options: [{ value: "active", label: t("photographers.active") }, { value: "archived", label: t("profiles.archived") }] },
          { name: "claimable", label: t("profiles.claimableFilter"), options: [{ value: "true", label: t("profiles.yes") }, { value: "false", label: t("profiles.no") }] },
          { name: "relationship", label: t("photographers.relationship"), options: [{ value: "verified", label: t("photographers.hasRelationship") }, { value: "none", label: t("photographers.noRelationship") }] },
          { name: "sort", label: d("sort"), fallback: "name", options: PHOTOGRAPHER_SORTS.map((value) => ({ value, label: d(`sorts.${value}`) })) },
        ]}
      />
      {rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <DataTable caption={t("photographers.title")} rows={rows} rowKey={(row) => row.userId} columns={[
          { key: "name", header: t("photographers.name"), cell: (row) => <span className="inline-flex flex-wrap items-center gap-2"><Link className="link font-medium" href={`/admin/photographers/${row.userId}`}>{row.professionalName}</Link>{row.claimable ? <Chip>{t("profiles.claimable")}</Chip> : null}</span> },
          { key: "place", header: t("photographers.place"), cell: (row) => [row.city, countryName(row.country)].filter(Boolean).join(", ") },
          { key: "portfolio", header: t("photographers.portfolio"), cell: (row) => row.portfolioUrl && <a className="link" href={row.portfolioUrl} target="_blank" rel="noopener noreferrer nofollow">{new URL(row.portfolioUrl).hostname.replace(/^www\./, "")}</a> },
          { key: "visibility", header: t("photographers.visibility"), cell: (row) => <Badge tone={row.visibility === "members" ? "positive" : "neutral"}>{t(row.visibility === "members" ? "models.visible" : "models.hidden")}</Badge> },
          { key: "account", header: t("photographers.account"), cell: (row) => <><Link className="link font-medium" href={`/admin/users/${row.userId}`}>{row.ownerName}</Link><span className="block break-all text-sm text-soft">{row.ownerEmail}</span>{row.placeholder ? <Chip>{t("profiles.placeholder")}</Chip> : null}</> },
          { key: "relationship", header: t("photographers.relationship"), cell: (row) => <Badge tone={row.hasVerifiedRelationship ? "positive" : "neutral"}>{t(row.hasVerifiedRelationship ? "photographers.hasRelationship" : "photographers.noRelationship")}</Badge> },
          { key: "created", header: t("photographers.created"), cell: (row) => format.date(row.createdAt) },
          { key: "suspension", header: common("status"), cell: (row) => <span className="inline-flex flex-wrap items-center gap-2">{row.archived ? <Badge tone="caution">{t("profiles.archived")}</Badge> : null}<Badge tone={row.suspended ? "negative" : "positive"}>{t(row.suspended ? "photographers.suspended" : "photographers.active")}</Badge></span> },
        ]} />
      )}
      <QueuePages path="/admin/photographers" query={query} page={filter.page} total={total} size={PHOTOGRAPHERS_PER_PAGE} />
    </>
  );
}
