import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { ConflictNotice } from "@/components/admin/relationship-details";
import { FileLink } from "@/components/form/file-link";
import { OpButton } from "@/components/form/op-button";
import { Badge, Details, EmptyState, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { ABUSE_CATEGORIES, ABUSE_PER_PAGE, type ABUSE_SUBJECTS, abuseQueue, abuseSubject, isInvolvedInReport, type AbuseSubject } from "@/lib/domain/cases";
import { namesOf } from "@/lib/domain/names";
import { dateFormat } from "@/lib/i18n/format";
import { canStaff, type Actor } from "@/lib/permissions/check";
import { one, oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

/** A page this person can really open. Agencies are public; a model profile is shown in the report itself. */
function subjectHref(actor: Actor, type: string, id: string, subject: AbuseSubject): string | null {
  if (type === "agency_review" || type === "model_review") return canStaff(actor, "moderation") ? `/admin/reviews/${type === "agency_review" ? "agency" : "model"}/${id}` : null;
  if (type === "agency") return canStaff(actor, "claims") ? `/admin/agencies/${id}` : subject.slug && `/agencies/${subject.slug}`;
  return null;
}

export default async function AbuseReportsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("abuse");
  const query = await searchParams;
  const page = pageOf(query);
  const status = one(query, "status") === "all" ? undefined : (oneOf(query, "status", ["open", "closed"]) ?? "open");
  const db = getDb();
  const [t, p, common, categories, queue, format, { rows, total }] = await Promise.all([
    getTranslations("admin.abuse"), getTranslations("platform.abuse"), getTranslations("admin.common"), getTranslations("trust.report.categories"), getTranslations("labels.queue"), dateFormat(actor),
    abuseQueue(db, { status, category: oneOf(query, "category", ABUSE_CATEGORIES), page }),
  ]);
  const names = await namesOf(db, rows.map((row) => row.report.handledBy));
  const items = await Promise.all(rows.map(async (row) => ({ ...row, subject: await abuseSubject(db, row.report), involved: await isInvolvedInReport(db, actor, row.report) })));
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <QueueFilters query={query} search={false} selects={[
        { name: "status", label: common("status"), fallback: "open", options: [{ value: "open", label: p("open") }, { value: "closed", label: p("closed") }] },
        { name: "category", label: t("category"), options: ABUSE_CATEGORIES.map((value) => ({ value, label: categories(value) })) },
      ]} />
      {items.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <div className="max-w-5xl space-y-6">
          {items.map(({ report, reporter, subject, involved }) => {
            const href = subject ? subjectHref(actor, report.subjectType, report.subjectId, subject) : null;
            const kind = t(`subjects.${report.subjectType as (typeof ABUSE_SUBJECTS)[number]}`);
            return (
              <Panel key={report.id} title={categories(report.category as "other")} actions={<Badge tone={toneOf(report.status)}>{queue(report.status)}</Badge>}>
                {involved ? <ConflictNotice /> : (
                  <div className="space-y-6">
                    {report.category === "minor_safety" && report.status !== "closed" ? <Notice tone="negative">{p("childSafety")}</Notice> : null}
                    <Details columns={2} items={[
                      { label: t("subject"), value: subject ? `${kind}: ${subject.name}` : kind }, { label: t("reporter"), value: reporter },
                      { label: common("submitted"), value: format.dateTime(report.createdAt) },
                      { label: t("details"), value: <span className="whitespace-pre-line">{report.body}</span> },
                    ]} />
                    {subject ? (
                      <div className="border-l-[3px] border-line pl-5">
                        <p className="text-sm text-soft">{p("reportedText")}</p>
                        {subject.title ? <p className="mt-1 font-medium">{subject.title}</p> : null}
                        <p className="mt-1 max-w-[66ch] whitespace-pre-line break-words">{subject.text || common("notProvided")}</p>
                        {subject.link ? <p className="mt-2 break-all text-sm"><span className="text-soft">{p("link")}:</span> <a className="link" href={subject.link} target="_blank" rel="noopener noreferrer nofollow">{subject.link}</a></p> : null}
                        {subject.imageId ? <p className="mt-2 text-sm"><FileLink id={subject.imageId} name={p("image")} label={common("openFile")} /></p> : null}
                        {href ? <p className="mt-3"><Link className="link" href={href}>{p("toSubject")}<span className="sr-only">: {subject.name}</span></Link></p> : null}
                      </div>
                    ) : <p className="text-soft">{p("gone")}</p>}
                    {report.status === "closed" ? (
                      <Notice title={t("resolution")}>{report.resolution}{report.closedAt ? <p className="mt-1 text-sm text-soft">{p("closedBy", { name: names.get(report.handledBy ?? "") ?? "", date: format.dateTime(report.closedAt) })}</p> : null}</Notice>
                    ) : (
                      <div><OpButton action={`/api/v1/admin/abuse-reports/${report.id}/close`} label={t("close")} variant="primary" confirm={{ title: t("closeTitle"), body: p("closeBody"), confirmLabel: t("close"), fields: [{ name: "resolution", label: t("resolution"), help: p("resolutionHelp"), type: "textarea", required: true, maxLength: 2000 }] }} /></div>
                    )}
                  </div>
                )}
              </Panel>
            );
          })}
        </div>
      )}
      <QueuePages path="/admin/abuse" query={query} page={page} total={total} size={ABUSE_PER_PAGE} />
    </>
  );
}
