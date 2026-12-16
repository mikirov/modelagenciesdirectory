import { getTranslations } from "next-intl/server";
import { getDb } from "@/lib/db";
import { loadReport, reportVersions } from "@/lib/domain/reports";
import { ReportView } from "./report-view";

/**
 * Everything a guardian approves, in full: the figures, the evidence, and the
 * reason or statement that goes with them. It checks no access itself. The page
 * that shows it must already have confirmed who is reading.
 */
export async function ReportSummary({ reportId }: { reportId: string }) {
  const db = getDb();
  const found = await loadReport(db, reportId);
  if (!found) return null;
  const { report, data } = found;
  const [t, versions] = await Promise.all([getTranslations("finance.summary"), reportVersions(db, reportId)]);
  const reason = versions.find((item) => item.version === report.version)?.reason;
  const text = (title: string, body: string) => (
    <div className="border-l-[3px] border-gold pl-5"><p className="font-semibold">{title}</p><p className="mt-1 max-w-[70ch] whitespace-pre-line break-words">{body}</p></div>
  );
  return (
    <div className="space-y-8">
      {report.version > 1 ? <p className="text-soft">{t("version", { version: report.version })}</p> : null}
      {reason ? text(t("reason"), reason) : null}
      {report.disputeStatement ? text(t("statement"), report.disputeStatement) : null}
      <ReportView data={data} heading="h4" />
    </div>
  );
}
