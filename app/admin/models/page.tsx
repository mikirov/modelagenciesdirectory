import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { Badge, DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { getSettings } from "@/lib/auth/session";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { MODELS_PER_PAGE, MODEL_SORTS, modelCountriesForStaff, searchModelsForStaff, staffModelFilterSchema } from "@/lib/domain/models";
import { dateFormat } from "@/lib/i18n/format";
import { readFilter } from "@/lib/ui/filter";
import type { Query } from "@/lib/ui/query";

export default async function AdminModelsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("users");
  const query = await searchParams;
  const filter = readFilter(staffModelFilterSchema, query);
  const db = getDb();
  const [t, d, common, format, settings, countries] = await Promise.all([
    getTranslations("admin"), getTranslations("directory"), getTranslations("admin.common"), dateFormat(actor), getSettings(), modelCountriesForStaff(db),
  ]);
  const { rows, total } = await searchModelsForStaff(db, settings, filter);
  const countryOptions = countries.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label));
  return (
    <>
      <PageHeader title={t("models.title")} intro={`${t("models.intro")} ${common("results", { count: total })}.`} />
      <QueueFilters
        query={query}
        searchLabel={t("models.name")}
        inputs={[{ name: "city", label: d("city") }]}
        selects={[
          { name: "country", label: d("country"), options: countryOptions },
          { name: "visibility", label: t("models.visibility"), options: [{ value: "private", label: t("models.private") }, { value: "members", label: t("models.members") }] },
          { name: "verifiedWork", label: t("models.work"), options: [{ value: "1", label: t("models.yes") }] },
          { name: "reviewed", label: t("models.reviews"), options: [{ value: "1", label: t("models.yes") }] },
          { name: "sort", label: d("sort"), fallback: "name", options: MODEL_SORTS.map((value) => ({ value, label: d(`sorts.${value}`) })) },
        ]}
      />
      {rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <DataTable caption={t("models.title")} rows={rows} rowKey={(row) => row.id} columns={[
          { key: "name", header: t("models.name"), cell: (row) => <span className="font-medium">{row.professionalName}</span> },
          { key: "place", header: t("models.place"), cell: (row) => [row.city, countryName(row.country)].filter(Boolean).join(", ") },
          { key: "visibility", header: t("models.visibility"), cell: (row) => <Badge tone={row.visibility === "members" ? "positive" : "neutral"}>{t(row.visibility === "members" ? "models.visible" : "models.hidden")}</Badge> },
          { key: "account", header: t("models.account"), cell: (row) => <><Link className="link font-medium" href={`/admin/users/${row.userId}`}>{row.ownerName}</Link><span className="block break-all text-sm text-soft">{row.ownerEmail}</span></> },
          { key: "work", header: t("models.work"), cell: (row) => <Badge tone={row.verifiedWork ? "positive" : "neutral"}>{t(row.verifiedWork ? "models.verified" : "models.notVerified")}</Badge> },
          { key: "reviews", header: t("models.reviews"), cell: (row) => row.reviewCount },
          { key: "created", header: t("models.created"), cell: (row) => format.date(row.createdAt) },
          { key: "suspension", header: common("status"), cell: (row) => <Badge tone={row.suspended ? "negative" : "positive"}>{t(row.suspended ? "models.suspended" : "models.active")}</Badge> },
        ]} />
      )}
      <QueuePages path="/admin/models" query={query} page={filter.page} total={total} size={MODELS_PER_PAGE} />
    </>
  );
}
