import "server-only";
import { DomainError } from "@/lib/domain/errors";

/** Answers "not found" for anything the person may not open, so the address confirms nothing. */
export async function privateDownload(contentType: string, disposition: "inline" | "attachment", open: () => Promise<{ name: string; data: Buffer } | null>): Promise<Response> {
  const file = await open().catch((error: unknown) => {
    if (error instanceof DomainError && error.code === "not_found") return null;
    throw error;
  });
  if (!file) return new Response("This document does not exist or is not yours.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new Response(new Uint8Array(file.data), {
    headers: {
      "content-type": contentType,
      "content-length": String(file.data.length),
      "content-disposition": `${disposition}; filename="${file.name}"`,
      "cache-control": "private, no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  });
}
