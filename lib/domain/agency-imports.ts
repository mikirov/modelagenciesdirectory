import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import type { Db } from "@/lib/db";
import { agencyProfiles, auditLogs } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { DomainError } from "./errors";

export const IMPORTED = "agency.import";
const APPROVED = "agency.approve";
const APPROVE_AT_ONCE = 100;

const hasEntry = (action: string) => sql`exists (select 1 from ${auditLogs} where ${auditLogs.entityType} = 'agency' and ${auditLogs.entityId} = ${agencyProfiles.id}::text and ${auditLogs.action} = ${action})`;

export const awaitingApproval = sql`(not ${agencyProfiles.listed} and ${agencyProfiles.archivedAt} is null and ${hasEntry(IMPORTED)} and not ${hasEntry(APPROVED)})`;

export interface AgencySource { name: string; url: string | null; checkedOn: string | null }

const sourceSchema = z.object({
  sourceName: z.string(),
  sourceUrl: z.url({ protocol: /^https$/ }).nullable().catch(null),
  checkedOn: z.string().nullable().catch(null),
});

export async function agencySources(db: Db, ids: string[]): Promise<Map<string, AgencySource>> {
  const sources = new Map<string, AgencySource>();
  if (ids.length === 0) return sources;
  const rows = await db.select({ id: auditLogs.entityId, details: auditLogs.details }).from(auditLogs)
    .where(and(eq(auditLogs.entityType, "agency"), eq(auditLogs.action, IMPORTED), inArray(auditLogs.entityId, ids))).orderBy(desc(auditLogs.id));
  for (const row of rows) {
    const parsed = sourceSchema.safeParse(row.details);
    if (parsed.success && !sources.has(row.id)) sources.set(row.id, { name: parsed.data.sourceName, url: parsed.data.sourceUrl, checkedOn: parsed.data.checkedOn });
  }
  return sources;
}

export async function awaitingApprovalCount(db: Db): Promise<number> {
  return db.$count(agencyProfiles, awaitingApproval);
}

export async function isAwaitingApproval(db: Db, id: string): Promise<boolean> {
  return (await db.$count(agencyProfiles, and(eq(agencyProfiles.id, id), awaitingApproval))) > 0;
}

export async function approveAgencies(db: Db, actor: Actor, ids: string[]) {
  const unique = [...new Set(ids)];
  await db.transaction(async (tx) => {
    await tx.select({ id: agencyProfiles.id }).from(agencyProfiles).where(inArray(agencyProfiles.id, unique)).orderBy(agencyProfiles.id).for("update");
    const approved = await tx.update(agencyProfiles).set({ listed: true, updatedAt: new Date() })
      .where(and(inArray(agencyProfiles.id, unique), awaitingApproval)).returning({ id: agencyProfiles.id });
    if (approved.length !== unique.length) throw new DomainError("wrong_state");
    for (const { id } of approved) {
      await audit(tx, { actorId: actor.userId, asStaff: true, action: APPROVED, entityType: "agency", entityId: id, details: { listed: true } });
    }
  });
}

export const agencyImportOperations = [
  op({
    method: "POST", path: "/admin/agencies/approve", tag: "Administration", summary: "Show imported agencies in the directory", auth: { staff: "claims" }, output: dto.emptyDto,
    input: z.object({ ids: z.array(z.uuid()).min(1).max(APPROVE_AT_ONCE) }),
    handler: ({ db, actor, input }) => approveAgencies(db, actor, input.ids),
  }),
];
