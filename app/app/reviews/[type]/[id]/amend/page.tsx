import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { REVIEW_TARGET_TYPES } from "@/lib/domain/constants";
import { amendmentRequired, getReview, reviewExtras, type ReviewType } from "@/lib/domain/reviews";
import { reviewFields } from "@/lib/forms/review-fields";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reviews.write"))("amendTitle") };
}

export default async function AmendPage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const actor = await requireActor();
  const { type, id } = await params;
  if (!REVIEW_TARGET_TYPES.includes(type as ReviewType) || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const review = await getReview(db, type as ReviewType, id);
  if (!review || review.reviewerId !== actor.userId || !(await amendmentRequired(db, review))) notFound();
  const { scores } = await reviewExtras(db, review);
  const [t, list, fields] = await Promise.all([getTranslations("reviews.write"), getTranslations("reviews.list"), reviewFields(review.type, { title: review.title, body: review.body, scores: Object.fromEntries(scores.map((item) => [item.dimension, item.score])) })]);
  return (
    <>
      <PageHeader back={<Link className="link" href="/app/reviews">{list("title")}</Link>} title={t("amendTitle")} intro={t("amendIntro")} />
      <div className="max-w-3xl"><Panel><OpForm action={`/api/v1/reviews/${type}/${id}/amend`} fields={fields} submitLabel={t("amend")} redirectTo="/app/reviews" /></Panel></div>
    </>
  );
}
