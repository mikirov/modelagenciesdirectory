import "server-only";
import { createHash } from "node:crypto";
import { getDb } from "@/lib/db";
import { limitRate } from "@/lib/domain/rate-limit";
import { sendMail } from "@/lib/mail";

/**
 * Emails the team about a fault: at most one an hour for each kind, and ten a
 * day in all. Only where it happened and what kind it was are sent, because
 * error messages can quote people's data.
 */
export async function alertTeam(where: string, kind: string): Promise<void> {
  const to = process.env.TEAM_EMAIL;
  if (!to) return;
  const id = createHash("sha256").update(`${where} ${kind}`).digest("hex").slice(0, 16);
  try {
    const db = getDb();
    await limitRate(db, `alert ${id}`, 1, 3600);
    await limitRate(db, "alert all", 10, 86_400);
  } catch (error) {
    if ((error as { code?: string }).code === "rate_limited") return;
  }
  try {
    await sendMail({
      to,
      subject: `MAD. error: ${where}`,
      body: `Something failed on MAD.\n\nWhere: ${where}\nKind: ${kind}\nWhen: ${new Date().toISOString()}\n\nThe details are in the Vercel logs.`,
    });
  } catch {
    console.error("[alert] could not be sent");
  }
}

export const errorKind = (error: unknown): string => {
  const cause = (error as { cause?: { code?: string } })?.cause;
  if (cause?.code) return `database error ${cause.code}`;
  return error instanceof Error ? error.name : "unknown error";
};
