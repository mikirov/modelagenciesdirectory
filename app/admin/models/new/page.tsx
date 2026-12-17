import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { imageField, reasonField, visibilityOptions } from "@/components/admin/profile";
import { OpForm } from "@/components/form/op-form";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { countryOptions } from "@/lib/domain/countries";

export default async function AdminNewModelPage() {
  await requireStaff("users");
  const [t, common] = await Promise.all([getTranslations("admin"), getTranslations("admin.common")]);
  return (
    <>
      <PageHeader back={<Link className="link" href="/admin/models">{t("models.title")}</Link>} title={t("models.new")} intro={t("models.createIntro")} />
      <Panel>
        <OpForm
          action="/api/v1/admin/models" submitLabel={t("models.create")} success={t("models.saved")} redirectTo="/admin/models/{id}"
          fields={[
            { name: "ownerEmail", label: t("profiles.ownerEmail"), help: t("profiles.ownerEmailHelp"), type: "email", maxLength: 254 },
            { name: "claimable", label: t("profiles.claimable"), help: t("profiles.claimableHelp"), type: "checkbox", required: true },
            { name: "professionalName", label: t("models.professionalName"), required: true, half: true, maxLength: 120 },
            { name: "dateOfBirth", label: t("models.dateOfBirth"), help: t("models.dateOfBirthHelp"), type: "date", required: true, half: true },
            { name: "country", label: t("models.country"), type: "select", required: true, half: true, options: countryOptions() },
            { name: "city", label: t("models.city"), half: true, maxLength: 80 },
            { name: "showCity", label: t("models.showCity"), type: "checkbox", required: true },
            { name: "visibility", label: t("profiles.visibility"), help: t("models.visibilityHelp"), type: "select", options: visibilityOptions({ private: t("profiles.private"), members: t("profiles.members") }) },
            { name: "bio", label: t("models.bio"), type: "textarea", maxLength: 1000 },
            { name: "experience", label: t("models.experience"), type: "textarea", maxLength: 2000 },
            { name: "portfolioUrl", label: t("models.portfolioUrl"), type: "url", half: true, maxLength: 500 },
            { name: "instagramUrl", label: t("models.instagramUrl"), type: "url", half: true, maxLength: 500 },
            imageField("image", t("profiles.image"), t("profiles.imageHelp"), "profile_image", null),
            reasonField(common("reason"), t("profiles.reasonHelp")),
          ]}
        />
      </Panel>
    </>
  );
}
