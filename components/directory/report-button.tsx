import { getTranslations } from "next-intl/server";
import { OpButton } from "@/components/form/op-button";

export const ABUSE_CATEGORIES = ["inaccurate", "personal_information", "harassment", "discrimination", "fake", "impersonation", "minor_safety", "other"] as const;

export async function ReportButton({ subjectType, subjectId }: { subjectType: "agency" | "agency_review" | "model" | "model_review" | "photographer" | "photographer_review" | "brand" | "brand_review"; subjectId: string }) {
  const t = await getTranslations("trust.report");
  return (
    <OpButton
      action="/api/v1/abuse-reports" body={{ subjectType, subjectId }} label={t("label")} variant="tertiary" className="!text-sm"
      confirm={{
        title: t("title"), body: t("body"), confirmLabel: t("submit"),
        fields: [
          { name: "category", label: t("category"), type: "select", required: true, options: ABUSE_CATEGORIES.map((value) => ({ value, label: t(`categories.${value}`) })) },
          { name: "body", label: t("details"), type: "textarea", required: true, maxLength: 2000 },
        ],
      }}
    />
  );
}
