import { eq } from "drizzle-orm";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { FileLink } from "@/components/form/file-link";
import { OpButton } from "@/components/form/op-button";
import type { FieldSpec } from "@/components/form/types";
import { Badge, Chip, Details, Notice, PageHeader, Panel, Timeline } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb, schema } from "@/lib/db";
import { applicationDetail } from "@/lib/domain/applications";
import { ADULT_AGE, AGENCY_ROLES, type JobCategory } from "@/lib/domain/constants";
import { countryName } from "@/lib/domain/countries";
import { ageOn, today } from "@/lib/domain/dates";
import { dateFormat } from "@/lib/i18n/format";
import { canStaff } from "@/lib/permissions/check";
import { toneOf } from "@/lib/ui/tones";

export default async function ApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("applications");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = getDb();
  const detail = await applicationDetail(db, id);
  if (!detail) notFound();
  const [t, labels, form, format] = await Promise.all([getTranslations("admin"), getTranslations("labels"), getTranslations("apply.form"), dateFormat(actor)]);
  const { application, checks, documents, guardians, events } = detail;
  const hasAgencySnapshot = typeof application.answers.motherAgencyName === "string" || typeof application.answers.newAgencyName === "string";
  const selectedId = typeof application.answers.motherAgencyId === "string" && /^[0-9a-f-]{36}$/i.test(application.answers.motherAgencyId) ? application.answers.motherAgencyId : null;
  const selectedAgencyName = application.role === "represented_model" && !hasAgencySnapshot && selectedId
    ? (await db.select({ name: schema.agencyProfiles.name }).from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, selectedId)).limit(1))[0]?.name ?? null
    : null;
  const isMinor = application.dateOfBirth ? ageOn(application.dateOfBirth, today()) < ADULT_AGE : false;
  const own = application.userId === actor.userId;
  const selfReviewBlocked = own && !actor.staffRoles.includes("super_admin");
  const path = `/api/v1/admin/applications/${id}`;

  const hiddenAnswers = new Set(["motherAgencyId", "createdAgencyId", "newAgencyLogo"]);
  const show = (key: string, value: unknown): string => {
    if (key === "motherAgencySource") return form(value === "existing" ? "motherAgencySourceExisting" : "motherAgencySourceNew");
    if (key === "newAgencyKind") return labels(`agencyKind.${value as "local" | "mother"}`);
    if (Array.isArray(value)) return value.map((item) => labels(`job.${item as JobCategory}`)).join(", ");
    if (/country/i.test(key)) return countryName(String(value));
    if (key === "representedSince") return format.day(String(value));
    return String(value);
  };
  const title = (key: string): string => {
    const name = { experience: application.role === "photographer" ? "experiencePhotographer" : application.role === "brand_client" ? "experienceBrand" : "experienceModel", city: AGENCY_ROLES.includes(application.role) ? "businessCity" : "city", country: AGENCY_ROLES.includes(application.role) ? "businessCountry" : "country" }[key] ?? key;
    return form.has(name as never) ? form(name as "professionalName") : key;
  };
  const note: FieldSpec = { name: "internalNote", label: t("common.internalNote"), help: t("common.internalNoteHelp"), type: "textarea", rows: 3, maxLength: 2000 };
  const message: FieldSpec = { name: "message", label: t("common.message"), help: t("common.messageHelp"), type: "textarea", required: true, maxLength: 2000 };

  return (
    <>
      <PageHeader
        back={<Link className="link" href="/admin/applications">{t("common.back")}</Link>}
        title={(
          <span className="inline-flex items-center gap-3">
            {application.profileImageFileId ? <img src={`/api/media/${application.profileImageFileId}`} alt={detail.name} width={56} height={56} loading="lazy" className="size-14 shrink-0 rounded-control bg-sunken object-cover ring-1 ring-line" /> : null}
            {detail.name}
          </span>
        )}
        intro={<span className="flex flex-wrap items-center gap-4">{labels(`role.${application.role}`)}<Badge tone={toneOf(application.status)}>{labels(`application.${application.status}`)}</Badge>{isMinor ? <Chip>{t("applications.under18")}</Chip> : null}</span>}
        actions={selfReviewBlocked ? null : application.status === "submitted" ? (
          <OpButton action={`${path}/start`} label={t("applications.start")} variant="primary" />
        ) : application.status === "under_review" ? (
          <>
            <OpButton action={`${path}/request-information`} label={t("applications.request")} confirm={{ title: t("applications.requestTitle"), confirmLabel: t("applications.request"), fields: [message, note] }} />
            <OpButton action={`${path}/reject`} label={t("applications.reject")} variant="destructive" confirm={{ title: t("applications.rejectTitle"), confirmLabel: t("applications.reject"), fields: [message, note] }} />
            <OpButton
              action={`${path}/approve`} label={t("applications.approve")} variant="primary"
              confirm={{
                title: t("applications.approveTitle"), body: t("applications.approveBody"), confirmLabel: t("applications.approve"),
                fields: [
                  ...(detail.similar.length > 0 ? [{ name: "agencyId", label: t("applications.listing"), help: t("applications.listingHelp"), type: "select", defaultValue: application.existingAgencyId ?? "", options: detail.similar.map((item) => ({ value: item.id, label: `${item.name}, ${item.city}` })) } satisfies FieldSpec] : []),
                  note,
                ],
              }}
            />
          </>
        ) : null}
      />
      <div className="space-y-6">
        {selfReviewBlocked ? <Notice tone="caution" title={t("applications.ownApplication")} /> : null}
        <div className="grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
          <div className="space-y-6">
            <Panel title={t("applications.answers")}>
              <Details
                columns={2}
                items={[
                  { label: t("common.searchHelp"), value: `${detail.name}, ${detail.email}` },
                  application.dateOfBirth && { label: form("dateOfBirth"), value: `${format.day(application.dateOfBirth)} (${t("applications.age", { age: ageOn(application.dateOfBirth, today()) })})` },
                  selectedAgencyName && { label: t("applications.agency"), value: selectedAgencyName },
                  ...Object.entries(application.answers).filter(([key]) => !key.endsWith("Files") && !hiddenAnswers.has(key)).map(([key, value]) => ({
                    label: title(key),
                    value: typeof value === "string" && value.startsWith("https://")
                      ? <a className="link" href={value} target="_blank" rel="noopener noreferrer nofollow">{value}</a>
                      : value == null ? t("common.notProvided") : <span className="whitespace-pre-line">{show(key, value)}</span>,
                  })),
                ]}
              />
            </Panel>
            <Panel title={t("common.files")}>
              {documents.length === 0 ? <p className="text-soft">{t("common.notProvided")}</p> : (
                <ul className="space-y-1">
                  {documents.map((file) => (
                    <li key={file.id} className="flex flex-wrap justify-between gap-4"><FileLink id={file.id} name={file.name} label={t("common.openFile")} /><span className="text-sm text-soft">{file.purpose === "identity" ? form("identityFiles") : file.purpose === "business" ? form("businessFiles") : labels("check.role")}</span></li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
          <div className="space-y-6">
            <Panel title={t("applications.checks")} intro={t("applications.checksIntro")}>
              <ul className="divide-y divide-line">
                {checks.map((check) => (
                  <li key={check.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap justify-between gap-3"><span className="font-medium">{labels(`check.${check.kind}`)}</span><Badge tone={toneOf(check.status)}>{labels(`decision.${check.status}`)}</Badge></div>
                    {check.reason ? <p className="text-sm text-soft">{check.reason}</p> : null}
                    {canStaff(actor, "verification") && !selfReviewBlocked && ["under_review", "submitted"].includes(application.status) ? (
                      <div className="flex flex-wrap gap-3">
                        {check.status !== "verified" ? <OpButton action={`/api/v1/admin/verifications/${check.id}/decide`} body={{ status: "verified" }} label={t("applications.verify")} /> : null}
                        {check.status !== "rejected" ? <OpButton action={`/api/v1/admin/verifications/${check.id}/decide`} body={{ status: "rejected" }} label={t("applications.rejectCheck")} variant="tertiary" confirm={{ title: t("applications.rejectCheckTitle"), confirmLabel: t("applications.rejectCheck"), fields: [{ name: "reason", label: t("common.reason"), type: "textarea", required: true, maxLength: 2000 }] }} /> : null}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
              {canStaff(actor, "verification") ? null : <p className="mt-4 text-sm text-soft">{t("applications.verificationNeeded")}</p>}
            </Panel>
            {isMinor ? (
              <Panel title={t("applications.guardian")}>
                {guardians.length === 0 ? <p className="text-soft">{t("applications.noGuardian")}</p> : (
                  <ul className="space-y-4">
                    {guardians.map((guardian) => (
                      <li key={guardian.id}><p className="font-medium">{guardian.guardianName}, {guardian.relationship}</p><p className="break-all text-sm text-soft">{guardian.guardianEmail}</p><Badge tone={toneOf(guardian.status)}>{labels(`guardian.${guardian.status}`)}</Badge></li>
                    ))}
                  </ul>
                )}
                {canStaff(actor, "verification") ? <p className="mt-4"><Link className="link" href="/admin/verification">{t("verification.title")}</Link></p> : null}
              </Panel>
            ) : null}
            <Panel title={t("common.history")}>
              <Timeline items={events.map((event) => ({
                key: event.id, title: labels(`application.${event.toStatus}`), at: format.dateTime(event.createdAt), tone: toneOf(event.toStatus),
                detail: event.message || event.internalNote ? <>{event.message ? <p>{event.message}</p> : null}{event.internalNote ? <p className="mt-1 text-soft">{t("common.internal")}: {event.internalNote}</p> : null}</> : null,
              }))} />
            </Panel>
          </div>
        </div>
      </div>
    </>
  );
}
