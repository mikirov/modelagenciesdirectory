import { describe, expect, test } from "bun:test";
import { adultCutoff, ageOn, isIsoDate } from "@/lib/domain/dates";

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
  test("adult cutoff is valid on a leap day and agrees with ageOn", () => {
    expect(adultCutoff("2028-02-29")).toBe("2010-02-28");
    expect(adultCutoff("2026-02-28")).toBe("2008-02-28");
    expect(adultCutoff("2026-12-15")).toBe("2008-12-15");
    expect(isIsoDate(adultCutoff("2028-02-29"))).toBe(true);
    expect(ageOn("2010-02-28", "2028-02-29")).toBe(18);
    expect(ageOn("2010-03-01", "2028-02-29")).toBe(17);
    expect(ageOn("2008-02-29", "2026-02-28")).toBe(17);
    expect(ageOn("2008-02-29", "2026-03-01")).toBe(18);
  });
  test("rejects impossible dates", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("15/12/2026")).toBe(false);
    expect(isIsoDate("2026-12-15")).toBe(true);
  });
});
