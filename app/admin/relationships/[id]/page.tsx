import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ConflictNotice, RelationshipDetails } from "@/components/admin/relationship-details";
import { RelationshipArchiveButton, relationshipFormFields, relationshipFormOptions } from "@/components/admin/relationship-form";
import { OpForm } from "@/components/form/op-form";
import { Badge, Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { today } from "@/lib/domain/dates";
import { isInvolvedInRelationship, relationshipForStaff } from "@/lib/domain/relationships";
import { dateFormat } from "@/lib/i18n/format";
import { isUuid } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

export default async function AdminRelationshipPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("relationships");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const db = getDb();
  const row = await relationshipForStaff(db, id);
  if (!row || row.relationship.status === "awaiting_guardian") notFound();
  const relationship = row.relationship;
  const [t, p, labels, format, options] = await Promise.all([
    getTranslations("admin.relationships"), getTranslations("platform.relationships"), getTranslations("labels"), dateFormat(actor),
    relationshipFormOptions(db, { agencyId: relationship.agencyId, targetAgencyId: relationship.targetAgencyId, targetModelId: relationship.targetModelId, targetPhotographerId: relationship.targetPhotographerId, targetBrandId: relationship.targetBrandId }),
  ]);
  const target = row.agencyName ?? row.modelName ?? "";
  const archived = relationship.archivedAt !== null;
  const involved = await isInvolvedInRelationship(db, actor, relationship);
  const evidence = row.evidence.map(({ id: fileId, name }) => ({ id: fileId, name }));
  const fields = archived || involved ? [] : await relationshipFormFields({
    editing: true,
    values: {
      subjectEmail: row.submitterEmail, role: relationship.role, agencyId: relationship.agencyId,
      targetAgencyId: relationship.targetAgencyId, targetModelId: relationship.targetModelId, kind: relationship.kind,
      startedOn: relationship.startedOn, endedOn: relationship.endedOn, description: relationship.description, status: relationship.status,
    },
    options,
    today: today(),
  });
  const stored = (
    <Panel title={t("details")}>
      <RelationshipDetails actor={actor} relationship={relationship} submitter={row.submitter} target={target} evidence={evidence} />
      {relationship.reason ? <div className="mt-6"><Notice tone="caution" title={p("decision")}>{relationship.reason}</Notice></div> : null}
      <div className="mt-6">
        <Details columns={2} items={[
          { label: t("subjectEmail"), value: <span className="break-all">{row.submitterEmail}</span> },
          relationship.decidedAt ? { label: t("decided"), value: format.dateTime(relationship.decidedAt) } : null,
        ]} />
      </div>
    </Panel>
  );
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/admin/relationships">{t("back")}</Link>}
        title={involved ? p("aboutOnly", { target }) : p("about", { submitter: row.submitter, target })}
        intro={(
          <span className="inline-flex flex-wrap items-center gap-3">
            <Badge tone={toneOf(relationship.status)}>{labels(`decision.${relationship.status}`)}</Badge>
            {archived ? <Badge tone="caution">{t("archived")}</Badge> : null}
          </span>
        )}
        actions={involved ? null : <RelationshipArchiveButton id={relationship.id} archived={archived} />}
      />
      {archived && !involved ? <div className="mb-6"><Notice tone="caution" title={t("archivedTitle")}>{t("archivedBody")}</Notice></div> : null}
      {involved ? (
        <Panel><ConflictNotice /></Panel>
      ) : archived ? (
        <div className="max-w-4xl">{stored}</div>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
          <Panel>
            <OpForm
              action={`/api/v1/admin/relationships/${relationship.id}`} method="PATCH"
              submitLabel={t("save")} success={t("saved")} fields={fields} sendEmpty resetOnSuccess={["files", "reason"]}
            />
          </Panel>
          {stored}
        </div>
      )}
    </>
  );
}
