import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { imageField, ProfileArchiveButton, ProfileOwnerPanel, reasonField, visibilityOptions } from "@/components/admin/profile";
import { OpForm } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";
import { Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { adminModelDetail } from "@/lib/domain/admin-profiles";
import { ADULT_AGE } from "@/lib/domain/constants";
import { countryName, countryOptions } from "@/lib/domain/countries";
import { ageOn, today } from "@/lib/domain/dates";
import { isUuid } from "@/lib/ui/query";

export default async function AdminModelPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff("users");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const detail = await adminModelDetail(getDb(), id);
  if (!detail) notFound();
  const [t, common] = await Promise.all([getTranslations("admin"), getTranslations("admin.common")]);
  const minor = detail.dateOfBirth !== null && ageOn(detail.dateOfBirth, today()) < ADULT_AGE;
  const fields: FieldSpec[] = [
    { name: "professionalName", label: t("models.professionalName"), required: true, half: true, maxLength: 120, defaultValue: detail.professionalName },
    { name: "dateOfBirth", label: t("models.dateOfBirth"), help: t("models.dateOfBirthHelp"), type: "date", required: true, half: true, defaultValue: detail.dateOfBirth ?? "" },
    { name: "country", label: t("models.country"), type: "select", required: true, half: true, options: countryOptions(), defaultValue: detail.country },
    { name: "city", label: t("models.city"), half: true, maxLength: 80, defaultValue: detail.city ?? "" },
    { name: "showCity", label: t("models.showCity"), type: "checkbox", required: true, defaultValue: detail.showCity },
    ...(minor ? [] : [{ name: "visibility", label: t("profiles.visibility"), type: "select" as const, required: true, half: true, options: visibilityOptions({ private: t("profiles.private"), members: t("profiles.members") }), defaultValue: detail.visibility }]),
    { name: "claimable", label: t("profiles.claimable"), help: t("profiles.claimableHelp"), type: "checkbox", required: true, defaultValue: detail.claimable },
    { name: "bio", label: t("models.bio"), type: "textarea", maxLength: 1000, defaultValue: detail.bio },
    { name: "experience", label: t("models.experience"), type: "textarea", maxLength: 2000, defaultValue: detail.experience },
    { name: "portfolioUrl", label: t("models.portfolioUrl"), type: "url", half: true, maxLength: 500, defaultValue: detail.portfolioUrl ?? "" },
    { name: "instagramUrl", label: t("models.instagramUrl"), type: "url", half: true, maxLength: 500, defaultValue: detail.instagramUrl ?? "" },
    imageField("image", t("profiles.image"), t("profiles.imageHelp"), "profile_image", detail.profileImageFileId),
    reasonField(common("reason"), t("profiles.reasonHelp")),
  ];
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/admin/models">{t("models.title")}</Link>}
        title={detail.professionalName}
        intro={[detail.city, countryName(detail.country)].filter(Boolean).join(", ")}
        actions={<ProfileArchiveButton apiPath={`/api/v1/admin/models/${id}`} archived={detail.archived} />}
      />
      {detail.archived ? <div className="mb-6"><Notice tone="caution" title={t("profiles.archivedTitle")}>{t("profiles.archivedBody")}</Notice></div> : null}
      {!detail.archived && minor ? <div className="mb-6"><Notice tone="caution">{t("models.minorVisibility")}</Notice></div> : null}
      <div className="grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
        {detail.archived ? (
          <Panel title={t("models.title")}>
            <Details columns={2} items={[
              { label: t("models.professionalName"), value: detail.professionalName },
              { label: t("models.dateOfBirth"), value: detail.dateOfBirth ?? "" },
              { label: t("models.country"), value: countryName(detail.country) },
              { label: t("models.city"), value: detail.city ?? "" },
              { label: t("profiles.visibility"), value: detail.visibility === "members" ? t("profiles.members") : t("profiles.private") },
              { label: t("profiles.claimable"), value: detail.claimable ? t("profiles.yes") : t("profiles.no") },
            ]} />
          </Panel>
        ) : (
          <Panel>
            <OpForm
              action={`/api/v1/admin/models/${id}`} method="PATCH" submitLabel={t("models.save")} success={t("models.saved")}
              fields={fields} sendEmpty
            />
          </Panel>
        )}
        <ProfileOwnerPanel userId={detail.userId} name={detail.ownerName} email={detail.ownerEmail} placeholder={detail.placeholder} />
      </div>
    </>
  );
}
