import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ReviewWizard } from "@/components/reviews/review-wizard";
import { Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import type { ReviewTargetType } from "@/lib/domain/constants";
import { reviewStepsFor } from "@/lib/domain/review-questions";
import { myRelationships } from "@/lib/domain/relationships";
import { one, type Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reviews.relationships"))("write") };
}

export default async function NewReviewPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireActor();
  const id = one(await searchParams, "relationship");
  const relationship = (await myRelationships(getDb(), actor.userId)).find((row) => row.id === id);
  if (!relationship || relationship.targetArchived || relationship.status !== "verified" || relationship.hasReview) notFound();
  const type: ReviewTargetType = relationship.targetType;
  const [t, r, v] = await Promise.all([getTranslations("reviews.write"), getTranslations("reviews.relationships"), getTranslations("reviews.wizard")]);
  const prompts: Record<string, string> = {};
  const [questions, yesNo] = await Promise.all([getTranslations("reviews.questions"), getTranslations("reviews.yesNo")]);
  for (const step of reviewStepsFor(type)) prompts[step.promptKey] = step.kind === "stars" ? questions(`${type}.${step.key}` as never) : yesNo(step.key as never);
  return (
    <>
      <PageHeader back={<Link className="link" href="/app/reviews">{r("title")}</Link>} title={t("title", { name: relationship.targetName })} intro={type === "agency" ? t("introAgency") : type === "model" ? t("introModel") : t("introModel")} />
      <div className="max-w-3xl space-y-6">
        <Notice>{t("anonymous")}</Notice>
        <Panel>
          <ReviewWizard
            action="/api/v1/reviews" relationshipId={relationship.id} targetType={type} targetName={relationship.targetName}
            prompts={prompts}
            strings={{
              step: v("step"), back: v("back"), next: v("next"), yes: v("yes"), no: v("no"), starLabel: v("starLabel"),
              leaveReview: v("leaveReview"), commentHelp: v("commentHelp"), publish: v("publish"), truthful: v("truthful"), working: v("working"), error: t("submit"),
            }}
          />
        </Panel>
      </div>
    </>
  );
}
