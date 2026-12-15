import "server-only";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { applicationEvents, applications } from "@/lib/db/schema";
import { audit } from "./audit";
import type { ApplicationStatus } from "./constants";
import { DomainError } from "./errors";

/** Every status change goes through here, so each one has an event and an audit entry. */
export async function moveApplication(
  db: Db, application: { id: string; status: ApplicationStatus }, to: ApplicationStatus,
  by: { actorId: string | null; asStaff?: boolean; message?: string | null; internalNote?: string | null },
  values: Partial<typeof applications.$inferInsert> = {},
) {
  const [row] = await db.update(applications).set({ ...values, status: to, updatedAt: new Date() })
    .where(and(eq(applications.id, application.id), eq(applications.status, application.status))).returning();
  if (!row) throw new DomainError("conflict");
  await db.insert(applicationEvents).values({
    applicationId: application.id, actorId: by.actorId, fromStatus: application.status, toStatus: to, message: by.message ?? null, internalNote: by.internalNote ?? null,
  });
  await audit(db, { actorId: by.actorId, asStaff: by.asStaff, action: `application.${to}`, entityType: "application", entityId: application.id, reason: by.message });
  return row;
}

