import { getActor, getSettings } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { openImage } from "@/lib/domain/files";

/** Logos and profile images. What is visible depends on the profile they belong to. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response(null, { status: 404 });
  const image = await openImage(getDb(), await getActor(), await getSettings(), id);
  if (!image) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(image.data), {
    headers: {
      "content-type": image.file.contentType,
      "cache-control": image.isPublic ? "public, max-age=3600" : "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
