import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { AGENCY_DIMENSIONS } from "@/lib/domain/constants";
import { summarise } from "@/lib/domain/reputation";

describe("reputation averages", () => {
  const rows = AGENCY_DIMENSIONS.map((dimension, index) => ({ dimension, average: index < 4 ? 4 : index === 4 ? 3 : 2 }));
  test("below the minimum, only the count is shown", () => {
    const result = summarise("agency", 2, rows, 3);
    expect(result.count).toBe(2);
    expect(result.average).toBeNull();
    expect(result.categories.every((category) => category.average === null)).toBe(true);
  });
  test("from the minimum, the overall average is the mean of all categories", () => {
    const result = summarise("agency", 3, rows, 3);
    expect(result.average).toBe(3);
    expect(result.categories).toHaveLength(9);
  });
});

/** Specification 12 and acceptance criterion 15: payment must not be able to reach these. */
describe("reputation, search, moderation and disputes cannot see billing", () => {
  const files = ["reputation", "agencies", "models", "published-reviews", "reviews", "cases"];
  for (const name of files) {
    test(`lib/domain/${name}.ts`, () => {
      const source = readFileSync(`lib/domain/${name}.ts`, "utf8");
      expect(source).not.toMatch(/memberships|subscriptionRecords|stripe|\.\/billing/i);
    });
  }
});
