import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ReportTimeline, ReportVersions } from "@/components/finance/report-history";
import { ReportView } from "@/components/finance/report-view";
import { OpButton } from "@/components/form/op-button";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { AMENDABLE, loadReport, reportVersions } from "@/lib/domain/reports";
import { can } from "@/lib/permissions/check";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("finance.list"))("title") };
}

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const [actor, settings, { id }] = await Promise.all([requireActor(), getSettings(), params]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const found = await loadReport(db, id);
  // Only the member who wrote it. Guardians read it on their approval page, reviewers in administration.
  if (!found || found.report.userId !== actor.userId) notFound();
  const { report, data } = found;
  const [t, labels, versions] = await Promise.all([getTranslations("finance"), getTranslations("labels.report"), reportVersions(db, id)]);
  const allowed = can(actor, "submit_report", settings);
  const draft = report.status === "draft";
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/app/reports">{t("detail.back")}</Link>}
        title={<span className="break-words">{data.reference}</span>}
        intro={<span className="flex flex-wrap items-center gap-x-5 gap-y-1"><Badge tone={toneOf(report.status)}>{labels(report.status)}</Badge>{versions.length > 1 ? t("summary.version", { version: report.version }) : null}</span>}
        actions={allowed ? (
          <>
            {draft ? <ButtonLink href={`/app/reports/${id}/edit`}>{t("detail.edit")}</ButtonLink> : null}
            {AMENDABLE.includes(report.status) ? <ButtonLink variant={report.status === "rejected" ? "primary" : "secondary"} href={`/app/reports/${id}/edit`}>{t("detail.amend")}</ButtonLink> : null}
            {report.status === "rejected" ? (
              <OpButton action={`/api/v1/reports/${id}/dispute`} label={t("detail.dispute")} confirm={{
                title: t("detail.disputeTitle"), body: t("detail.disputeBody"), confirmLabel: t("detail.dispute"),
                fields: [{ name: "statement", label: t("detail.statement"), help: t("detail.statementHelp"), type: "textarea", rows: 6, required: true, maxLength: 3000 }],
              }} />
            ) : null}
          </>
        ) : null}
      />
      <div className="max-w-5xl space-y-6">
        <Notice tone={toneOf(report.status)}>{t(`detail.waiting.${report.status}`)}</Notice>
        {report.reason ? <Notice tone="caution" title={draft ? t("detail.guardianNote") : t("detail.decision")}><span className="whitespace-pre-line break-words">{report.reason}</span></Notice> : null}
        {report.disputeStatement ? <Notice title={t("summary.statement")}><span className="whitespace-pre-line break-words">{report.disputeStatement}</span></Notice> : null}
        <Panel title={t("detail.figures")}><ReportView data={data} /></Panel>
        {versions.length > 0 ? (
          <>
            <Panel title={t("detail.versions")} intro={t("detail.versionsIntro")}><ReportVersions versions={versions} viewer="member" actor={actor} /></Panel>
            <Panel title={t("detail.history")}><ReportTimeline id={id} viewer="member" actor={actor} /></Panel>
          </>
        ) : null}
      </div>
    </>
  );
}
