import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ConflictNotice, EvidenceList, RelationshipDetails } from "@/components/admin/relationship-details";
import { ReviewBody } from "@/components/directory/own-review";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";
import { Badge, Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { caseDetail, OUTCOMES, POLICY_BASES, reviewerSide, type DISPUTE_REASONS } from "@/lib/domain/cases";
import { namesOf } from "@/lib/domain/names";
import { relationshipForStaff } from "@/lib/domain/relationships";
import { isInvolvedInReview, reviewExtras, targetName } from "@/lib/domain/reviews";
import { dateFormat } from "@/lib/i18n/format";
import { canStaff } from "@/lib/permissions/check";
import { toneOf } from "@/lib/ui/tones";

export default async function CaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("cases");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const detail = await caseDetail(db, id);
  if (!detail) notFound();
  const { dispute, review, appeals, evidence } = detail;
  const [t, p, common, labels, words, reasons, format, extras, target, relationship, reviewer, involved] = await Promise.all([
    getTranslations("admin.cases"), getTranslations("platform.cases"), getTranslations("admin.common"), getTranslations("labels"), getTranslations("reviews.cases"), getTranslations("reviews.dispute"), dateFormat(actor),
    reviewExtras(db, review), targetName(db, review), relationshipForStaff(db, review.relationshipId), reviewerSide(db, review), isInvolvedInReview(db, actor, review),
  ]);
  const header = (
    <PageHeader
      back={<Link className="link" href="/admin/cases">{common("back")}</Link>} title={review.title}
      intro={<span className="flex flex-wrap items-center gap-x-4 gap-y-2">{p("about")} {target}<Badge tone={toneOf(dispute.status)}>{labels(`case.${dispute.status}`)}</Badge></span>}
    />
  );
  if (involved) return <>{header}<ConflictNotice /></>;

  const names = await namesOf(db, [dispute.openedBy, dispute.assignedTo, dispute.decidedBy, review.reviewerId, ...appeals.flatMap((appeal) => [appeal.openedBy, appeal.decidedBy])]);
  const name = (userId: string | null) => (userId ? (names.get(userId) ?? "") : "");
  const fromReviewer = (userId: string) => reviewer.includes(userId);
  const rationale: FieldSpec = { name: "rationale", label: t("rationale"), help: `${t("rationaleHelp")} ${common("messageHelp")}`, type: "textarea", rows: 6, required: true, maxLength: 3000 };
  const outcomes = OUTCOMES.map((value) => ({ value, label: labels(`disputeOutcome.${value}`), help: p(`outcomeHelp.${value}`) }));
  const mayHide = review.status === "disputed";
  const evidenceBySide = (files: typeof evidence) => [
    { label: p("evidenceReviewed"), value: <EvidenceList files={files.filter((file) => !fromReviewer(file.ownerId))} empty={p("noReviewed")} /> },
    { label: p("evidenceReviewer"), value: <EvidenceList files={files.filter((file) => fromReviewer(file.ownerId))} empty={p("noReviewed")} /> },
  ];
  const reply = extras.responses.find((response) => response.status !== "rejected");

  return (
    <>
      {header}
      <div className="max-w-6xl space-y-6">
        {dispute.status === "decided" ? null : <Notice>{p(review.status === "restricted" ? "hiddenNow" : review.publishedAt ? "visibleNow" : "notPublished")}</Notice>}

        {dispute.status === "open" ? (
          <Panel title={t("startTitle")} intro={p("startFirst")}>
            <OpButton action={`/api/v1/admin/disputes/${id}/start`} label={t("start")} variant="primary" confirm={{
              title: t("startTitle"), body: p("startBody"), confirmLabel: t("start"),
              fields: mayHide ? [
                { name: "hide", label: t("hide"), help: t("hideHelp"), type: "checkbox" },
                { name: "reason", label: p("hideReason"), help: p("hideReasonHelp"), type: "textarea", required: true, maxLength: 2000, showWhen: { field: "hide", in: ["true"] } },
              ] : [],
            }} />
          </Panel>
        ) : null}

        {dispute.status === "in_review" ? (
          <Panel title={t("decideTitle")} intro={p("decideBody")}>
            <OpForm action={`/api/v1/admin/disputes/${id}/decide`} submitLabel={t("decide")} fields={[
              { name: "outcome", label: t("outcome"), type: "radio", required: true, options: outcomes },
              { name: "policyBasis", label: t("basis"), type: "select", required: true, options: POLICY_BASES.map((value) => ({ value, label: words(`bases.${value}`) })) },
              rationale,
            ]} />
          </Panel>
        ) : null}

        {dispute.status === "decided" ? (
          <Panel title={words("decision")} actions={<Badge tone="positive">{labels(`disputeOutcome.${dispute.outcome!}`)}</Badge>}>
            <Details items={[
              { label: t("rationale"), value: <span className="whitespace-pre-line">{dispute.rationale}</span> },
              { label: t("basis"), value: words(`bases.${dispute.policyBasis as (typeof POLICY_BASES)[number]}`) },
              dispute.decidedAt && { label: p("decided"), value: p("decidedBy", { name: name(dispute.decidedBy), date: format.dateTime(dispute.decidedAt) }) },
            ]} />
          </Panel>
        ) : null}

        {appeals.map((appeal) => (
          <Panel key={appeal.id} title={p("appealBy", { side: fromReviewer(appeal.openedBy) ? p("reviewer") : p("reviewed") })} actions={<Badge tone={toneOf(appeal.outcome ?? appeal.status)}>{appeal.outcome ? labels(`appealOutcome.${appeal.outcome}`) : labels(`case.${appeal.status}`)}</Badge>}>
            <div className="space-y-6">
              <Details items={[
                { label: t("openedBy"), value: `${name(appeal.openedBy)}, ${format.dateTime(appeal.createdAt)}` },
                { label: t("grounds"), value: <span className="whitespace-pre-line">{appeal.grounds}</span> },
                { label: t("evidence"), value: <EvidenceList files={evidence.filter((file) => file.appealId === appeal.id)} empty={t("noEvidence")} /> },
                appeal.rationale && { label: t("rationale"), value: <span className="whitespace-pre-line">{appeal.rationale}</span> },
                appeal.decidedAt && { label: p("decided"), value: p("decidedBy", { name: name(appeal.decidedBy), date: format.dateTime(appeal.decidedAt) }) },
              ]} />
              {appeal.status === "decided" ? null : dispute.decidedBy === actor.userId ? <Notice tone="caution" title={p("sameTitle")}>{p("sameBody")}</Notice> : appeal.status === "open" ? (
                <OpButton action={`/api/v1/admin/appeals/${appeal.id}/start`} label={p("startAppeal")} variant="primary" />
              ) : (
                <OpForm action={`/api/v1/admin/appeals/${appeal.id}/decide`} submitLabel={t("appealDecide")} fields={[
                  { name: "outcome", label: t("appealOutcome"), type: "radio", required: true, options: (["confirmed", "overturned"] as const).map((value) => ({ value, label: labels(`appealOutcome.${value}`), help: p(`appealHelp.${value}`) })) },
                  { name: "newOutcome", label: t("newOutcome"), type: "radio", required: true, showWhen: { field: "outcome", in: ["overturned"] }, options: outcomes.filter((option) => option.value !== dispute.outcome) },
                  rationale,
                ]} />
              )}
            </div>
          </Panel>
        ))}

        <Panel title={t("statement")} intro={p("evidencePrivate")}>
          <Details columns={2} items={[
            { label: t("openedBy"), value: `${name(dispute.openedBy)}, ${format.dateTime(dispute.createdAt)}` },
            { label: p("reason"), value: reasons(`reasons.${dispute.reason as (typeof DISPUTE_REASONS)[number]}`) },
            dispute.assignedTo && { label: p("assigned"), value: dispute.assignedTo === actor.userId ? common("assigned") : name(dispute.assignedTo) },
            { label: t("statement"), value: <span className="whitespace-pre-line">{dispute.statement}</span> },
            ...evidenceBySide(evidence.filter((file) => file.disputeId === id)),
          ]} />
        </Panel>

        <Panel title={t("review")} actions={<Badge tone={toneOf(review.status)}>{labels(`review.${review.status}`)}</Badge>}>
          <div className="space-y-5">
            <ReviewBody title={review.title} body={review.body} scores={extras.scores} />
            {reply ? <div className="border-l-[3px] border-gold pl-5"><p className="flex flex-wrap items-center gap-4 font-semibold">{p("reviewed")} <Badge tone={toneOf(reply.status)}>{labels(`response.${reply.status}`)}</Badge></p><p className="mt-1 whitespace-pre-line break-words">{reply.body}</p></div> : null}
            {canStaff(actor, "moderation") ? <p><Link className="link" href={`/admin/reviews/${review.type}/${review.id}`}>{p("moderation")}</Link></p> : null}
          </div>
        </Panel>

        {relationship ? (
          <Panel title={(await getTranslations("admin.moderation"))("relationship")} actions={<Badge tone={toneOf(relationship.relationship.status)}>{labels(`decision.${relationship.relationship.status}`)}</Badge>}>
            <RelationshipDetails actor={actor} relationship={relationship.relationship} submitter={relationship.submitter} target={target} evidence={relationship.evidence} />
          </Panel>
        ) : null}
      </div>
    </>
  );
}
