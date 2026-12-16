import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { OpButton } from "@/components/form/op-button";
import type { FieldSpec } from "@/components/form/types";
import { Badge, Details, EmptyState, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { QUEUE_STATUSES } from "@/lib/domain/constants";
import { erasureBlockers } from "@/lib/domain/erasure";
import { requestQueue, REQUESTS_PER_PAGE } from "@/lib/domain/privacy";
import { dateFormat } from "@/lib/i18n/format";
import { oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

const KINDS = ["correction", "deletion", "restriction", "export"] as const;

export default async function AdminPrivacyPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("privacy");
  const query = await searchParams;
  const page = pageOf(query);
  const db = getDb();
  const [t, common, labels, errors, format, { rows, total }] = await Promise.all([
    getTranslations("member.adminPrivacy"), getTranslations("admin.common"), getTranslations("labels"), getTranslations("errors"), dateFormat(actor),
    requestQueue(db, actor, { status: oneOf(query, "status", QUEUE_STATUSES), kind: oneOf(query, "kind", KINDS), page }),
  ]);
  const items = await Promise.all(rows.map(async (row) => ({ ...row, blockers: row.request.kind === "deletion" && row.request.status !== "closed" ? await erasureBlockers(db, row.request.userId) : [] })));
  const resolution: FieldSpec = { name: "resolution", label: t("resolution"), help: t("resolutionHelp"), type: "textarea", required: true, maxLength: 2000 };
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <QueueFilters query={query} search={false} selects={[
        { name: "status", label: common("status"), options: QUEUE_STATUSES.map((value) => ({ value, label: labels(`queue.${value}`) })) },
        { name: "kind", label: t("kind"), options: KINDS.map((value) => ({ value, label: labels(`dataRequest.${value}`) })) },
      ]} />
      {items.length === 0 ? <EmptyState title={common("none")} /> : (
        <div className="max-w-5xl space-y-6">
          {items.map(({ request, name, email, byGuardian, isOwn, blockers }) => {
            const path = `/api/v1/admin/data-requests/${request.id}`;
            const deletion = request.kind === "deletion";
            return (
              <Panel key={request.id} title={labels(`dataRequest.${request.kind}`)} actions={<Badge tone={toneOf(request.status)}>{labels(`queue.${request.status}`)}</Badge>}>
                <div className="space-y-5">
                  <Details columns={2} items={[
                    { label: t("person"), value: <>{name}<span className="block break-all text-soft">{email}</span>{byGuardian ? <span className="mt-1 block font-medium">{t("byGuardian")}</span> : null}</> },
                    { label: t("sent"), value: format.dateTime(request.createdAt) },
                    request.kind !== "export" && { label: t("details"), value: request.details ? <span className="whitespace-pre-line">{request.details}</span> : t("noDetails") },
                    request.resolution && { label: t("answer"), value: <span className="whitespace-pre-line">{request.resolution}</span> },
                  ]} />
                  {request.status === "closed" ? null : isOwn ? <Notice tone="caution">{t("own")}</Notice> : (
                    <>
                      {request.kind === "restriction" ? <Notice>{t("restriction")}</Notice> : null}
                      {blockers.length ? <Notice tone="caution" title={t("blocked")}><ul className="list-disc pl-5">{blockers.map((code) => <li key={code}>{errors(code)}</li>)}</ul></Notice> : null}
                      <div className="flex flex-wrap gap-3">
                        {request.status === "open" ? <OpButton action={`${path}/start`} label={t("start")} variant="primary" /> : null}
                        <OpButton action={`${path}/close`} label={t("close")} confirm={{ title: deletion ? t("closeDeletionTitle") : t("closeTitle"), body: deletion ? t("closeDeletionBody") : t("closeBody"), confirmLabel: t("close"), fields: [resolution] }} />
                        {deletion && blockers.length === 0 ? (
                          <OpButton action={`${path}/erase`} label={t("erase")} variant="destructive" confirm={{ title: t("eraseTitle"), body: t("eraseBody"), confirmLabel: t("erase"), fields: [
                            { name: "resolution", label: t("eraseResolution"), help: t("eraseResolutionHelp"), type: "textarea", required: true, maxLength: 2000 },
                            { name: "confirm", label: t("eraseConfirm"), type: "checkbox", required: true },
                          ] }} />
                        ) : null}
                      </div>
                      {deletion ? <p className="text-sm text-soft">{t("legal")}</p> : null}
                    </>
                  )}
                </div>
              </Panel>
            );
          })}
        </div>
      )}
      <QueuePages path="/admin/privacy" query={query} page={page} total={total} size={REQUESTS_PER_PAGE} />
    </>
  );
}
