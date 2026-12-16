import { expect, test } from "bun:test";
import { singleFile } from "@/lib/api/fields";

test("singleFile takes zero or one uuid", () => {
  expect(singleFile.parse(undefined)).toEqual([]);
  expect(singleFile.parse(["0b8f6c1e-6a53-4f0f-9d5e-0d8a1f2b3c4d"])).toHaveLength(1);
  expect(() => singleFile.parse(["a", "b"])).toThrow();
});

test("singleFile refuses a malformed id", () => {
  expect(() => singleFile.parse(["not-a-uuid"])).toThrow();
});
