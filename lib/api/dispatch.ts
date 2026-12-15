import "server-only";
import type { z } from "zod";
import { getAuth } from "@/lib/auth/server";
import { getDb } from "@/lib/db";
import { DomainError, type ErrorCode } from "@/lib/domain/errors";
import { limitRate } from "@/lib/domain/rate-limit";
import { loadSettings } from "@/lib/domain/settings";
import { siteUrl } from "@/lib/env";
import { errorText } from "@/lib/i18n/translate";
import errors from "@/messages/en/errors";
import { authorizeStaff, type Actor } from "@/lib/permissions/check";
import { loadActor } from "@/lib/permissions/load-actor";
import type { Operation } from "./define";

interface Route {
  operation: Operation;
  pattern: string[];
}

const isCode = (value: string): value is ErrorCode => value in errors;

export function match(routes: Route[], method: string, segments: string[]): { operation: Operation; params: Record<string, string> } | null {
  for (const { operation, pattern } of routes) {
    if (operation.method !== method || pattern.length !== segments.length) continue;
    const params: Record<string, string> = {};
    const fits = pattern.every((part, index) => {
      const value = segments[index]!;
      if (!part.startsWith(":")) return part === value;
      params[part.slice(1)] = value;
      return true;
    });
    if (fits) return { operation, params };
  }
  return null;
}

/** Fixed segments before parameters, so /reports/new is never read as /reports/:id. */
export const compile = (operations: Operation[]): Route[] =>
  operations
    .map((operation) => ({ operation, pattern: operation.path.split("/").filter(Boolean) }))
    .sort((a, b) => a.pattern.filter((p) => p.startsWith(":")).length - b.pattern.filter((p) => p.startsWith(":")).length);

function failure(error: DomainError): Response {
  const fields = error.fields
    ? Object.fromEntries(Object.entries(error.fields).map(([name, code]) => [name, errorText(code)]))
    : undefined;
  return Response.json({ error: { code: error.code, message: errorText(error.code), fields } }, { status: error.status });
}

function fromZod(error: z.ZodError): DomainError {
  const fields: Record<string, ErrorCode> = {};
  for (const issue of error.issues) {
    const name = String(issue.path[0] ?? "form");
    fields[name] ??= isCode(issue.message) ? issue.message : "required";
  }
  return new DomainError("invalid", fields);
}

/** Cookies are sent by browsers automatically, so writes must come from our own pages. */
function checkOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const allowed = new Set([new URL(siteUrl()).origin, new URL(request.url).origin]);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) allowed.add(`https://${host}`).add(`http://${host}`);
  if (!origin || !allowed.has(origin)) throw new DomainError("bad_origin");
}

const NO_ACTOR = null as unknown as Actor;

export async function dispatch(request: Request, segments: string[], routes: Route[]): Promise<Response> {
  try {
    const found = match(routes, request.method, segments);
    if (!found) throw new DomainError("not_found");
    const { operation, params } = found;
    const db = getDb();

    if (request.method !== "GET") {
      checkOrigin(request);
      const type = request.headers.get("content-type") ?? "";
      if (!type.startsWith(operation.multipart ? "multipart/form-data" : "application/json")) throw new DomainError("invalid");
    }

    const settings = await loadSettings(db);
    const session = await getAuth().api.getSession({ headers: request.headers });
    const actor = session ? await loadActor(db, session.user.id, settings) : null;

    if (operation.auth !== "public") {
      if (!actor) throw new DomainError("not_signed_in");
      if (actor.suspended) throw new DomainError("suspended");
      if (!actor.emailVerified) throw new DomainError("email_unverified");
      if (typeof operation.auth === "object") authorizeStaff(actor, operation.auth.staff);
    }

    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const limit = operation.limit ?? (request.method === "GET" ? { max: 240, windowSeconds: 60 } : { max: 60, windowSeconds: 60 });
    await limitRate(db, `${operation.method} ${operation.path} ${actor?.userId ?? ip}`, limit.max, limit.windowSeconds);

    let input: unknown = {};
    if (operation.input) {
      const raw = request.method === "GET"
        ? Object.fromEntries(new URL(request.url).searchParams)
        : await request.json().catch(() => {
            throw new DomainError("invalid");
          });
      const parsed = await operation.input.safeParseAsync(raw);
      if (!parsed.success) throw fromZod(parsed.error);
      input = parsed.data;
    }

    const data = await operation.handler({ db, settings, actor: actor ?? NO_ACTOR, input: input as never, params, request });
    return Response.json({ data: data ?? {} });
  } catch (error) {
    if (error instanceof DomainError) return failure(error);
    // A malformed id in the address is a missing page, not a fault.
    if (isInvalidId(error)) return failure(new DomainError("not_found"));
    console.error("[api]", request.method, `/${segments.map((s) => (/[0-9a-f-]{20,}/.test(s) ? ":id" : s)).join("/")}`, describe(error));
    return Response.json({ error: { code: "unexpected", message: errorText("unexpected") } }, { status: 500 });
  }
}

const causeOf = (error: unknown) => (error as { cause?: { code?: string; message?: string } })?.cause;
const isInvalidId = (error: unknown) => causeOf(error)?.code === "22P02";

/** Database errors can quote row contents, so only their code is logged. */
function describe(error: unknown): string {
  const cause = causeOf(error);
  if (cause?.code) return `database error ${cause.code}`;
  return error instanceof Error ? (error.stack ?? error.message) : String(error);
}
