import { describe, expect, test } from "bun:test";
import { ageOn, isIsoDate } from "@/lib/domain/dates";

describe("age", () => {
  test("day before, on and after the 18th birthday", () => {
    expect(ageOn("2008-12-16", "2026-12-15")).toBe(17);
    expect(ageOn("2008-12-15", "2026-12-15")).toBe(18);
    expect(ageOn("2008-12-14", "2026-12-15")).toBe(18);
  });
  test("born on 29 February", () => {
    expect(ageOn("2008-02-29", "2026-02-28")).toBe(17);
    expect(ageOn("2008-02-29", "2026-03-01")).toBe(18);
  });
  test("rejects impossible dates", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("15/12/2026")).toBe(false);
    expect(isIsoDate("2026-12-15")).toBe(true);
  });
});
