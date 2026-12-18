import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { ConflictNotice } from "@/components/admin/relationship-details";
import { ReplyDecision } from "@/components/admin/reply-decision";
import { Badge, Chip, DataTable, EmptyState, PageHeader, Panel, Tabs } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { namesOf } from "@/lib/domain/names";
import { getReview, isInvolvedInReview, MODERATED_STATUSES, moderationQueue, pendingResponses, REVIEWS_PER_PAGE, targetName, type ReviewType } from "@/lib/domain/reviews";
import { dateFormat } from "@/lib/i18n/format";
import type { Actor } from "@/lib/permissions/check";
import { one, oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

const VIEWS = ["agency", "model", "photographer", "brand", "replies"] as const;

export default async function ReviewQueuePage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("moderation");
  const query = await searchParams;
  const view = oneOf(query, "type", VIEWS) ?? "agency";
  const [t, p] = await Promise.all([getTranslations("admin.moderation"), getTranslations("platform.reviews")]);
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <Tabs label={p("tabs")} current={view} items={[
        { key: "agency", href: "/admin/reviews", label: t("agency") }, { key: "model", href: "/admin/reviews?type=model", label: t("model") }, { key: "photographer", href: "/admin/reviews?type=photographer", label: t("photographer") }, { key: "brand", href: "/admin/reviews?type=brand", label: t("brand") }, { key: "replies", href: "/admin/reviews?type=replies", label: t("responses") },
      ]} />
      {view === "replies" ? <Replies actor={actor} /> : <Queue actor={actor} query={query} type={view} />}
    </>
  );
}

async function Queue({ actor, query, type }: { actor: Actor; query: Query; type: ReviewType }) {
  const page = pageOf(query);
  const status = one(query, "status") === "all" ? undefined : (oneOf(query, "status", MODERATED_STATUSES) ?? "submitted");
  const [t, p, common, labels, format, { rows, total }] = await Promise.all([
    getTranslations("admin.moderation"), getTranslations("platform.reviews"), getTranslations("admin.common"), getTranslations("labels"), dateFormat(actor), moderationQueue(getDb(), type, status, page),
  ]);
  return (
    <>
      <QueueFilters query={query} search={false} keep={["type"]} selects={[{ name: "status", label: common("status"), fallback: "submitted", options: MODERATED_STATUSES.map((value) => ({ value, label: labels(`review.${value}`) })) }]} />
      {rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
        <DataTable caption={type === "agency" ? t("agency") : t("model")} rows={rows} rowKey={(row) => row.id} columns={[
          { key: "title", header: p("title"), cell: (row) => <Link className="link font-medium" href={`/admin/reviews/${type}/${row.id}`}>{row.title}</Link> },
          { key: "about", header: t("about"), cell: (row) => row.target },
          { key: "as", header: p("writtenAs"), cell: (row) => labels(`role.${row.reviewerRole}`) },
          { key: "flags", header: p("signals"), cell: (row) => (row.flags.length === 0 ? <span className="text-soft">{t("noFlags")}</span> : <span className="inline-flex flex-wrap justify-end gap-1.5 md:justify-start">{row.flags.map((flag) => <Chip key={flag}>{t(`flag.${flag as "copied"}`)}</Chip>)}</span>) },
          { key: "status", header: common("status"), cell: (row) => <Badge tone={toneOf(row.status)}>{labels(`review.${row.status}`)}</Badge> },
          { key: "at", header: p("submittedAt"), cell: (row) => format.dateTime(row.submittedAt) },
        ]} />
      )}
      <QueuePages path="/admin/reviews" query={query} page={page} total={total} size={REVIEWS_PER_PAGE} />
    </>
  );
}

async function Replies({ actor }: { actor: Actor }) {
  const db = getDb();
  const [t, p, common, format, rows] = await Promise.all([getTranslations("admin.moderation"), getTranslations("platform.reviews"), getTranslations("admin.common"), dateFormat(actor), pendingResponses(db)]);
  if (rows.length === 0) return <EmptyState title={t("noResponses")} />;
  const names = await namesOf(db, rows.map((row) => row.authorId));
  const items = await Promise.all(rows.map(async (response) => {
    const type: ReviewType = response.agencyReviewId ? "agency" : response.modelReviewId ? "model" : response.photographerReviewId ? "photographer" : "brand";
    const review = (await getReview(db, type, (response.agencyReviewId ?? response.modelReviewId ?? response.photographerReviewId ?? response.brandReviewId)!))!;
    return { response, review, target: await targetName(db, review), involved: await isInvolvedInReview(db, actor, review) };
  }));
  return (
    <div className="max-w-5xl space-y-6">
      {items.map(({ response, review, target, involved }) => (
        <Panel key={response.id} title={p("replyTo", { title: review.title })}>
          {involved ? <ConflictNotice /> : <div className="space-y-5">
            <p className="text-sm text-soft">{p("replyBy")} {names.get(response.authorId)}, {target}. {common("submitted")} {format.dateTime(response.createdAt)}.</p>
            <p className="max-w-[66ch] whitespace-pre-line break-words">{response.body}</p>
            <p><Link className="link" href={`/admin/reviews/${review.type}/${review.id}`}>{p("readReview")}<span className="sr-only">: {review.title}</span></Link></p>
            <ReplyDecision id={response.id} />
          </div>}
        </Panel>
      ))}
    </div>
  );
}
