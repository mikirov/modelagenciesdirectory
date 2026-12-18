import { AGENCY_YES_NO_QUESTIONS, DIMENSIONS_BY_TARGET, type AgencyYesNoQuestion, type ReviewTargetType } from "./constants";

export type ReviewQuestion =
  | { kind: "stars"; key: string; promptKey: string }
  | { kind: "yes_no"; key: AgencyYesNoQuestion; promptKey: string; positiveAnswer: boolean };

const NO_IS_POSITIVE: readonly AgencyYesNoQuestion[] = ["unexpected_expenses", "accommodation_charges", "website_charge"];

export const REVIEW_QUESTIONS: Record<ReviewTargetType, readonly ReviewQuestion[]> = {
  agency: [
    ...DIMENSIONS_BY_TARGET.agency.map((key) => ({ kind: "stars" as const, key, promptKey: `questions.agency.${key}` })),
    ...AGENCY_YES_NO_QUESTIONS.map((key) => ({
      kind: "yes_no" as const, key, promptKey: `yesNo.${key}`, positiveAnswer: !NO_IS_POSITIVE.includes(key),
    })),
  ],
  model: DIMENSIONS_BY_TARGET.model.map((key) => ({ kind: "stars" as const, key, promptKey: `questions.model.${key}` })),
  photographer: DIMENSIONS_BY_TARGET.photographer.map((key) => ({ kind: "stars" as const, key, promptKey: `questions.photographer.${key}` })),
  brand: DIMENSIONS_BY_TARGET.brand.map((key) => ({ kind: "stars" as const, key, promptKey: `questions.brand.${key}` })),
};

export const reviewStepsFor = (type: ReviewTargetType): readonly ReviewQuestion[] => REVIEW_QUESTIONS[type];
