import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ReportTimeline, ReportVersions } from "@/components/finance/report-history";
import { ReportView } from "@/components/finance/report-view";
import { OpButton } from "@/components/form/op-button";
import { Badge, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { reportForReview, reportVersions, WAITING } from "@/lib/domain/reports";
import { toneOf } from "@/lib/ui/tones";

export default async function AdminReportPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("reports");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const found = await reportForReview(db, actor, id);
  if (!found) notFound();
  const [t, common, labels] = await Promise.all([getTranslations("finance"), getTranslations("admin.common"), getTranslations("labels.report")]);
  const back = <Link className="link" href="/admin/reports">{common("back")}</Link>;
  if (found.involved) return <><PageHeader back={back} title={t("admin.title")} /><Notice tone="caution" title={t("admin.conflictTitle")}>{t("admin.conflictBody")}</Notice></>;

  const { report, data, member } = found;
  const versions = await reportVersions(db, id);
  const current = versions.find((item) => item.version === report.version);
  const path = `/api/v1/admin/reports/${id}`;
  return (
    <>
      <PageHeader
        back={back} title={<span className="break-words">{data.reference}</span>}
        intro={<span className="flex flex-wrap items-center gap-x-5 gap-y-1"><span className="break-all">{member.name}, {member.email}</span><Badge tone={toneOf(report.status)}>{labels(report.status)}</Badge>{t("summary.version", { version: report.version })}</span>}
        actions={WAITING.includes(report.status) ? <OpButton action={`${path}/start`} label={t("admin.start")} variant="primary" /> : report.status === "under_review" ? (
          <>
            <OpButton action={`${path}/reject`} label={t("admin.reject")} variant="destructive" confirm={{ title: t("admin.rejectTitle"), confirmLabel: t("admin.reject"), fields: [{ name: "reason", label: common("reason"), help: t("admin.rejectHelp"), type: "textarea", required: true, maxLength: 2000 }] }} />
            <OpButton action={`${path}/verify`} label={t("admin.verify")} variant="primary" confirm={{ title: t("admin.verifyTitle"), body: t("admin.verifyBody"), confirmLabel: t("admin.verify") }} />
          </>
        ) : null}
      />
      <div className="grid items-start gap-6 2xl:grid-cols-[1.8fr_1fr]">
        <div className="min-w-0 space-y-6">
          {WAITING.includes(report.status) ? <Notice>{t("admin.startFirst")}</Notice> : null}
          {current?.reason ? <Notice title={t("summary.reason")}><span className="whitespace-pre-line break-words">{current.reason}</span></Notice> : null}
          {report.disputeStatement ? <Notice tone="caution" title={t("summary.statement")}><span className="whitespace-pre-line break-words">{report.disputeStatement}</span></Notice> : null}
          {report.reason ? <Notice title={t("detail.decision")}><span className="whitespace-pre-line break-words">{report.reason}</span></Notice> : null}
          <Panel title={t("detail.figures")}><ReportView data={data} /></Panel>
          {versions.length > 1 ? <Panel title={t("detail.versions")}><ReportVersions versions={versions} viewer="staff" actor={actor} /></Panel> : null}
        </div>
        <Panel title={common("history")}><ReportTimeline id={id} viewer="staff" actor={actor} /></Panel>
      </div>
    </>
  );
}
