import { getActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { openSaleDocument } from "@/lib/domain/sales";
import { privateDownload } from "@/lib/files/download";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getActor();
  return privateDownload("application/pdf", "inline", async () => (actor && /^[0-9a-f-]{36}$/.test(id) ? openSaleDocument(getDb(), actor, id) : null));
}
