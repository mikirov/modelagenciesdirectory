import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getTranslations } from "next-intl/server";
import { FileLink } from "@/components/form/file-link";
import { OpButton } from "@/components/form/op-button";
import { Details, EmptyState, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb, schema } from "@/lib/db";
import { dateFormat } from "@/lib/i18n/format";

export default async function GuardianChecksPage() {
  const actor = await requireStaff("verification");
  const db = getDb();
  const minor = alias(schema.users, "minor");
  const [t, format, rows] = await Promise.all([
    getTranslations("admin"), dateFormat(actor),
    db.select({ record: schema.verificationRecords, relationship: schema.guardianRelationships, minorName: minor.name, accountName: schema.users.name }).from(schema.verificationRecords)
      .innerJoin(schema.guardianRelationships, eq(schema.guardianRelationships.id, schema.verificationRecords.guardianRelationshipId))
      .innerJoin(minor, eq(minor.id, schema.guardianRelationships.minorUserId)).innerJoin(schema.users, eq(schema.users.id, schema.verificationRecords.userId))
      .where(and(eq(schema.verificationRecords.kind, "guardian"), eq(schema.verificationRecords.status, "pending"), eq(schema.guardianRelationships.status, "consented"))).orderBy(asc(schema.verificationRecords.createdAt)).limit(50),
  ]);
  const ids = rows.map((row) => row.relationship.id);
  const documents = ids.length
    ? await db.select({ relationshipId: schema.verificationDocuments.guardianRelationshipId, id: schema.files.id, name: schema.files.originalName }).from(schema.verificationDocuments)
        .innerJoin(schema.files, eq(schema.files.id, schema.verificationDocuments.fileId)).where(and(inArray(schema.verificationDocuments.guardianRelationshipId, ids), isNull(schema.files.deletedAt)))
    : [];
  return (
    <>
      <PageHeader title={t("verification.title")} intro={t("verification.intro")} />
      {rows.length === 0 ? <EmptyState title={t("common.none")} /> : (
        <div className="space-y-6">
          {rows.map(({ record, relationship, minorName, accountName }) => (
            <Panel key={record.id} title={relationship.guardianName}>
              <div className="space-y-5">
                <Details columns={2} items={[
                  { label: t("verification.guardianOf"), value: `${minorName} (${relationship.relationship})` },
                  { label: t("common.searchHelp"), value: `${accountName}, ${relationship.guardianEmail}` },
                  relationship.consentedAt && { label: t("common.submitted"), value: format.dateTime(relationship.consentedAt) },
                  { label: t("verification.open"), value: <ul>{documents.filter((file) => file.relationshipId === relationship.id).map((file) => <li key={file.id}><FileLink id={file.id} name={file.name} label={t("common.openFile")} /></li>)}</ul> },
                ]} />
                <div className="flex flex-wrap gap-3">
                  <OpButton action={`/api/v1/admin/verifications/${record.id}/decide`} body={{ status: "verified" }} label={t("applications.verify")} variant="primary" />
                  <OpButton action={`/api/v1/admin/verifications/${record.id}/decide`} body={{ status: "rejected" }} label={t("applications.rejectCheck")} variant="destructive" confirm={{ title: t("applications.rejectCheckTitle"), confirmLabel: t("applications.rejectCheck"), fields: [{ name: "reason", label: t("common.reason"), type: "textarea", required: true, maxLength: 2000 }] }} />
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
