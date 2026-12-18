import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { RELATIONSHIP_KINDS, REVIEW_TARGET_TYPES } from "@/lib/domain/constants";
import { today } from "@/lib/domain/dates";
import { reviewTarget } from "@/lib/domain/relationships";
import { REVIEW_CAPABILITY } from "@/lib/permissions/check";
import { one, type Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reviews.relationships"))("new") };
}

export default async function NewRelationshipPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const type = REVIEW_TARGET_TYPES.find((value) => one(query, value)) ?? "model";
  const id = one(query, type);
  if (!id || (type !== "agency" && !/^.{1,200}$/.test(id))) notFound();
  const { actor } = await requireCapability(REVIEW_CAPABILITY[type]);
  const target = await reviewTarget(getDb(), type, id);
  if (!target || target.userId === actor.userId || (type === "agency" && actor.agencyIds.includes(id))) notFound();
  const [t, labels] = await Promise.all([getTranslations("reviews.relationships"), getTranslations("labels.relationship")]);
  return (
    <>
      <PageHeader back={<Link className="link" href="/app/relationships">{t("title")}</Link>} title={t("form.title", { name: target.name })} intro={t("form.intro")} />
      <div className="max-w-3xl">
        <Panel>
          <OpForm
            action="/api/v1/relationships" extra={{ [`${type}Id`]: id }} submitLabel={t("form.submit")} redirectTo="/app/relationships"
            fields={[
              { name: "kind", label: t("form.kind"), type: "select", required: true, options: RELATIONSHIP_KINDS.map((value) => ({ value, label: labels(value) })) },
              { name: "startedOn", label: t("form.startedOn"), type: "date", required: true, half: true, max: today() },
              { name: "endedOn", label: t("form.endedOn"), help: t("form.endedOnHelp"), type: "date", half: true, max: today() },
              { name: "description", label: t("form.description"), help: t("form.descriptionHelp"), type: "textarea", required: true, maxLength: 1500 },
              { name: "files", label: t("form.files"), help: t("form.filesHelp"), type: "files", purpose: "relationship", required: true },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
