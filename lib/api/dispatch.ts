import "server-only";
import { alertTeam, errorKind } from "@/lib/alerts";
import { usesOnlyBearer } from "@/lib/auth/native";
import { getAuth } from "@/lib/auth/server";
import { sessionSecondFactorVerified } from "@/lib/auth/session";
import { getDb, type Database } from "@/lib/db";
import { DomainError } from "@/lib/domain/errors";
import { limitRate } from "@/lib/domain/rate-limit";
import { loadSettings, type Settings } from "@/lib/domain/settings";
import { siteUrl } from "@/lib/env";
import { errorText } from "@/lib/i18n/translate";
import { authorizeStaff, type Actor } from "@/lib/permissions/check";
import { loadActor } from "@/lib/permissions/load-actor";
import type { Operation } from "./define";
import type { ProblemDto } from "./dto";
import { parse } from "./parse";

interface Route {
  operation: Operation;
  pattern: string[];
}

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
  return Response.json({ error: { code: error.code, message: errorText(error.code), fields } } satisfies ProblemDto, { status: error.status });
}

/** Before the database and keys are set up. */
export const notOpen = (): Response => failure(new DomainError("not_open"));

/** Cookies are sent by browsers automatically, so writes must come from our own pages. */
function checkOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const allowed = new Set([new URL(siteUrl()).origin, new URL(request.url).origin]);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) allowed.add(`https://${host}`).add(`http://${host}`);
  if (!origin || !allowed.has(origin)) throw new DomainError("bad_origin");
}

const NO_ACTOR = null as unknown as Actor;

/** Access, rate limit, validation, then the handler: the same order for every operation. */
export async function execute(
  operation: Operation,
  ctx: { db: Database; settings: Settings; actor: Actor | null; raw: unknown; params: Record<string, string>; request: Request },
): Promise<unknown> {
  const { db, settings, actor, request, params } = ctx;
  if (operation.auth !== "public") {
    if (!actor) throw new DomainError("not_signed_in");
    if (actor.suspended) throw new DomainError("suspended");
    if (!actor.emailVerified) throw new DomainError("email_unverified");
    if (typeof operation.auth === "object") authorizeStaff(actor, operation.auth.staff);
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const limit = operation.limit ?? (operation.method === "GET" ? { max: 240, windowSeconds: 60 } : { max: 60, windowSeconds: 60 });
  await limitRate(db, `${operation.method} ${operation.path} ${actor?.userId ?? ip}`, limit.max, limit.windowSeconds);
  const input = operation.input ? parse(operation.input, ctx.raw) : {};
  const answer = await operation.handler({ db, settings, actor: actor ?? NO_ACTOR, input: input as never, params, request });
  // Only declared fields are sent. An answer of the wrong shape is a bug, and is withheld rather than leaked.
  const checked = operation.output.safeParse(answer ?? {});
  if (!checked.success) throw new Error(`${operation.method} ${operation.path} answered with the wrong shape at: ${checked.error.issues.map((issue) => issue.path.join(".")).join(", ")}`);
  return checked.data;
}

export async function dispatch(request: Request, segments: string[], routes: Route[]): Promise<Response> {
  let route = "unmatched";
  try {
    const found = match(routes, request.method, segments);
    if (!found) throw new DomainError("not_found");
    const { operation, params } = found;
    route = operation.path;
    const db = getDb();

    if (request.method !== "GET") {
      if (!usesOnlyBearer(request)) checkOrigin(request);
      const type = request.headers.get("content-type") ?? "";
      if (!type.startsWith(operation.multipart ? "multipart/form-data" : "application/json")) throw new DomainError("invalid");
    }

    const settings = await loadSettings(db);
    const session = await getAuth().api.getSession({ headers: request.headers });
    const actor = session
      ? await loadActor(db, session.user.id, settings, { secondFactorVerified: await sessionSecondFactorVerified(db, session.session.id) })
      : null;

    const raw = !operation.input ? {}
      : request.method === "GET" ? Object.fromEntries(new URL(request.url).searchParams)
      : await request.json().catch(() => {
          throw new DomainError("invalid");
        });
    const data = await execute(operation, { db, settings, actor, raw, params, request });
    return Response.json({ data });
  } catch (error) {
    if (error instanceof DomainError) return failure(error);
    // A malformed id in the address is a missing page, not a fault.
    if (isInvalidId(error)) return failure(new DomainError("not_found"));
    // The route pattern, never the address: that can hold a name or an invitation code.
    console.error("[api]", request.method, route, describe(error));
    await alertTeam(`${request.method} /api/v1${route}`, errorKind(error));
    return Response.json({ error: { code: "unexpected", message: errorText("unexpected") } } satisfies ProblemDto, { status: 500 });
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
