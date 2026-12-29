import { getActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { openAuditFile } from "@/lib/domain/sales";
import { privateDownload } from "@/lib/files/download";
import { isMonth } from "@/lib/sales/sofia-time";

export async function GET(_request: Request, { params }: { params: Promise<{ month: string }> }) {
  const { month } = await params;
  const actor = await getActor();
  return privateDownload("application/xml", "attachment", async () => (actor && isMonth(month) ? openAuditFile(getDb(), actor, month) : null));
}
