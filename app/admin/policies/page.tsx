import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Badge, DataTable, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { policyOverview } from "@/lib/domain/policies";
import { dateFormat } from "@/lib/i18n/format";

export default async function PoliciesPage() {
  const actor = await requireStaff("policies");
  const [t, titles, format, rows] = await Promise.all([getTranslations("platform.policies"), getTranslations("legal.titles"), dateFormat(actor), policyOverview(getDb())]);
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <DataTable caption={t("title")} rows={rows} rowKey={(row) => row.slug} columns={[
        { key: "policy", header: t("policy"), cell: (row) => <Link className="link font-medium" href={`/admin/policies/${row.slug}`}>{titles(row.slug)}</Link> },
        { key: "published", header: t("published"), cell: ({ published }) => (published ? <>{t("version", { version: published.version })}{published.publishedAt ? <span className="block text-sm text-soft">{t("publishedAt", { date: format.date(published.publishedAt) })}</span> : null}</> : t("noPublished")) },
        { key: "reviewed", header: t("reviewed"), cell: ({ published }) => <Badge tone={published?.legallyReviewed ? "positive" : "caution"}>{published?.legallyReviewed ? t("reviewed") : t("notReviewed")}</Badge> },
        { key: "draft", header: t("draft"), cell: ({ draft }) => (draft ? t("draftVersion", { version: draft.version }) : <span className="text-soft">{t("noDraft")}</span>) },
      ]} />
    </>
  );
}
