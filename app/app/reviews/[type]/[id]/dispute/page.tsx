import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ReviewBody } from "@/components/directory/own-review";
import { OpForm } from "@/components/form/op-form";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { DISPUTE_REASONS } from "@/lib/domain/cases";
import { getReview, reviewExtras, speaksForTarget, type ReviewType } from "@/lib/domain/reviews";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reviews.dispute"))("title") };
}

export default async function DisputePage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const actor = await requireActor();
  const { type, id } = await params;
  if (!["agency", "model"].includes(type) || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const review = await getReview(db, type as ReviewType, id);
  if (!review || !["right_of_reply", "published"].includes(review.status) || (await speaksForTarget(db, actor, review)) !== "yes") notFound();
  const [t, list, { scores }] = await Promise.all([getTranslations("reviews.dispute"), getTranslations("reviews.list"), reviewExtras(db, review)]);
  return (
    <>
      <PageHeader back={<Link className="link" href="/app/reviews?view=about">{list("title")}</Link>} title={t("title")} intro={t("intro")} />
      <div className="max-w-5xl space-y-6">
        <Panel><ReviewBody title={review.title} body={review.body} scores={scores} /></Panel>
        <Panel className="max-w-3xl">
          <OpForm
            action={`/api/v1/reviews/${type}/${id}/disputes`} submitLabel={t("submit")} redirectTo="/app/cases/{id}"
            fields={[
              { name: "reason", label: t("reason"), type: "radio", required: true, options: DISPUTE_REASONS.map((value) => ({ value, label: t(`reasons.${value}`) })) },
              { name: "statement", label: t("statement"), help: t("statementHelp"), type: "textarea", rows: 7, required: true, maxLength: 3000 },
              { name: "files", label: t("files"), help: t("filesHelp"), type: "files", purpose: "dispute" },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
