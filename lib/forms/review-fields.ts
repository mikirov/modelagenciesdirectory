import "server-only";
import { getTranslations } from "next-intl/server";
import type { FieldSpec } from "@/components/form/types";
import { DIMENSIONS_BY_TARGET, type ReviewTargetType } from "@/lib/domain/constants";

export async function reviewFields(type: ReviewTargetType, current?: { title: string; body: string; scores: Record<string, number> }): Promise<FieldSpec[]> {
  const [t, labels] = await Promise.all([getTranslations("reviews.write"), getTranslations("labels.dimension")]);
  return [
    { name: "title", label: t("reviewTitle"), required: true, maxLength: 120, defaultValue: current?.title },
    { name: "scores", label: t("scores"), help: t("scoresHelp"), type: "scores", required: true, defaultValue: current?.scores, options: DIMENSIONS_BY_TARGET[type].map((value) => ({ value, label: labels(value as "professionalism") })) },
    { name: "body", label: t("body"), help: t("bodyHelp"), type: "textarea", rows: 9, required: true, maxLength: 4000, defaultValue: current?.body },
    { name: "truthful", label: t("truthful"), type: "checkbox", required: true },
  ];
}
