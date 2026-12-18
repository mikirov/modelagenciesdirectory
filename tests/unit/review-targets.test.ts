import { expect, test } from "bun:test";
import {
  AGENCY_DIMENSIONS, AGENCY_YES_NO_QUESTIONS, BRAND_DIMENSIONS, DIMENSIONS_BY_TARGET, MODEL_DIMENSIONS, PHOTOGRAPHER_DIMENSIONS,
} from "../../lib/domain/constants";
import { reviewStepsFor } from "../../lib/domain/review-questions";
import { summarise } from "../../lib/domain/reputation";

test("every target has its full category set", () => {
  expect(AGENCY_DIMENSIONS).toHaveLength(9);
  expect(AGENCY_DIMENSIONS).toContain("transportation");
  expect(AGENCY_YES_NO_QUESTIONS).toHaveLength(12);
  expect(MODEL_DIMENSIONS).toHaveLength(10);
  expect(PHOTOGRAPHER_DIMENSIONS).toHaveLength(10);
  expect(BRAND_DIMENSIONS).toHaveLength(10);
  expect(DIMENSIONS_BY_TARGET.agency).toEqual(AGENCY_DIMENSIONS);
  expect(DIMENSIONS_BY_TARGET.brand).toEqual(BRAND_DIMENSIONS);
});

test("questions have one step per star category and yes/no answer", () => {
  expect(reviewStepsFor("agency")).toHaveLength(21);
  expect(reviewStepsFor("model")).toHaveLength(10);
  expect(reviewStepsFor("photographer")).toHaveLength(10);
  const steps = reviewStepsFor("agency");
  const yesNo = steps.filter((step) => step.kind === "yes_no");
  expect(yesNo).toHaveLength(12);
  expect(yesNo.find((step) => step.key === "unexpected_expenses" && step.kind === "yes_no")?.positiveAnswer).toBe(false);
  expect(yesNo.find((step) => step.key === "informed_rate" && step.kind === "yes_no")?.positiveAnswer).toBe(true);
});

test("reputation averages only scored star categories", () => {
  const reputation = summarise("photographer", 2, [{ dimension: "respect", average: 4 }, { dimension: "professionalism", average: 5 }], 1);
  expect(reputation.average).toBe(4.5);
  expect(reputation.categories.find((item) => item.dimension === "image_quality")?.average).toBeNull();
});
