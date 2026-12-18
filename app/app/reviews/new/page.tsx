import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { OpForm } from "@/components/form/op-form";
import { ReviewWizard } from "@/components/reviews/review-wizard";
import { Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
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
  if (type === "agency") {
    const [contract] = await getDb().select({ relationshipId: schema.relationshipContracts.relationshipId }).from(schema.relationshipContracts).where(eq(schema.relationshipContracts.relationshipId, relationship.id)).limit(1);
    if (!contract) {
      return (
        <>
          <PageHeader back={<Link className="link" href="/app/contracts">Contracts</Link>} title={`Contract with ${relationship.targetName}`} intro="First tell us about the contract and what you earned. These answers stay with the review." />
          <div className="max-w-3xl"><Panel>
            <OpForm
              action={`/api/v1/relationships/${relationship.id}/contract`} redirectTo={`/app/reviews/new?relationship={id}`} submitLabel="Continue to rating"
              fields={[
                { name: "earnings", label: "How much did you earn?", help: "Total amount earned under this contract in euro.", type: "number", half: true },
                { name: "earningsCurrency", label: "Currency", type: "text", defaultValue: "EUR", maxLength: 3, half: true },
                { name: "agencyPercent", label: "Agency percent of earnings", type: "number", min: "0", max: "100", half: true, suffix: "%" },
                { name: "modelPercent", label: "Model percent of earnings", type: "number", min: "0", max: "100", half: true, suffix: "%" },
                { name: "expenseFairness", label: "How fair were the agency expenses?", help: "Flight ticket, model apartment, driver or transport to jobs and castings, comp cards.", type: "select", half: true, options: [1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value} / 5` })) },
                { name: "websiteCharged", label: "Were you charged for being on the agency’s website?", type: "radio", half: true, options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] },
              ]}
            />
            <p className="mt-4 text-sm text-soft">Signed dates and the contract upload are on your contract record. <Link className="link" href="/app/contracts">Back to contracts</Link></p>
          </Panel></div>
        </>
      );
    }
  }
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
