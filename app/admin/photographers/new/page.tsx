import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { imageField, reasonField, visibilityOptions } from "@/components/admin/profile";
import { OpForm } from "@/components/form/op-form";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { countryOptions } from "@/lib/domain/countries";

export default async function AdminNewPhotographerPage() {
  await requireStaff("users");
  const [t, common] = await Promise.all([getTranslations("admin"), getTranslations("admin.common")]);
  return (
    <>
      <PageHeader back={<Link className="link" href="/admin/photographers">{t("photographers.title")}</Link>} title={t("photographers.new")} intro={t("photographers.createIntro")} />
      <Panel>
        <OpForm
          action="/api/v1/admin/photographers" submitLabel={t("photographers.create")} success={t("photographers.saved")} redirectTo="/admin/photographers/{id}"
          fields={[
            { name: "ownerEmail", label: t("profiles.ownerEmail"), help: t("profiles.ownerEmailHelp"), type: "email", maxLength: 254 },
            { name: "claimable", label: t("profiles.claimable"), help: t("profiles.claimableHelp"), type: "checkbox", required: true },
            { name: "professionalName", label: t("photographers.professionalName"), required: true, half: true, maxLength: 120 },
            { name: "country", label: t("photographers.country"), type: "select", required: true, half: true, options: countryOptions() },
            { name: "city", label: t("photographers.city"), half: true, maxLength: 80 },
            { name: "portfolioUrl", label: t("photographers.portfolioUrl"), type: "url", required: true, half: true, maxLength: 500 },
            { name: "visibility", label: t("profiles.visibility"), type: "select", required: true, half: true, options: visibilityOptions({ private: t("profiles.private"), members: t("profiles.members") }), defaultValue: "members" },
            imageField("image", t("profiles.image"), t("profiles.imageHelp"), "profile_image", null),
            reasonField(common("reason"), t("profiles.reasonHelp")),
          ]}
        />
      </Panel>
    </>
  );
}
