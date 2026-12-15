import { expect, test } from "bun:test";
import { openApi } from "@/lib/api/openapi";
import { operations } from "@/lib/api/registry";

test("every operation is described, with its access and its path parameters", () => {
  const doc = openApi(operations);
  expect(Object.values(doc.paths).flatMap((path) => Object.keys(path))).toHaveLength(operations.length);
  for (const [path, methods] of Object.entries(doc.paths)) {
    for (const item of Object.values(methods) as Array<{ summary: string; security: unknown[]; parameters?: Array<{ name: string; in: string }> }>) {
      expect(item.summary.length).toBeGreaterThan(3);
      const named = [...path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
      expect((item.parameters ?? []).filter((parameter) => parameter.in === "path").map((parameter) => parameter.name)).toEqual(named as string[]);
    }
  }
  const open = operations.filter((operation) => operation.auth === "public").map((operation) => `${operation.method} ${operation.path}`);
  // Adding a public operation is a decision, so it has to be written down here too.
  expect(open.sort()).toEqual(["GET /agencies", "GET /agencies/:slug"]);
});

test("no two operations share a method and an address", () => {
  const keys = operations.map((operation) => `${operation.method} ${operation.path.replace(/:\w+/g, ":x")}`);
  expect(new Set(keys).size).toBe(keys.length);
});
