import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ConflictNotice, RelationshipDetails } from "@/components/admin/relationship-details";
import { ReplyDecision } from "@/components/admin/reply-decision";
import { ReviewBody } from "@/components/directory/own-review";
import { OpButton } from "@/components/form/op-button";
import type { FieldSpec } from "@/components/form/types";
import { Badge, Chip, Details, Notice, PageHeader, Panel, Timeline } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { namesOf } from "@/lib/domain/names";
import { relationshipForStaff } from "@/lib/domain/relationships";
import { REVIEW_TARGET_TYPES } from "@/lib/domain/constants";
import { amendmentRequired, getReview, hasOpenDispute, isInvolvedInReview, reviewExtras, targetName, type ReviewType } from "@/lib/domain/reviews";
import { dateFormat } from "@/lib/i18n/format";
import { canStaff } from "@/lib/permissions/check";
import { toneOf } from "@/lib/ui/tones";

interface Earlier {
  title: string;
  body: string;
  scores: Array<{ dimension: string; score: number }>;
}
const earlierText = (previous: string | null): Earlier | null => {
  try {
    const value = JSON.parse(previous ?? "null") as Partial<Earlier> | null;
    return value?.title && value.body ? { title: value.title, body: value.body, scores: value.scores ?? [] } : null;
  } catch {
    return null;
  }
};

export default async function ReviewModerationPage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const actor = await requireStaff("moderation");
  const { type, id } = await params;
  if (!REVIEW_TARGET_TYPES.includes(type as ReviewType) || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const review = await getReview(db, type as ReviewType, id);
  // A young member's text belongs to the guardian until it is approved. Earlier versions were already moderated.
  if (!review || review.status === "draft" || (review.status === "awaiting_guardian" && review.version === 1)) notFound();
  const [t, p, common, labels, format, extras, target, relationship, openDispute, amendment, involved] = await Promise.all([
    getTranslations("admin.moderation"), getTranslations("platform.reviews"), getTranslations("admin.common"), getTranslations("labels"), dateFormat(actor),
    reviewExtras(db, review), targetName(db, review), relationshipForStaff(db, review.relationshipId), hasOpenDispute(db, type as ReviewType, id), amendmentRequired(db, review), isInvolvedInReview(db, actor, review),
  ]);
  const names = await namesOf(db, [review.reviewerId, ...extras.events.map((event) => event.actorId), ...extras.responses.map((response) => response.authorId)]);
  // An amendment by a young member is the guardian's until approved, so staff see the last moderated text instead.
  const awaitingGuardian = review.status === "awaiting_guardian";
  const lastAmend = [...extras.events].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).find((event) => event.action === "amend");
  const shown = awaitingGuardian ? earlierText(lastAmend?.previous ?? null) : { title: review.title, body: review.body, scores: extras.scores };
  if (!shown) notFound();

  const path = `/api/v1/admin/reviews/${type}/${id}/moderate`;
  const message: FieldSpec = { name: "message", label: common("message"), help: common("messageHelp"), type: "textarea", required: true, maxLength: 2000 };
  const note: FieldSpec = { name: "internalNote", label: common("internalNote"), help: common("internalNoteHelp"), type: "textarea", rows: 3, maxLength: 2000 };
  const verified = relationship?.relationship.status === "verified";
  const replyOpen = review.replyDeadline !== null && review.replyDeadline > new Date();

  const reject = <OpButton key="reject" action={path} body={{ action: "reject" }} label={t("reject")} variant="destructive" confirm={{ title: t("rejectTitle"), confirmLabel: t("reject"), fields: [message, note] }} />;
  const buttons: ReactNode[] =
    review.status === "submitted" ? [
      verified ? <OpButton key="approve" action={path} body={{ action: "approve" }} label={t("approve")} variant="primary" confirm={{ title: t("approveTitle"), body: t("approveBody"), confirmLabel: t("approve"), fields: [note] }} /> : null,
      reject,
    ] : review.status === "right_of_reply" ? [
      replyOpen || openDispute ? null : <OpButton key="publish" action={path} body={{ action: "publish" }} label={t("publish")} variant="primary" confirm={{ title: p("publishTitle"), body: p("publishBody"), confirmLabel: t("publish"), fields: [note] }} />,
      reject,
    ] : review.status === "published" || review.status === "disputed" ? [
      <OpButton key="restrict" action={path} body={{ action: "restrict" }} label={t("restrict")} variant="destructive" confirm={{ title: t("restrictTitle"), body: t("restrictBody"), confirmLabel: t("restrict"), fields: [message, note] }} />,
    ] : review.status === "restricted" && !amendment ? [
      <OpButton key="restore" action={path} body={{ action: "restore" }} label={t("restore")} variant="primary" confirm={{ title: p("restoreTitle"), body: p("restoreBody"), confirmLabel: t("restore"), fields: [note] }} />,
    ] : [];
  const notes = [
    review.status === "submitted" && !verified ? p("notVerified") : null,
    review.status === "right_of_reply" && review.replyDeadline ? t(replyOpen ? "replyUntil" : "replyEnded", { date: format.dateTime(review.replyDeadline) }) : null,
    review.status === "right_of_reply" && openDispute ? p("disputeOpen") : null,
    amendment ? p("amendment") : null,
    buttons.length === 0 && !amendment ? p("noAction") : null,
  ].filter((item): item is string => item !== null);

  const header = (
    <PageHeader
      back={<Link className="link" href={type === "agency" ? "/admin/reviews" : `/admin/reviews?type=${type}`}>{common("back")}</Link>}
      title={shown.title}
      intro={<span className="flex flex-wrap items-center gap-x-4 gap-y-2">{t("about")} {target}<Badge tone={toneOf(review.status)}>{labels(`review.${review.status}`)}</Badge>{review.version > 1 ? <Chip>{t("version", { version: review.version })}</Chip> : null}</span>}
    />
  );
  if (involved) return <>{header}<ConflictNotice /></>;

  return (
    <>
      {header}
      <div className="grid items-start gap-6 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          <Panel title={p("actions")} intro={p("internalOnly")}>
            <div className="space-y-4">
              {notes.map((item) => <p key={item}>{item}</p>)}
              {buttons.some(Boolean) ? <div className="flex flex-wrap gap-3">{buttons}</div> : null}
            </div>
          </Panel>
          <Panel title={t("review")} intro={awaitingGuardian ? p("awaitingGuardianText") : undefined}><ReviewBody title={shown.title} body={shown.body} scores={shown.scores} answers={extras.answers} /></Panel>
          <Panel title={p("replies")}>
            {extras.responses.length === 0 ? <p className="text-soft">{p("noReplies")}</p> : (
              <ul className="space-y-6">
                {extras.responses.map((response) => (
                  <li key={response.id} className="space-y-3">
                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="font-medium">{names.get(response.authorId)}</span><Badge tone={toneOf(response.status)}>{labels(`response.${response.status}`)}</Badge><span className="text-sm text-soft">{format.dateTime(response.createdAt)}</span></p>
                    <p className="max-w-[66ch] whitespace-pre-line break-words">{response.body}</p>
                    {response.reason ? <p className="text-sm text-soft">{common("reason")}: {response.reason}</p> : null}
                    {response.status === "in_moderation" ? <ReplyDecision id={response.id} /> : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {relationship ? (
            <Panel title={t("relationship")} actions={<Badge tone={toneOf(relationship.relationship.status)}>{labels(`decision.${relationship.relationship.status}`)}</Badge>}>
              <RelationshipDetails actor={actor} relationship={relationship.relationship} submitter={relationship.submitter} target={relationship.agencyName ?? relationship.modelName ?? relationship.photographerName ?? relationship.brandName ?? ""} evidence={relationship.evidence} />
            </Panel>
          ) : null}
        </div>
        <div className="space-y-6">
          <Panel title={t("flags")}>
            {awaitingGuardian ? <p className="text-soft">{p("awaitingGuardianText")}</p> : review.flags.length === 0 ? <p className="text-soft">{t("noFlags")}</p> : <ul className="list-disc space-y-1 pl-5">{review.flags.map((flag) => <li key={flag}>{t(`flag.${flag as "copied"}`)}</li>)}</ul>}
            <div className="mt-5 border-t border-line pt-5">
              <Details items={[{ label: t("by"), value: `${names.get(review.reviewerId)}, ${labels(`role.${review.reviewerRole}`)}` }, { label: p("submittedAt"), value: format.dateTime(review.submittedAt) }]} />
            </div>
          </Panel>
          {extras.disputes.length > 0 ? (
            <Panel title={p("cases")}>
              <ul className="space-y-3">
                {extras.disputes.map((dispute) => (
                  <li key={dispute.id} className="flex flex-wrap items-center justify-between gap-3">
                    <Badge tone={toneOf(dispute.status)}>{dispute.outcome ? labels(`disputeOutcome.${dispute.outcome}`) : labels(`case.${dispute.status}`)}</Badge>
                    {canStaff(actor, "cases") ? <Link className="link" href={`/admin/cases/${dispute.id}`}>{p("openCase")}</Link> : null}
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
          <Panel title={t("history")}>
            <Timeline items={extras.events.map((event) => {
              const earlier = earlierText(event.previous);
              const name = `event.${event.action}` as "event.submit";
              return {
                key: event.id, title: p.has(name) ? p(name) : event.action, tone: event.toStatus ? toneOf(event.toStatus) : "neutral",
                at: `${format.dateTime(event.createdAt)}, ${event.actorId ? (names.get(event.actorId) ?? common("system")) : p("daily")}`,
                detail: (
                  <div className="space-y-2">
                    {event.fromStatus && event.toStatus ? <p className="text-soft">{p("change", { from: labels(`review.${event.fromStatus}`), to: labels(`review.${event.toStatus}`) })}</p> : null}
                    {event.message ? <p className="whitespace-pre-line break-words">{event.message}</p> : null}
                    {event.internalNote ? <Notice><span className="font-medium">{common("internal")}:</span> {event.internalNote}</Notice> : null}
                    {earlier ? (
                      <details>
                        <summary className="link min-h-11 py-2.5">{t("earlier")}</summary>
                        <div className="mt-2 space-y-2 border-l border-line pl-4">
                          <p className="text-soft">{p("earlierText")}</p>
                          <p className="font-medium">{earlier.title}</p>
                          <p className="whitespace-pre-line break-words">{earlier.body}</p>
                          <ul>{earlier.scores.map((item) => <li key={item.dimension}>{labels(`dimension.${item.dimension as "communication"}`)}: {item.score}</li>)}</ul>
                        </div>
                      </details>
                    ) : null}
                  </div>
                ),
              };
            })} />
          </Panel>
        </div>
      </div>
    </>
  );
}
