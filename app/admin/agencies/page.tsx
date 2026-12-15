import { asc, count, ilike } from "drizzle-orm";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { ButtonLink } from "@/components/ui/button";
import { Badge, DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb, schema } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { one, pageOf, type Query } from "@/lib/ui/query";

const SIZE = 50;

export default async function AdminAgenciesPage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireStaff("claims");
  const query = await searchParams;
  const page = pageOf(query);
  const q = one(query, "q");
  const table = schema.agencyProfiles;
  const where = q ? ilike(table.name, `%${q.replace(/[\\%_]/g, "\\$&")}%`) : undefined;
  const db = getDb();
  const [t, labels, d, rows, [total]] = await Promise.all([
    getTranslations("admin"), getTranslations("labels"), getTranslations("directory"),
    db.select().from(table).where(where).orderBy(asc(table.name)).limit(SIZE).offset((page - 1) * SIZE), db.select({ n: count() }).from(table).where(where),
  ]);
  return (
    <>
      <PageHeader title={t("agencies.title")} intro={t("common.results", { count: total?.n ?? 0 })} actions={<ButtonLink href="/admin/agencies/new">{t("agencies.new")}</ButtonLink>} />
      <QueueFilters query={query} selects={[]} />
      {rows.length === 0 ? <EmptyState title={t("common.none")} /> : (
        <DataTable caption={t("agencies.title")} rows={rows} rowKey={(row) => row.id} columns={[
          { key: "name", header: t("agencies.name"), cell: (row) => <Link className="link font-medium" href={`/admin/agencies/${row.id}`}>{row.name}</Link> },
          { key: "kind", header: t("agencies.kind"), cell: (row) => labels(`agencyKind.${row.kind}`) },
          { key: "place", header: t("agencies.city"), cell: (row) => `${row.city}, ${countryName(row.country)}` },
          { key: "state", header: t("common.status"), cell: (row) => <Badge tone={row.claimedAt ? "positive" : "neutral"}>{d(`states.${row.businessVerifiedAt ? "verified" : row.claimedAt ? "claimed" : "unclaimed"}`)}</Badge> },
          { key: "listed", header: t("agencies.visible"), cell: (row) => (row.listed ? t("agencies.visible") : t("agencies.hidden")) },
        ]} />
      )}
      <QueuePages path="/admin/agencies" query={query} page={page} total={total?.n ?? 0} size={SIZE} />
    </>
  );
}
