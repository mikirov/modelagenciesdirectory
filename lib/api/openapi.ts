import { z } from "zod";
import { siteUrl } from "@/lib/env";
import errors from "@/messages/en/errors";
import type { Operation } from "./define";

type Schema = { properties?: Record<string, unknown>; required?: string[] };

/**
 * Describes the API from the same definitions that serve it, so the description
 * cannot drift. The future mobile app can generate its client from this.
 */
export function openApi(operations: Operation[]) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const operation of operations) {
    const path = operation.path.replace(/:(\w+)/g, "{$1}");
    const params = [...operation.path.matchAll(/:(\w+)/g)].map((match) => ({ name: match[1]!, in: "path", required: true, schema: { type: "string" } }));
    // Some fields turn text into dates or numbers; what matters to a caller is what to send.
    const { $schema: _s, ...input } = operation.input ? (z.toJSONSchema(operation.input, { io: "input", unrepresentable: "any" }) as Schema & { $schema?: string }) : {};
    const hasInput = Object.keys(input.properties ?? {}).length > 0;
    const inQuery = operation.method === "GET";
    const needs = operation.auth === "public" ? null : operation.auth === "user" ? "Needs a signed-in member." : `Needs staff access to “${operation.auth.staff}” and two-factor sign-in.`;
    (paths[path] ??= {})[operation.method.toLowerCase()] = {
      tags: [operation.tag], summary: operation.summary, ...(needs ? { description: needs, security: [{ session: [] }] } : { security: [] }),
      ...(params.length > 0 || (inQuery && hasInput)
        ? { parameters: [...params, ...(inQuery ? Object.entries(input.properties ?? {}).map(([name, schema]) => ({ name, in: "query", required: false, schema })) : [])] } : {}),
      ...(!inQuery && (hasInput || operation.multipart)
        ? { requestBody: { required: true, content: operation.multipart ? { "multipart/form-data": { schema: { type: "object" } } } : { "application/json": { schema: input } } } } : {}),
      responses: { "200": { description: "Done. The result is in “data”." }, default: { $ref: "#/components/responses/Problem" } },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "MAD. API", version: "1", description: "Every action on the website is available here, with the same access checks. Sign in at /api/auth." },
    servers: [{ url: `${siteUrl()}/api/v1` }],
    paths,
    components: {
      securitySchemes: { session: { type: "apiKey", in: "cookie", name: siteUrl().startsWith("https://") ? "__Secure-mad.session_token" : "mad.session_token" } },
      responses: {
        Problem: { description: "Refused or failed.", content: { "application/json": { schema: { type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"], properties: {
          code: { type: "string", enum: Object.keys(errors) }, message: { type: "string" }, fields: { type: "object", additionalProperties: { type: "string" } },
        } } } } } } },
      },
    },
  };
}
