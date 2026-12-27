import { and, asc, eq, isNull, ne } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { applicationEventsFor, attachedFiles, myApplications } from "@/lib/domain/applications";
import { AGENCY_ROLES, MEMBER_ROLES, MODEL_ROLES, type MemberRole } from "@/lib/domain/constants";
import { applicationFields } from "@/lib/forms/application-fields";

type Props = { params: Promise<{ role: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { role } = await params;
  if (!MEMBER_ROLES.includes(role as MemberRole)) return {};
  const [t, labels] = await Promise.all([getTranslations("apply.form"), getTranslations("labels.role")]);
  return { title: t("title", { role: labels(role as MemberRole) }) };
}

export default async function ApplyRolePage({ params, searchParams }: Props) {
  const actor = await requireActor();
  const role = (await params).role as MemberRole;
  if (!MEMBER_ROLES.includes(role)) notFound();
  const { agency } = await searchParams;
  const db = getDb();
  const mine = await myApplications(db, actor.userId);
  if (actor.roles.length > 0) redirect("/app");
  if (mine.some((item) => item.role !== role && !["rejected", "withdrawn"].includes(item.status))) redirect("/app/application");
  const application = mine.find((item) => item.role === role);
  if (application && !["draft", "info_requested", "rejected", "withdrawn"].includes(application.status)) redirect("/app/application");
  const createdAgencyId = role === "represented_model" && typeof application?.answers.createdAgencyId === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(application.answers.createdAgencyId)
    ? application.answers.createdAgencyId : null;

  const [t, labels, settings, attached, listings, events] = await Promise.all([
    getTranslations("apply"), getTranslations("labels.role"), getSettings(),
    application ? attachedFiles(db, application.id) : [],
    role === "represented_model"
      ? db.select({ id: schema.agencyProfiles.id, slug: schema.agencyProfiles.slug, name: schema.agencyProfiles.name, city: schema.agencyProfiles.city }).from(schema.agencyProfiles)
          .where(and(
            eq(schema.agencyProfiles.listed, true), isNull(schema.agencyProfiles.archivedAt),
            createdAgencyId ? ne(schema.agencyProfiles.id, createdAgencyId) : undefined,
          )).orderBy(asc(schema.agencyProfiles.name)).limit(500)
      : AGENCY_ROLES.includes(role)
        ? db.select({ id: schema.agencyProfiles.id, slug: schema.agencyProfiles.slug, name: schema.agencyProfiles.name, city: schema.agencyProfiles.city }).from(schema.agencyProfiles)
            .where(and(eq(schema.agencyProfiles.listed, true), isNull(schema.agencyProfiles.claimedAt), isNull(schema.agencyProfiles.archivedAt), eq(schema.agencyProfiles.kind, "mother"))).orderBy(asc(schema.agencyProfiles.name)).limit(500)
        : [],
    application ? applicationEventsFor(db, application.id) : [],
  ]);
  const chosen = listings.find((item) => item.slug === agency)?.id ?? application?.existingAgencyId ?? null;
  const minimumAge = settings["minors.registration_open"] ? settings["minors.minimum_age"] : null;
  const fields = await applicationFields(role, { answers: application?.answers ?? {}, dateOfBirth: application?.dateOfBirth ?? null, existingAgencyId: chosen, profileImageFileId: application?.profileImageFileId ?? null }, attached, listings, minimumAge);
  const request = application?.status === "info_requested" ? events.filter((event) => event.toStatus === "info_requested").at(-1) : undefined;
  const minorsClosed = MODEL_ROLES.includes(role) && minimumAge === null;

  return (
    <>
      <PageHeader back={<Link className="link" href="/app/apply">{t("title")}</Link>} title={t("form.title", { role: labels(role) })} intro={t("form.intro")} />
      <div className="max-w-3xl space-y-6">
        {request?.message ? <Notice tone="caution" title={t("status.from")}>{request.message}</Notice> : null}
        {minorsClosed ? <Notice>{t("form.minorsClosed")}</Notice> : null}
        <Panel>
          <OpForm
            action="/api/v1/applications" extra={{ role }} fields={fields} submitLabel={t("form.submit")} redirectTo="/app/application" note={t("form.privacyNote")}
            draft={application && application.status !== "draft" ? undefined : { label: t("form.draft"), success: t("form.draftSaved") }}
          />
        </Panel>
      </div>
    </>
  );
}
