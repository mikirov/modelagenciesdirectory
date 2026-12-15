import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ReviewBody } from "@/components/directory/own-review";
import { FileLink } from "@/components/form/file-link";
import { OpForm } from "@/components/form/op-form";
import { Badge, Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { caseDetail, partyOf, type DISPUTE_REASONS, type POLICY_BASES } from "@/lib/domain/cases";
import { reviewExtras } from "@/lib/domain/reviews";
import { dateFormat } from "@/lib/i18n/format";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reviews.cases"))("title") };
}

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const detail = await caseDetail(db, id);
  const party = detail ? await partyOf(db, actor, detail.review) : null;
  if (!detail || !party) notFound();
  const { dispute, review, appeals, evidence } = detail;
  const [t, d, labels, ui, format, { scores }] = await Promise.all([getTranslations("reviews.cases"), getTranslations("reviews.dispute"), getTranslations("labels"), getTranslations("admin.common"), dateFormat(actor), reviewExtras(db, review)]);
  const mine = evidence.filter((file) => file.ownerId === actor.userId);
  const wroteStatement = dispute.openedBy === actor.userId;
  const appealed = appeals.some((appeal) => appeal.openedBy === actor.userId || appeal.status !== "decided");
  return (
    <>
      <PageHeader back={<Link className="link" href="/app/cases">{t("back")}</Link>} title={t("caseTitle", { title: review.title })} intro={<span className="flex flex-wrap items-center gap-4">{t("opened", { date: format.date(dispute.createdAt) })}<Badge tone={toneOf(dispute.status)}>{labels(`case.${dispute.status}`)}</Badge></span>} />
      <div className="max-w-5xl space-y-6">
        {party.mayAct ? null : <Notice>{t("guardianActs")}</Notice>}
        {dispute.status === "decided" ? (
          <Panel title={t("decision")} actions={<Badge tone={toneOf("decided")}>{labels(`disputeOutcome.${dispute.outcome!}`)}</Badge>}>
            <Details items={[{ label: t("rationale"), value: <span className="whitespace-pre-line">{dispute.rationale}</span> }, { label: t("basis"), value: t(`bases.${dispute.policyBasis as (typeof POLICY_BASES)[number]}`) }]} />
          </Panel>
        ) : null}
        {appeals.map((appeal) => (
          <Panel key={appeal.id} title={t("appealTitle")} actions={<Badge tone={toneOf(appeal.outcome ?? appeal.status)}>{appeal.outcome ? labels(`appealOutcome.${appeal.outcome}`) : labels(`case.${appeal.status}`)}</Badge>}>
            {appeal.rationale ? <p className="max-w-[66ch] whitespace-pre-line">{appeal.rationale}</p> : <p className="text-soft">{t("appealOpen")}</p>}
          </Panel>
        ))}
        <Panel><ReviewBody title={review.title} body={review.body} scores={scores} /></Panel>
        <Panel title={t("reason")}>
          <Details items={[
            { label: t("reason"), value: d(`reasons.${dispute.reason as (typeof DISPUTE_REASONS)[number]}`) },
            wroteStatement ? { label: t("statement"), value: <span className="whitespace-pre-line">{dispute.statement}</span> } : null,
            mine.length > 0 && { label: t("yourEvidence"), value: <ul>{mine.map((file) => <li key={file.id}><FileLink id={file.id} name={file.name} label={ui("openFile")} /></li>)}</ul> },
          ]} />
          {wroteStatement ? null : <p className="mt-4 text-sm text-soft">{t("statementPrivate")}</p>}
        </Panel>
        {dispute.status !== "decided" && party.mayAct ? <Panel title={t("addEvidence")} className="max-w-3xl"><OpForm action={`/api/v1/disputes/${id}/evidence`} submitLabel={t("addEvidence")} success={t("evidenceSent")} resetOnSuccess fields={[{ name: "files", label: d("files"), help: d("filesHelp"), type: "files", purpose: "dispute", required: true }]} /></Panel> : null}
        {dispute.status === "decided" && party.mayAct && !appealed ? (
          <Panel title={t("appeal")} intro={t("appealBody")} className="max-w-3xl">
            <OpForm action={`/api/v1/disputes/${id}/appeals`} submitLabel={t("appealSubmit")} fields={[{ name: "grounds", label: t("grounds"), type: "textarea", rows: 6, required: true, maxLength: 3000 }, { name: "files", label: d("files"), help: d("filesHelp"), type: "files", purpose: "dispute" }]} />
          </Panel>
        ) : null}
      </div>
    </>
  );
}
