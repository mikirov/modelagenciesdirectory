import { getTranslations } from "next-intl/server";

/** What the guardian is being asked to approve. Filled in by later checkpoints. */
export async function ApprovalSubject({ subject }: { subject: "relationship" | "agency_review" | "financial_report"; subjectId: string }) {
  const labels = await getTranslations("labels.approvalSubject");
  return <h3 className="font-semibold">{labels(subject)}</h3>;
}
