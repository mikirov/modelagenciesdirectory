import { describe, expect, test } from "bun:test";
import { toBody } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";

const fields: FieldSpec[] = [
  { name: "city", label: "City" },
  { name: "website", label: "Website", type: "url" },
  { name: "about", label: "About", type: "textarea" },
  { name: "name", label: "Name", required: true },
  { name: "visibility", label: "Visibility", type: "select" },
  { name: "showCity", label: "Show city", type: "checkbox" },
];

describe("toBody", () => {
  test("sends cleared optional text fields when sendEmpty is on", () => {
    expect(toBody(fields, { city: "", website: "", about: "", name: "", visibility: "", showCity: false }, true)).toEqual({
      city: "", website: "", about: "", showCity: false,
    });
  });
  test("keeps empty answers out by default", () => {
    expect(toBody(fields, { city: "", website: "", about: "", name: "", visibility: "", showCity: false })).toEqual({ showCity: false });
  });
  test("sends trimmed present values and checkbox booleans", () => {
    expect(toBody(fields, { city: " Paris ", website: "https://example.test", about: " Bio ", name: " Name ", visibility: "members", showCity: true }, true)).toEqual({
      city: "Paris", website: "https://example.test", about: "Bio", name: "Name", visibility: "members", showCity: true,
    });
  });
});
