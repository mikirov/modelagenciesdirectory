import { getTranslations } from "next-intl/server";
import { Accordion, Timeline } from "@/components/ui/primitives";
import { getDb } from "@/lib/db";
import { reportHistory, type HistoryAction, type ReportVersion } from "@/lib/domain/reports";
import { dateFormat } from "@/lib/i18n/format";
import type { Actor } from "@/lib/permissions/check";
import { ReportView } from "./report-view";

/** Every submitted version, exactly as sent, with the reason and the decision it replaced. */
export async function ReportVersions({ versions, viewer, actor }: { versions: ReportVersion[]; viewer: "member" | "staff"; actor: Actor }) {
  const [t, format] = await Promise.all([getTranslations("finance"), dateFormat(actor)]);
  const block = (title: string, body: string) => <div><p className="font-semibold">{title}</p><p className="mt-0.5 whitespace-pre-line break-words">{body}</p></div>;
  // A guardian's note can be the last reason on a draft. Reviewers see only decisions made by reviewers.
  const reasonBefore = (item: ReportVersion) => (item.previous?.reason && (viewer === "member" || item.previous.status !== "draft") ? item.previous.reason : null);
  return (
    <Accordion items={versions.map((item) => ({
      key: String(item.version), title: t("detail.sent", { version: item.version, date: format.dateTime(item.createdAt) }),
      body: (
        <div className="space-y-6 text-ink">
          {item.reason ? block(t("summary.reason"), item.reason) : null}
          {reasonBefore(item) ? block(t("detail.earlierDecision"), reasonBefore(item)!) : null}
          {item.previous?.disputeStatement ? block(viewer === "member" ? t("detail.earlierStatement") : t("admin.earlierStatement"), item.previous.disputeStatement) : null}
          <ReportView data={item.data} />
        </div>
      ),
    }))} />
  );
}

const TONES: Partial<Record<HistoryAction, "positive" | "caution" | "negative">> = { "report.verify": "positive", "guardian.approve": "positive", "report.dispute": "caution", "report.reject": "negative", "guardian.decline": "negative" };

export async function ReportTimeline({ id, viewer, actor }: { id: string; viewer: "member" | "staff"; actor: Actor }) {
  const [t, format, events] = await Promise.all([getTranslations("finance.history"), dateFormat(actor), reportHistory(getDb(), id, viewer)]);
  return <Timeline items={events.map((event) => ({ key: String(event.id), title: t(event.action.replace(".", "_") as "report_submit"), at: format.dateTime(event.at), tone: TONES[event.action], detail: event.reason ? <p className="whitespace-pre-line break-words">{event.reason}</p> : null }))} />;
}
