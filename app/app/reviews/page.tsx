import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OwnReview, ReviewBody } from "@/components/directory/own-review";
import { OpButton } from "@/components/form/op-button";
import { ButtonLink } from "@/components/ui/button";
import { Badge, EmptyState, Notice, PageHeader, Tabs } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { wardsOf } from "@/lib/domain/guardians";
import { amendmentRequired, myReviews, reviewExtras, reviewsAbout, speaksForTarget, targetName, type ReviewRow } from "@/lib/domain/reviews";
import { dateFormat } from "@/lib/i18n/format";
import type { Actor } from "@/lib/permissions/check";
import { one, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reviews.list"))("title") };
}

export default async function ReviewsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireActor();
  const db = getDb();
  // A freelance model writes no reviews, so only those about them are left, with the right to reply.
  const writes = actor.roles.length === 0 || actor.roles.some((role) => role !== "freelance_model");
  const view = !writes || one(await searchParams, "view") === "about" ? "about" : "mine";
  const [t, wards] = await Promise.all([getTranslations("reviews.list"), wardsOf(db, actor.userId)]);
  const wardModels = wards.filter((ward) => ward.relationship.status === "verified" && ward.profile).map((ward) => ward.profile!.id);
  const rows = view === "mine" ? await myReviews(db, actor.userId) : await reviewsAbout(db, actor, wardModels);
  return (
    <>
      <PageHeader title={t("title")} />
      {writes ? <Tabs label={t("tabs")} current={view} items={[{ key: "mine", href: "/app/reviews", label: t("mine") }, { key: "about", href: "/app/reviews?view=about", label: t("about") }]} /> : null}
      {rows.length === 0 ? (
        view === "mine" ? <EmptyState title={t("emptyMine")} action={<ButtonLink href="/app/relationships">{t("toRelationships")}</ButtonLink>}>{t("emptyMineBody")}</EmptyState> : <EmptyState title={t("emptyAbout")}>{t("emptyAboutBody")}</EmptyState>
      ) : (
        <div className="max-w-5xl space-y-6">{rows.map((review) => (view === "mine" ? <Mine key={review.id} review={review} /> : <About key={review.id} review={review} actor={actor} />))}</div>
      )}
    </>
  );
}

async function Mine({ review }: { review: ReviewRow }) {
  const db = getDb();
  const [t, d, extras, name, amend] = await Promise.all([getTranslations("reviews.list"), getTranslations("directory.review"), reviewExtras(db, review), targetName(db, review), amendmentRequired(db, review)]);
  const last = extras.events.filter((event) => event.message).at(-1);
  const reply = extras.responses.find((response) => response.status === "published");
  const path = `/api/v1/reviews/${review.type}/${review.id}`;
  return (
    <OwnReview
      heading={t("of", { name })} status={review.status}
      message={last?.message && ["rejected", "restricted", "removed"].includes(review.status) ? { title: t("message"), text: last.message } : null}
      actions={
        <>
          {amend ? <ButtonLink href={`/app/reviews/${review.type}/${review.id}/amend`}>{t("amend")}</ButtonLink> : null}
          {extras.disputes[0] ? <ButtonLink variant="secondary" href={`/app/cases/${extras.disputes[0].id}`}>{t("case")}</ButtonLink> : null}
          {["awaiting_guardian", "submitted", "right_of_reply", "published"].includes(review.status) ? <OpButton action={`${path}/withdraw`} label={t("withdraw")} variant="tertiary" confirm={{ title: t("withdrawTitle"), body: t("withdrawBody"), confirmLabel: t("withdraw") }} /> : null}
        </>
      }
    >
      <ReviewBody title={review.title} body={review.body} scores={extras.scores} answers={extras.answers} />
      {reply ? <div className="border-l-[3px] border-gold pl-5"><p className="font-semibold">{d("reply")}</p><p className="mt-1 whitespace-pre-line">{reply.body}</p></div> : null}
    </OwnReview>
  );
}

async function About({ review, actor }: { review: ReviewRow; actor: Actor }) {
  const db = getDb();
  const [t, labels, format, extras, name, voice] = await Promise.all([getTranslations("reviews.list"), getTranslations("labels.response"), dateFormat(actor), reviewExtras(db, review), targetName(db, review), speaksForTarget(db, actor, review)]);
  const reply = extras.responses[0];
  const canReply = voice === "yes" && ["right_of_reply", "published", "disputed"].includes(review.status) && (!reply || reply.status === "rejected");
  const open = extras.disputes.find((dispute) => dispute.status !== "decided") ?? extras.disputes[0];
  const canDispute = voice === "yes" && ["right_of_reply", "published"].includes(review.status) && !extras.disputes.some((dispute) => dispute.status !== "decided");
  return (
    <OwnReview
      heading={t("of", { name })} status={review.status}
      actions={
        <>
          {canReply ? <OpButton action={`/api/v1/reviews/${review.type}/${review.id}/response`} label={t("reply")} variant="primary" confirm={{ title: t("replyTitle"), body: t("replyBody"), confirmLabel: t("replySubmit"), fields: [{ name: "body", label: t("replyText"), type: "textarea", rows: 7, required: true, maxLength: 3000 }] }} /> : null}
          {canDispute ? <ButtonLink variant="secondary" href={`/app/reviews/${review.type}/${review.id}/dispute`}>{t("dispute")}</ButtonLink> : null}
          {open ? <ButtonLink variant="tertiary" href={`/app/cases/${open.id}`}>{t("case")}</ButtonLink> : null}
          {voice === "guardian_only" ? <span className="text-sm text-soft">{t("guardianActs")}</span> : null}
        </>
      }
    >
      {review.status === "right_of_reply" && review.replyDeadline ? <Notice tone="caution">{t("replyBy", { date: format.date(review.replyDeadline) })}</Notice> : null}
      <ReviewBody title={review.title} body={review.body} scores={extras.scores} answers={extras.answers} />
      {reply ? <div className="border-l-[3px] border-gold pl-5"><p className="flex flex-wrap items-center gap-4 font-semibold">{t("yourReply")} <Badge tone={toneOf(reply.status)}>{labels(reply.status)}</Badge></p><p className="mt-1 whitespace-pre-line">{reply.body}</p>{reply.reason ? <p className="mt-2 text-sm text-soft">{t("message")}: {reply.reason}</p> : null}</div> : null}
    </OwnReview>
  );
}
