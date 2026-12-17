import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { imageField, ProfileArchiveButton, ProfileOwnerPanel, reasonField, visibilityOptions } from "@/components/admin/profile";
import { OpForm } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";
import { Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { adminBrandDetail } from "@/lib/domain/admin-profiles";
import { countryName, countryOptions } from "@/lib/domain/countries";

export default async function AdminBrandPage({ params }: { params: Promise<{ userId: string }> }) {
  await requireStaff("users");
  const { userId } = await params;
  const isNew = userId === "new";
  const detail = isNew ? null : await adminBrandDetail(getDb(), userId);
  if (!isNew && !detail) notFound();
  const [t, common] = await Promise.all([getTranslations("admin"), getTranslations("admin.common")]);
  const archived = Boolean(detail?.archived);
  const fields: FieldSpec[] = [
    ...(isNew ? [{ name: "ownerEmail", label: t("profiles.ownerEmail"), help: t("profiles.ownerEmailHelp"), type: "email" as const, maxLength: 254 }] : []),
    { name: "claimable", label: t("profiles.claimable"), help: t("profiles.claimableHelp"), type: "checkbox", required: true, defaultValue: detail?.claimable ?? false },
    { name: "companyName", label: t("brands.companyName"), required: true, half: true, maxLength: 120, defaultValue: detail?.companyName },
    { name: "country", label: t("brands.country"), type: "select", required: true, half: true, options: countryOptions(), defaultValue: detail?.country },
    { name: "website", label: t("brands.website"), type: "url", half: true, maxLength: 500, defaultValue: detail?.website ?? "" },
    { name: "representativeName", label: t("brands.representativeName"), required: true, half: true, maxLength: 120, defaultValue: detail?.representativeName },
    { name: "position", label: t("brands.position"), required: true, half: true, maxLength: 80, defaultValue: detail?.position },
    { name: "visibility", label: t("brands.visibility"), type: "select", required: true, half: true, options: visibilityOptions({ private: t("profiles.private"), members: t("profiles.members") }), defaultValue: detail?.visibility ?? "members" },
    imageField("image", t("profiles.image"), t("profiles.imageHelp"), "profile_image", detail?.profileImageFileId),
    reasonField(common("reason"), t("profiles.reasonHelp")),
  ];
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/admin/brands">{t("brands.title")}</Link>}
        title={detail?.companyName ?? t("brands.new")}
        intro={detail ? countryName(detail.country) : undefined}
        actions={detail ? <ProfileArchiveButton apiPath={`/api/v1/admin/brands/${userId}`} archived={archived} /> : null}
      />
      {detail && archived ? <div className="mb-6"><Notice tone="caution" title={t("profiles.archivedTitle")}>{t("profiles.archivedBody")}</Notice></div> : null}
      <div className="grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
        {detail && archived ? (
          <Panel title={t("brands.title")}>
            <Details columns={2} items={[
              { label: t("brands.companyName"), value: detail.companyName },
              { label: t("brands.country"), value: countryName(detail.country) },
              { label: t("brands.website"), value: detail.website ?? "" },
              { label: t("brands.representativeName"), value: detail.representativeName },
              { label: t("brands.position"), value: detail.position },
              { label: t("brands.visibility"), value: detail.visibility === "members" ? t("profiles.members") : t("profiles.private") },
              { label: t("profiles.claimable"), value: detail.claimable ? t("profiles.yes") : t("profiles.no") },
            ]} />
          </Panel>
        ) : (
          <Panel>
            <OpForm
              action={isNew ? "/api/v1/admin/brands" : `/api/v1/admin/brands/${userId}`} method={isNew ? "POST" : "PATCH"}
              submitLabel={isNew ? t("brands.create") : t("brands.save")} success={t("brands.saved")}
              redirectTo={isNew ? "/admin/brands/{id}" : undefined} fields={fields} sendEmpty={!isNew}
            />
          </Panel>
        )}
        {detail ? <ProfileOwnerPanel userId={detail.userId} name={detail.ownerName} email={detail.ownerEmail} placeholder={detail.placeholder} /> : null}
      </div>
    </>
  );
}
