import { APIError } from "better-auth/api";
import { and, eq } from "drizzle-orm";
import { LAST_PASSKEY_ERROR, removingLastPasskeyNeedsTotp } from "@/lib/auth/passkey";
import { getAuth } from "@/lib/auth/server";
import { getDb, schema } from "@/lib/db";
import { loadSettings } from "@/lib/domain/settings";
import { loadActor } from "@/lib/permissions/load-actor";

const jsonError = (status: number, code: string, message: string) => Response.json({ code, message }, { status });

function errorCode(error: APIError): string {
  const body = error.body as { code?: unknown } | undefined;
  return typeof body?.code === "string" ? body.code : "UNKNOWN_ERROR";
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = getAuth();
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return jsonError(401, "UNAUTHORIZED", "Sign in to manage passkeys.");

  const db = getDb();
  const actor = await loadActor(db, session.user.id, await loadSettings(db));
  if (!actor) return jsonError(401, "UNAUTHORIZED", "Sign in to manage passkeys.");

  const [owned] = await db.select({ id: schema.passkeys.id }).from(schema.passkeys)
    .where(and(eq(schema.passkeys.id, id), eq(schema.passkeys.userId, actor.userId))).limit(1);
  if (!owned) return jsonError(404, "PASSKEY_NOT_FOUND", "Passkey not found.");

  if (await removingLastPasskeyNeedsTotp(db, actor.userId, id)) {
    return jsonError(400, LAST_PASSKEY_ERROR, "Turn on two-factor sign-in before removing your last passkey.");
  }

  try {
    return Response.json(await auth.api.deletePasskey({ headers: request.headers, body: { id } }));
  } catch (error) {
    if (error instanceof APIError) return jsonError(error.statusCode, errorCode(error), error.message);
    throw error;
  }
}
