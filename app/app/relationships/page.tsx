import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { ButtonLink } from "@/components/ui/button";
import { Badge, EmptyState, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myRelationships } from "@/lib/domain/relationships";
import { dateFormat } from "@/lib/i18n/format";
import { can } from "@/lib/permissions/check";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reviews.relationships"))("title") };
}

export default async function RelationshipsPage() {
  const [actor, settings] = await Promise.all([requireActor(), getSettings()]);
  const rows = await myRelationships(getDb(), actor.userId);
  const agencies = can(actor, "review_agency", settings), models = can(actor, "review_model", settings);
  if (rows.length === 0 && !agencies && !models) redirect("/app/membership");
  const [t, labels, format] = await Promise.all([getTranslations("reviews.relationships"), getTranslations("labels"), dateFormat(actor)]);
  const find = (
    <div className="flex flex-wrap gap-3">
      {agencies ? <ButtonLink href="/app/agencies">{t("findAgency")}</ButtonLink> : null}
      {models ? <ButtonLink variant={agencies ? "secondary" : "primary"} href="/app/models">{t("findModel")}</ButtonLink> : null}
    </div>
  );
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} actions={rows.length > 0 ? find : null} />
      {rows.length === 0 ? <EmptyState title={t("empty")} action={find}>{t("emptyBody")}</EmptyState> : (
        <ul className="max-w-4xl space-y-5">
          {rows.map((row) => (
            <li key={row.id}>
              <Panel title={row.targetName} actions={<Badge tone={toneOf(row.status)}>{labels(`decision.${row.status}`)}</Badge>}>
                <p className="figures">{labels(`relationship.${row.kind}`)}. {row.endedOn ? t("period", { start: format.day(row.startedOn), end: format.day(row.endedOn) }) : t("ongoing", { start: format.day(row.startedOn) })}.</p>
                <p className="mt-2 max-w-[66ch] whitespace-pre-line break-words text-soft">{row.description}</p>
                {row.reason ? <div className="mt-4"><Notice tone="caution" title={t("reason")}>{row.reason}</Notice></div> : null}
                {row.status === "verified" && (row.hasReview || !row.targetArchived) ? <div className="mt-5">{row.hasReview ? <span className="text-soft">{t("reviewed")}</span> : <ButtonLink href={`/app/reviews/new?relationship=${row.id}`}>{t("write")}</ButtonLink>}</div> : null}
                {row.status === "info_requested" ? (
                  <div className="mt-6 border-t border-line pt-5">
                    <OpForm action={`/api/v1/relationships/${row.id}/evidence`} submitLabel={t("addEvidence")} success={t("sent")} fields={[
                      { name: "files", label: t("form.files"), type: "files", purpose: "relationship", required: true }, { name: "note", label: t("note"), type: "textarea", rows: 3, maxLength: 1500 },
                    ]} />
                  </div>
                ) : null}
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
