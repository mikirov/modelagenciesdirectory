import { getTranslations } from "next-intl/server";
import { FileLink } from "@/components/form/file-link";
import { Details, Notice } from "@/components/ui/primitives";
import type { professionalRelationships } from "@/lib/db/schema";
import { dateFormat } from "@/lib/i18n/format";
import type { Actor } from "@/lib/permissions/check";

export interface EvidenceFile {
  id: string;
  name: string;
}

/** Private files. The link is made when it is used, and the opening is logged. */
export async function EvidenceList({ files, empty }: { files: EvidenceFile[]; empty: string }) {
  const t = await getTranslations("admin.common");
  if (files.length === 0) return <span className="text-soft">{empty}</span>;
  return <ul>{files.map((file) => <li key={file.id}><FileLink id={file.id} name={file.name} label={t("openFile")} /></li>)}</ul>;
}

/** What the member says about the work, with the evidence for it. */
export async function RelationshipDetails({ actor, relationship, submitter, target, evidence }: {
  actor: Actor; relationship: typeof professionalRelationships.$inferSelect; submitter: string; target: string; evidence: EvidenceFile[];
}) {
  const [t, p, labels, member, format] = await Promise.all([getTranslations("admin"), getTranslations("platform.relationships"), getTranslations("labels"), getTranslations("reviews.relationships"), dateFormat(actor)]);
  return (
    <Details columns={2} items={[
      { label: t("relationships.from"), value: submitter },
      { label: t("relationships.as"), value: labels(`role.${relationship.role}`) },
      { label: t("relationships.target"), value: target },
      { label: t("relationships.kind"), value: labels(`relationship.${relationship.kind}`) },
      { label: t("relationships.period"), value: relationship.endedOn ? member("period", { start: format.day(relationship.startedOn), end: format.day(relationship.endedOn) }) : member("ongoing", { start: format.day(relationship.startedOn) }) },
      { label: t("common.submitted"), value: format.dateTime(relationship.createdAt) },
      { label: t("relationships.description"), value: <span className="whitespace-pre-line">{relationship.description}</span> },
      { label: p("evidence"), value: <EvidenceList files={evidence} empty={p("noEvidence")} /> },
    ]} />
  );
}

/**
 * Shown in place of the whole case when the reviewer is part of it. They could be
 * the reviewed party, who must not learn who wrote a review or see its evidence.
 */
export async function ConflictNotice() {
  const t = await getTranslations("platform.conflict");
  return <Notice tone="caution" title={t("title")}>{t("body")}</Notice>;
}
