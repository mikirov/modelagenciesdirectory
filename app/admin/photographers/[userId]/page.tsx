import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { imageField, ProfileArchiveButton, ProfileOwnerPanel, reasonField, visibilityOptions } from "@/components/admin/profile";
import { OpForm } from "@/components/form/op-form";
import { Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { adminPhotographerDetail } from "@/lib/domain/admin-profiles";
import { countryName, countryOptions } from "@/lib/domain/countries";

export default async function AdminPhotographerPage({ params }: { params: Promise<{ userId: string }> }) {
  await requireStaff("users");
  const { userId } = await params;
  const detail = await adminPhotographerDetail(getDb(), userId);
  if (!detail) notFound();
  const [t, common] = await Promise.all([getTranslations("admin"), getTranslations("admin.common")]);
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/admin/photographers">{t("photographers.title")}</Link>}
        title={detail.professionalName}
        intro={[detail.city, countryName(detail.country)].filter(Boolean).join(", ")}
        actions={<ProfileArchiveButton apiPath={`/api/v1/admin/photographers/${userId}`} archived={detail.archived} />}
      />
      {detail.archived ? <div className="mb-6"><Notice tone="caution" title={t("profiles.archivedTitle")}>{t("profiles.archivedBody")}</Notice></div> : null}
      <div className="grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
        {detail.archived ? (
          <Panel title={t("photographers.title")}>
            <Details columns={2} items={[
              { label: t("photographers.professionalName"), value: detail.professionalName },
              { label: t("photographers.country"), value: countryName(detail.country) },
              { label: t("photographers.city"), value: detail.city ?? "" },
              { label: t("photographers.portfolioUrl"), value: detail.portfolioUrl },
              { label: t("profiles.visibility"), value: detail.visibility === "members" ? t("profiles.members") : t("profiles.private") },
              { label: t("profiles.claimable"), value: detail.claimable ? t("profiles.yes") : t("profiles.no") },
            ]} />
          </Panel>
        ) : (
          <Panel>
            <OpForm
              action={`/api/v1/admin/photographers/${userId}`} method="PATCH" submitLabel={t("photographers.save")} success={t("photographers.saved")}
              sendEmpty fields={[
                { name: "professionalName", label: t("photographers.professionalName"), required: true, half: true, maxLength: 120, defaultValue: detail.professionalName },
                { name: "country", label: t("photographers.country"), type: "select", required: true, half: true, options: countryOptions(), defaultValue: detail.country },
                { name: "city", label: t("photographers.city"), half: true, maxLength: 80, defaultValue: detail.city ?? "" },
                { name: "portfolioUrl", label: t("photographers.portfolioUrl"), type: "url", required: true, half: true, maxLength: 500, defaultValue: detail.portfolioUrl },
                { name: "visibility", label: t("profiles.visibility"), type: "select", required: true, half: true, options: visibilityOptions({ private: t("profiles.private"), members: t("profiles.members") }), defaultValue: detail.visibility },
                { name: "claimable", label: t("profiles.claimable"), help: t("profiles.claimableHelp"), type: "checkbox", required: true, defaultValue: detail.claimable },
                imageField("image", t("profiles.image"), t("profiles.imageHelp"), "profile_image", detail.profileImageFileId),
                reasonField(common("reason"), t("profiles.reasonHelp")),
              ]}
            />
          </Panel>
        )}
        <ProfileOwnerPanel userId={detail.userId} name={detail.ownerName} email={detail.ownerEmail} placeholder={detail.placeholder} />
      </div>
    </>
  );
}
