import "server-only";
import type { Db } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";

export interface AuditEntry {
  actorId: string | null;
  asStaff?: boolean;
  /** Dotted verb, for example "application.approve". */
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  /** Never put personal data, review text or amounts here. */
  details?: Record<string, unknown>;
}

/** Call inside the same transaction as the change, so neither exists without the other. */
export async function audit(db: Db, entry: AuditEntry): Promise<void> {
  await db.insert(auditLogs).values({
    actorId: entry.actorId,
    asStaff: entry.asStaff ?? false,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    reason: entry.reason ?? null,
    details: entry.details ?? {},
  });
}
