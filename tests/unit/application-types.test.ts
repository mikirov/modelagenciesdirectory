import { expect, test } from "bun:test";
import { APPLICATION_PATHS, APPLICATION_TYPES, MEMBER_ROLES } from "../../lib/domain/constants";

test("every member role has exactly one application type", () => {
  expect(APPLICATION_TYPES.map((type) => type.key)).toEqual(["model", "agency", "photographer", "brand"]);
  expect(APPLICATION_TYPES.flatMap((type) => [...type.roles])).toEqual([...MEMBER_ROLES]);
});

test("application paths cover the chooser and every role", () => {
  expect(APPLICATION_PATHS).toHaveLength(6);
  expect(APPLICATION_PATHS[0]).toBe("/apply");
  expect(APPLICATION_PATHS).toContain("/apply/photographer");
  expect(APPLICATION_PATHS).toContain("/apply/brand_client");
});
