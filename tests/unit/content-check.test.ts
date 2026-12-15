import { describe, expect, test } from "bun:test";
import { contentFlags, hasContactDetails, mentionsAppearance, normalise } from "@/lib/domain/content-check";

describe("review text", () => {
  test("finds contact details", () => {
    for (const text of ["Write to jane.doe@example.test", "Call +359 88 123 4567", "Her number is 555-123-4567"]) expect(hasContactDetails(text)).toBe(true);
    for (const text of ["Worked together from 2024 to 2026", "Paid EUR 1250.50 after 90 days", "Invoice 2026-0042 was paid"]) expect(hasContactDetails(text)).toBe(false);
  });
  test("finds comments about looks and body, not ordinary work words", () => {
    for (const text of ["She gained weight before the show", "Very attractive", "Her body shape did not fit", "He is too old for this"]) expect(mentionsAppearance(text)).toBe(true);
    for (const text of ["A strong body of work", "This carried weight in our decision", "Arrived on time and was well prepared"]) expect(mentionsAppearance(text)).toBe(false);
  });
  test("marks serious accusations and incentives for a moderator", () => {
    expect(contentFlags("They committed fraud and stole my fee")).toContain("accusation");
    expect(contentFlags("I was given a discount for this review")).toContain("incentive");
    expect(contentFlags("Payment arrived after thirty days, as agreed")).toEqual([]);
  });
  test("copied text is recognised despite small edits", () => {
    expect(normalise("Great agency, PAID on time!!")).toBe(normalise("great agency paid on   time"));
  });
});
