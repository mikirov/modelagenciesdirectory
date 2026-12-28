import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { DataTable, EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { AUDIT_PER_PAGE, auditChoices, auditPage } from "@/lib/domain/audit-log";
import { isIsoDate } from "@/lib/domain/dates";
import { dateFormat } from "@/lib/i18n/format";
import { one, pageOf, withQuery, type Query } from "@/lib/ui/query";

const PATH = "/admin/audit";
/** Records with a page of their own in administration. */
const PAGES: Record<string, (id: string) => string> = {
  user: (id) => `/admin/users/${id}`, application: (id) => `/admin/applications/${id}`, agency: (id) => `/admin/agencies/${id}`, dispute: (id) => `/admin/cases/${id}`,
  agency_review: (id) => `/admin/reviews/agency/${id}`, model_review: (id) => `/admin/reviews/model/${id}`, photographer_review: (id) => `/admin/reviews/photographer/${id}`, brand_review: (id) => `/admin/reviews/brand/${id}`, setting: () => "/admin/settings", notification_template: () => "/admin/settings",
};
const shown = (value: unknown): string => (value === null ? "null" : typeof value === "object" ? JSON.stringify(value) : String(value));

export default async function AuditPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("audit");
  const query = await searchParams;
  const page = pageOf(query);
  const day = (key: string) => {
    const value = one(query, key);
    return value && isIsoDate(value) ? value : undefined;
  };
  const db = getDb();
  const [t, common, format, choices, { rows, total }] = await Promise.all([
    getTranslations("platform.audit"), getTranslations("admin.common"), dateFormat(actor), auditChoices(db),
    auditPage(db, { action: one(query, "action"), person: one(query, "q"), entityType: one(query, "entity"), entityId: one(query, "id")?.trim(), from: day("from"), to: day("to"), timeZone: actor.timeZone, page }),
  ]);
  // Actions come from the code. One without a name yet is shown as it is stored, never hidden.
  const action = (value: string) => (t.has(`actions.${value}` as "actions.role.revoke") ? t(`actions.${value}` as "actions.role.revoke") : value);
  const entity = (value: string) => (t.has(`entities.${value}` as "entities.user") ? t(`entities.${value}` as "entities.user") : value);
  const filtered = ["action", "q", "entity", "id", "from", "to"].some((key) => one(query, key));
  return (
    <>
      <PageHeader title={t("title")} intro={`${t("intro")} ${t("times", { zone: actor.timeZone })}`} />
      <QueueFilters
        query={query} searchLabel={t("person")}
        selects={[
          { name: "action", label: t("action"), options: choices.actions.map((value) => ({ value, label: action(value) })).sort((a, b) => a.label.localeCompare(b.label)) },
          { name: "entity", label: t("entity"), options: choices.entities.map((value) => ({ value, label: entity(value) })).sort((a, b) => a.label.localeCompare(b.label)) },
        ]}
        inputs={[{ name: "id", label: t("entityId") }, { name: "from", label: t("from"), type: "date" }, { name: "to", label: t("to"), type: "date" }]}
      />
      <p className="mb-5 flex flex-wrap gap-x-6 gap-y-1 text-soft"><span>{common("results", { count: total })}</span>{filtered ? <Link className="link text-ink" href={PATH}>{t("clear")}</Link> : null}</p>
      {rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <DataTable caption={t("title")} rows={rows} rowKey={({ entry }) => String(entry.id)} columns={[
          { key: "when", header: t("when"), cell: ({ entry }) => <span className="md:whitespace-nowrap">{format.dateTime(entry.createdAt)}</span> },
          { key: "action", header: t("action"), cell: ({ entry }) => action(entry.action) },
          { key: "person", header: t("person"), cell: ({ entry, name, email }) => (entry.actorId ? <>{name ?? entry.actorId}<span className="block break-all text-sm text-soft">{email}</span>{entry.asStaff ? <span className="block text-sm text-soft">{t("asStaff")}</span> : null}</> : t("system")) },
          { key: "record", header: t("record"), cell: ({ entry }) => {
            const to = PAGES[entry.entityType];
            return (
              <>
                {to ? <Link className="link" href={to(entry.entityId)}>{entity(entry.entityType)}</Link> : entity(entry.entityType)}
                <Link className="mt-0.5 block break-all text-sm text-soft hover:underline" href={withQuery(PATH, {}, { entity: entry.entityType, id: entry.entityId })}><span className="sr-only">{t("allOf")}: </span>{entry.entityId}</Link>
              </>
            );
          } },
          { key: "reason", header: t("reason"), cell: ({ entry }) => (
            <span className="block space-y-1 md:max-w-[26rem]">
              {entry.reason ? <span className="block whitespace-pre-line break-words">{entry.reason}</span> : null}
              {Object.entries(entry.details).map(([key, value]) => <span key={key} className="block break-all text-sm text-soft">{key}: {shown(value)}</span>)}
            </span>
          ) },
        ]} />
      )}
      <QueuePages path={PATH} query={query} page={page} total={total} size={AUDIT_PER_PAGE} />
    </>
  );
}
