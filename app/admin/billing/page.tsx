import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { OpButton } from "@/components/form/op-button";
import type { FieldSpec } from "@/components/form/types";
import { Badge, DataTable, EmptyState, Metric, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { BILLING_PAGE_SIZE, membershipList } from "@/lib/domain/billing";
import { MEMBERSHIP_STATUSES, PRODUCTS } from "@/lib/domain/constants";
import { dateFormat } from "@/lib/i18n/format";
import { one, oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export default async function BillingPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("billing");
  const query = await searchParams;
  const page = pageOf(query);
  const [t, labels, format, { rows, total, totals }] = await Promise.all([
    getTranslations("admin"), getTranslations("labels"), dateFormat(actor),
    membershipList(getDb(), { status: oneOf(query, "status", MEMBERSHIP_STATUSES), product: oneOf(query, "product", PRODUCTS), q: one(query, "q"), page }),
  ]);
  const reason: FieldSpec = { name: "reason", label: t("common.reason"), type: "textarea", required: true, maxLength: 2000 };
  return (
    <>
      <PageHeader title={t("billing.title")} intro={t("billing.intro")} />
      <div className="mb-9 grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-6">
        {MEMBERSHIP_STATUSES.map((status) => <Metric key={status} label={labels(`membership.${status}`)} value={totals.find((item) => item.status === status)?.n ?? 0} />)}
      </div>
      <QueueFilters query={query} selects={[
        { name: "status", label: t("common.status"), options: MEMBERSHIP_STATUSES.map((value) => ({ value, label: labels(`membership.${value}`) })) },
        { name: "product", label: t("billing.product"), options: PRODUCTS.map((value) => ({ value, label: labels(`product.${value}`) })) },
      ]} />
      {rows.length === 0 ? <EmptyState title={t("common.none")} /> : (
        <DataTable caption={t("billing.title")} rows={rows} rowKey={(row) => row.membership.id} columns={[
          { key: "member", header: t("billing.member"), cell: (row) => <>{row.name}<span className="block break-all text-sm text-soft">{row.email}</span></> },
          { key: "product", header: t("billing.product"), cell: (row) => <>{labels(`product.${row.membership.product}`)}{row.membership.freePassId ? <span className="block text-sm text-soft">{t("billing.free")}</span> : null}</> },
          { key: "status", header: t("common.status"), cell: (row) => <Badge tone={toneOf(row.membership.status)}>{row.membership.status === "active" && row.membership.cancelAtPeriodEnd && !row.membership.freePassId ? t("billing.ending") : labels(`membership.${row.membership.status}`)}</Badge> },
          { key: "end", header: t("billing.period"), cell: (row) => (row.membership.currentPeriodEnd ? format.date(row.membership.currentPeriodEnd) : "") },
          { key: "actions", header: t("common.open"), align: "right", cell: ({ membership }) => {
            if (membership.freePassId) return <Link className="link" href="/admin/free-access">{t("billing.free")}</Link>;
            const path = `/api/v1/admin/memberships/${membership.id}`;
            return (
              <span className="inline-flex flex-wrap justify-end gap-x-4">
                <OpButton action={`${path}/sync`} label={t("billing.sync")} variant="tertiary" />
                {membership.status === "active" && !membership.cancelAtPeriodEnd ? <OpButton action={`${path}/cancel`} label={t("billing.cancel")} variant="tertiary" confirm={{ title: t("billing.cancelTitle"), body: t("billing.cancelBody"), confirmLabel: t("billing.cancel"), fields: [reason] }} /> : null}
                {["active", "past_due"].includes(membership.status) ? <OpButton action={`${path}/refund`} label={t("billing.refund")} variant="tertiary" confirm={{ title: t("billing.refundTitle"), body: t("billing.refundBody"), confirmLabel: t("billing.refund"), fields: [reason] }} /> : null}
              </span>
            );
          } },
        ]} />
      )}
      <QueuePages path="/admin/billing" query={query} page={page} total={total} size={BILLING_PAGE_SIZE} />
    </>
  );
}
