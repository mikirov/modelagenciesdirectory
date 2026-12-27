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
  // POST /withdrawals: EU law requires withdrawing online to work for anyone, also without access to the account.
  expect(open.sort()).toEqual(["GET /agencies", "GET /agencies/:slug", "GET /directory", "POST /withdrawals"]);
});

test("no two operations share a method and an address", () => {
  const keys = operations.map((operation) => `${operation.method} ${operation.path.replace(/:\w+/g, ":x")}`);
  expect(new Set(keys).size).toBe(keys.length);
});

test("every answer is described, and every reference leads somewhere", () => {
  const doc = openApi(operations);
  for (const [path, methods] of Object.entries(doc.paths)) {
    for (const [method, item] of Object.entries(methods) as Array<[string, { responses: Record<string, unknown> }]>) {
      expect(JSON.stringify(item.responses["200"]), `${method} ${path}`).toContain("#/components/schemas/");
    }
  }
  const references = [...JSON.stringify(doc).matchAll(/#\/components\/schemas\/(\w+)/g)].map((match) => match[1]!);
  expect(references.filter((name) => !(name in doc.components.schemas))).toEqual([]);
  const publicAgency = doc.components.schemas.PublicAgency as { properties: Record<string, unknown>; required: string[] };
  expect(Object.keys(publicAgency.properties).sort()).toEqual(["country", "id", "logoFileId", "name", "slug"]);
  expect([...publicAgency.required].sort()).toEqual(["country", "id", "logoFileId", "name", "slug"]);
  const publicAgencyPage = doc.components.schemas.PublicAgencyPage as { properties: Record<string, unknown>; required: string[] };
  expect(Object.keys(publicAgencyPage.properties).sort()).toEqual(["rows", "total"]);
  expect([...publicAgencyPage.required].sort()).toEqual(["rows", "total"]);
  expect(doc.components.schemas.Agency).toBeUndefined();
  expect(doc.components.schemas.Reputation).toBeUndefined();
});

test("an operation cannot send more than it declares", async () => {
  const { execute } = await import("@/lib/api/dispatch");
  const dto = await import("@/lib/api/dto");
  const run = (answer: unknown, output: Parameters<typeof execute>[0]["output"]) => execute(
    { method: "GET", path: "/test", tag: "", summary: "", auth: "public", output, limit: { max: 1e6, windowSeconds: 1 }, handler: async () => answer },
    // The rate limiter is the only thing here that asks the database.
    { db: { insert: () => ({ values: () => ({ onConflictDoUpdate: () => ({ returning: async () => [{ count: 1, hits: 1 }] }) }) }), execute: async () => [{ count: 1, hits: 1 }] } as never, settings: {} as never, actor: null, raw: {}, params: {}, request: new Request("http://localhost") },
  );
  const id = "6f6a1c52-3f0e-4b4e-9b6a-0a7f3b1c2d3e";
  expect(await run({ id, email: "private@example.test", wrappedKey: "secret" }, dto.createdDto)).toEqual({ id });
  expect(run({ id: "not-an-id" }, dto.createdDto)).rejects.toThrow("wrong shape at: id");
});
