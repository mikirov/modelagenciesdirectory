import { getActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { DomainError } from "@/lib/domain/errors";
import { openFile } from "@/lib/domain/files";
import { checkFileLink } from "@/lib/files/crypto";

const gone = () => new Response("This link has expired or is not yours. Go back and open the file again.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });

/** Private files. Needs a signed-in person, their own unexpired link, and current permission. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getActor();
  const query = new URL(request.url).searchParams;
  if (!actor || !checkFileLink(id, actor.userId, query.get("e"), query.get("s"))) return gone();
  try {
    const { file, data } = await openFile(getDb(), actor, id);
    return new Response(new Uint8Array(data), {
      headers: {
        "content-type": file.contentType,
        "content-length": String(data.length),
        "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
        "cache-control": "private, no-store",
        "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof DomainError) return gone();
    throw error;
  }
}
