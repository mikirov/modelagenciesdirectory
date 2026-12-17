import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { QueueFilters, QueuePages } from "@/components/admin/filters";
import { FileLink } from "@/components/form/file-link";
import { OpButton } from "@/components/form/op-button";
import { Badge, Details, EmptyState, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb, schema } from "@/lib/db";
import { PROFILE_CLAIM_TARGET_TYPES } from "@/lib/db/schema/claims";
import { adminProfileClaims, isApprovableTarget, PROFILE_CLAIMS_PER_PAGE } from "@/lib/domain/profile-claims";
import { dateFormat } from "@/lib/i18n/format";
import { one, oneOf, pageOf, type Query } from "@/lib/ui/query";
import { toneOf } from "@/lib/ui/tones";

const claimStatusKey = (status: string) => (status === "verified" || status === "rejected" ? status : "pending");

export default async function ClaimsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const actor = await requireStaff("claims");
  const query = await searchParams;
  const statusParam = one(query, "status");
  const status = statusParam === "all" || statusParam === "verified" || statusParam === "rejected" ? statusParam : "pending";
  const targetType = oneOf(query, "targetType", PROFILE_CLAIM_TARGET_TYPES);
  const page = pageOf(query);
  const db = getDb();
  const [t, common, format, rows, profileClaims] = await Promise.all([
    getTranslations("admin"), getTranslations("admin.common"), dateFormat(actor),
    db.select({ claim: schema.agencyClaims, agency: { id: schema.agencyProfiles.id, name: schema.agencyProfiles.name, city: schema.agencyProfiles.city }, person: { name: schema.users.name, email: schema.users.email } })
      .from(schema.agencyClaims).innerJoin(schema.agencyProfiles, eq(schema.agencyProfiles.id, schema.agencyClaims.agencyId)).innerJoin(schema.users, eq(schema.users.id, schema.agencyClaims.userId))
      .where(eq(schema.agencyClaims.status, "pending")).orderBy(asc(schema.agencyClaims.createdAt)).limit(50),
    adminProfileClaims(db, { status, targetType, page }),
  ]);
  const ids = rows.map((row) => row.claim.id);
  const documents = ids.length ? await db.select({ claimId: schema.verificationDocuments.claimId, id: schema.files.id, name: schema.files.originalName }).from(schema.verificationDocuments)
    .innerJoin(schema.files, eq(schema.files.id, schema.verificationDocuments.fileId)).where(and(inArray(schema.verificationDocuments.claimId, ids), isNull(schema.files.deletedAt))) : [];
  return (
    <>
      <PageHeader title={t("claims.title")} intro={t("claims.intro")} />
      <div className="space-y-12">
        <section aria-labelledby="profile-claims">
          <div className="mb-6">
            <h2 id="profile-claims" className="heading text-[1.5rem]">{t("claims.profileTitle")}</h2>
            <p className="mt-2 max-w-[66ch] text-soft">{t("claims.profileIntro")}</p>
          </div>
          <QueueFilters
            query={query}
            search={false}
            selects={[
              {
                name: "status", label: common("status"), fallback: "pending",
                options: (["pending", "verified", "rejected"] as const).map((value) => ({ value, label: t(`claims.statuses.${value}`) })),
              },
              {
                name: "targetType", label: t("claims.targetType"),
                options: PROFILE_CLAIM_TARGET_TYPES.map((value) => ({ value, label: t(`claims.targetTypes.${value}`) })),
              },
            ]}
          />
          {profileClaims.rows.length === 0 ? <EmptyState title={common("none")}>{common("noneBody")}</EmptyState> : (
            <div className="space-y-6">
              {profileClaims.rows.map((row) => {
                const targetName = row.target?.displayName ?? row.targetId;
                const targetLink = row.target?.link ?? null;
                const eligible = row.target !== null && isApprovableTarget(row.target);
                const own = row.claimantId === actor.userId;
                const pending = row.status === "pending";
                return (
                  <Panel key={row.id} title={targetName}>
                    <div className="space-y-5">
                      <Details columns={2} items={[
                        { label: t("claims.target"), value: targetLink ? <Link className="link" href={targetLink}>{targetName}</Link> : targetName },
                        { label: t("claims.targetType"), value: t(`claims.targetTypes.${row.targetType}`) },
                        { label: t("claims.claimant"), value: `${row.claimantName}, ${row.claimantEmail}` },
                        { label: t("claims.status"), value: <Badge tone={toneOf(row.status)}>{t(`claims.statuses.${claimStatusKey(row.status)}`)}</Badge> },
                        { label: common("submitted"), value: format.dateTime(row.createdAt) },
                        row.position ? { label: t("claims.position"), value: row.position } : null,
                        { label: t("claims.statement"), value: <span className="whitespace-pre-line">{row.statement}</span> },
                        {
                          label: t("claims.evidence"),
                          value: row.evidence.length > 0
                            ? <ul>{row.evidence.map((file) => <li key={file.id}><FileLink id={file.id} name={file.name} label={common("openFile")} /></li>)}</ul>
                            : common("notProvided"),
                        },
                        !pending && { label: t("claims.reason"), value: row.reason ?? common("notProvided") },
                        !pending && row.decidedAt && { label: t("claims.decided"), value: format.dateTime(row.decidedAt) },
                      ]} />
                      {pending && own ? <Notice>{t("claims.ownClaim")}</Notice> : null}
                      {pending && !own && !eligible ? (
                        <Notice tone="caution">{row.target ? t("claims.ineligible") : t("claims.unavailable")}</Notice>
                      ) : null}
                      {pending && !own ? (
                        <div className="flex flex-wrap gap-3">
                          {eligible ? (
                            <OpButton action={`/api/v1/admin/profile-claims/${row.id}/decide`} body={{ approve: true }} label={t("claims.approve")} variant="primary" />
                          ) : null}
                          <OpButton
                            action={`/api/v1/admin/profile-claims/${row.id}/decide`}
                            body={{ approve: false }}
                            label={t("claims.reject")}
                            variant="destructive"
                            confirm={{
                              title: t("claims.rejectProfileTitle"), confirmLabel: t("claims.reject"),
                              fields: [{ name: "reason", label: t("common.reason"), help: t("common.messageHelp"), type: "textarea", required: true, maxLength: 2000 }],
                            }}
                          />
                        </div>
                      ) : null}
                    </div>
                  </Panel>
                );
              })}
            </div>
          )}
          <QueuePages path="/admin/claims" query={query} page={page} total={profileClaims.total} size={PROFILE_CLAIMS_PER_PAGE} />
        </section>
        <section aria-labelledby="agency-claims">
          <div className="mb-6">
            <h2 id="agency-claims" className="heading text-[1.5rem]">{t("claims.agencyTitle")}</h2>
            <p className="mt-2 max-w-[66ch] text-soft">{t("claims.agencyIntro")}</p>
          </div>
          {rows.length === 0 ? <EmptyState title={common("none")} /> : (
            <div className="space-y-6">
              {rows.map(({ claim, agency, person }) => (
                <Panel key={claim.id} title={agency.name}>
                  <div className="space-y-5">
                    <Details columns={2} items={[
                      { label: t("claims.agency"), value: <Link className="link" href={`/admin/agencies/${agency.id}`}>{agency.name}, {agency.city}</Link> },
                      { label: t("claims.person"), value: `${person.name}, ${person.email}` },
                      { label: t("claims.position"), value: claim.position },
                      { label: common("submitted"), value: format.dateTime(claim.createdAt) },
                      { label: t("claims.statement"), value: <span className="whitespace-pre-line">{claim.statement}</span> },
                      { label: common("files"), value: <ul>{documents.filter((file) => file.claimId === claim.id).map((file) => <li key={file.id}><FileLink id={file.id} name={file.name} label={common("openFile")} /></li>)}</ul> },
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
        </section>
      </div>
    </>
  );
}
