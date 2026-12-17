import { describe, expect, test } from "bun:test";
import { toBody } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";

const fields: FieldSpec[] = [
  { name: "city", label: "City" },
  { name: "website", label: "Website", type: "url" },
  { name: "about", label: "About", type: "textarea" },
  { name: "name", label: "Name", required: true },
  { name: "visibility", label: "Visibility", type: "select" },
  { name: "agency", label: "Agency", type: "select", clearable: true },
  { name: "endedOn", label: "End date", type: "date", clearable: true },
  { name: "showCity", label: "Show city", type: "checkbox" },
];

describe("toBody", () => {
  test("sends cleared optional text fields when sendEmpty is on", () => {
    expect(toBody(fields, { city: "", website: "", about: "", name: "", visibility: "", agency: "", endedOn: "", showCity: false }, true)).toEqual({
      city: "", website: "", about: "", agency: "", endedOn: "", showCity: false,
    });
  });
  test("keeps empty answers out by default", () => {
    expect(toBody(fields, { city: "", website: "", about: "", name: "", visibility: "", showCity: false })).toEqual({ showCity: false });
  });
  test("sends trimmed present values and checkbox booleans", () => {
    expect(toBody(fields, { city: " Paris ", website: "https://example.test", about: " Bio ", name: " Name ", visibility: "members", agency: "agency-1", endedOn: "2026-01-02", showCity: true }, true)).toEqual({
      city: "Paris", website: "https://example.test", about: "Bio", name: "Name", visibility: "members", agency: "agency-1", endedOn: "2026-01-02", showCity: true,
    });
  });
});
