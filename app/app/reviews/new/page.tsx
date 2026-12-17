import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myRelationships } from "@/lib/domain/relationships";
import { reviewFields } from "@/lib/forms/review-fields";
import { one, type Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reviews.relationships"))("write") };
}

export default async function NewReviewPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireActor();
  const id = one(await searchParams, "relationship");
  const relationship = (await myRelationships(getDb(), actor.userId)).find((row) => row.id === id);
  if (!relationship || relationship.targetArchived || relationship.status !== "verified" || relationship.hasReview) notFound();
  const type = relationship.targetAgencyId ? "agency" : "model";
  const [t, r, fields] = await Promise.all([getTranslations("reviews.write"), getTranslations("reviews.relationships"), reviewFields(type)]);
  return (
    <>
      <PageHeader back={<Link className="link" href="/app/relationships">{r("title")}</Link>} title={t("title", { name: relationship.targetName })} intro={type === "agency" ? t("introAgency") : t("introModel")} />
      <div className="max-w-3xl space-y-6">
        <Notice>{t("anonymous")}</Notice>
        <Panel><OpForm action="/api/v1/reviews" extra={{ relationshipId: relationship.id }} fields={fields} submitLabel={t("submit")} redirectTo="/app/reviews" /></Panel>
      </div>
    </>
  );
}
