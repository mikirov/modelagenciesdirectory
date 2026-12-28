import { eq } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { ReviewBody } from "@/components/directory/own-review";
import { ReportSummary } from "@/components/finance/report-summary";
import { FileLink } from "@/components/form/file-link";
import { Details } from "@/components/ui/primitives";
import { getDb, schema } from "@/lib/db";
import { relationshipEvidence, reviewTarget } from "@/lib/domain/relationships";
import { getReview, REVIEW_TYPES, reviewExtras, targetName } from "@/lib/domain/reviews";
import { dateFormat } from "@/lib/i18n/format";

/** Everything the guardian is asked to approve, in full, including the evidence. */
export async function ApprovalSubject({ subject, subjectId }: { subject: "relationship" | "agency_review" | "financial_report"; subjectId: string }) {
  const db = getDb();
  const [labels, t, ui, format] = await Promise.all([getTranslations("labels"), getTranslations("reviews"), getTranslations("admin.common"), dateFormat()]);
  const heading = <h3 className="mb-4 font-semibold">{labels(`approvalSubject.${subject}`)}</h3>;
  if (subject === "financial_report") return <div>{heading}<ReportSummary reportId={subjectId} /></div>;
  if (subject === "agency_review") {
    const review = (await Promise.all(REVIEW_TYPES.map((type) => getReview(db, type, subjectId)))).find((row) => row !== null);
    if (!review) return heading;
    return <div>{heading}<p className="mb-3 text-soft">{t("list.of", { name: await targetName(db, review) })}</p><ReviewBody title={review.title} body={review.body} scores={(await reviewExtras(db, review)).scores} /></div>;
  }
  const [row] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, subjectId)).limit(1);
  if (!row) return heading;
  const [target, evidence] = await Promise.all([reviewTarget(db, row.targetAgencyId ? "agency" : row.targetModelId ? "model" : row.targetPhotographerId ? "photographer" : "brand", (row.targetAgencyId ?? row.targetModelId ?? row.targetPhotographerId ?? row.targetBrandId)!), relationshipEvidence(db, [row.id])]);
  return (
    <div>
      {heading}
      <Details columns={2} items={[
        { label: labels(`relationship.${row.kind}`), value: target?.name },
        { label: t("relationships.form.startedOn"), value: row.endedOn ? t("relationships.period", { start: format.day(row.startedOn), end: format.day(row.endedOn) }) : format.day(row.startedOn) },
        { label: t("relationships.form.description"), value: <span className="whitespace-pre-line">{row.description}</span> },
        { label: t("relationships.form.files"), value: <ul>{evidence.map((file) => <li key={file.id}><FileLink id={file.id} name={file.name} label={ui("openFile")} /></li>)}</ul> },
      ]} />
    </div>
  );
}
