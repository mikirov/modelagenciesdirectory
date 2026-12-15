import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { FileLink } from "@/components/form/file-link";
import { OpButton } from "@/components/form/op-button";
import { Details, EmptyState, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb, schema } from "@/lib/db";
import { dateFormat } from "@/lib/i18n/format";

export default async function ClaimsPage() {
  const actor = await requireStaff("claims");
  const db = getDb();
  const [t, format, rows] = await Promise.all([
    getTranslations("admin"), dateFormat(actor),
    db.select({ claim: schema.agencyClaims, agency: { id: schema.agencyProfiles.id, name: schema.agencyProfiles.name, city: schema.agencyProfiles.city }, person: { name: schema.users.name, email: schema.users.email } })
      .from(schema.agencyClaims).innerJoin(schema.agencyProfiles, eq(schema.agencyProfiles.id, schema.agencyClaims.agencyId)).innerJoin(schema.users, eq(schema.users.id, schema.agencyClaims.userId))
      .where(eq(schema.agencyClaims.status, "pending")).orderBy(asc(schema.agencyClaims.createdAt)).limit(50),
  ]);
  const ids = rows.map((row) => row.claim.id);
  const documents = ids.length ? await db.select({ claimId: schema.verificationDocuments.claimId, id: schema.files.id, name: schema.files.originalName }).from(schema.verificationDocuments)
    .innerJoin(schema.files, eq(schema.files.id, schema.verificationDocuments.fileId)).where(and(inArray(schema.verificationDocuments.claimId, ids), isNull(schema.files.deletedAt))) : [];
  return (
    <>
      <PageHeader title={t("claims.title")} intro={t("claims.intro")} />
      {rows.length === 0 ? <EmptyState title={t("common.none")} /> : (
        <div className="space-y-6">
          {rows.map(({ claim, agency, person }) => (
            <Panel key={claim.id} title={agency.name}>
              <div className="space-y-5">
                <Details columns={2} items={[
                  { label: t("claims.agency"), value: <Link className="link" href={`/admin/agencies/${agency.id}`}>{agency.name}, {agency.city}</Link> },
                  { label: t("claims.person"), value: `${person.name}, ${person.email}` },
                  { label: t("claims.position"), value: claim.position },
                  { label: t("common.submitted"), value: format.dateTime(claim.createdAt) },
                  { label: t("claims.statement"), value: <span className="whitespace-pre-line">{claim.statement}</span> },
                  { label: t("common.files"), value: <ul>{documents.filter((file) => file.claimId === claim.id).map((file) => <li key={file.id}><FileLink id={file.id} name={file.name} label={t("common.openFile")} /></li>)}</ul> },
                ]} />
                <div className="flex flex-wrap gap-3">
                  <OpButton action={`/api/v1/admin/claims/${claim.id}/decide`} body={{ approve: true }} label={t("claims.approve")} variant="primary" />
                  <OpButton action={`/api/v1/admin/claims/${claim.id}/decide`} body={{ approve: false }} label={t("claims.reject")} variant="destructive" confirm={{ title: t("claims.rejectTitle"), confirmLabel: t("claims.reject"), fields: [{ name: "reason", label: t("common.reason"), help: t("common.messageHelp"), type: "textarea", required: true, maxLength: 2000 }] }} />
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
