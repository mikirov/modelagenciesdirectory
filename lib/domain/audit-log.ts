import "server-only";
import { and, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { auditLogs, users } from "@/lib/db/schema";
import { contains } from "./people";

/** Reading only. Nothing in the application can change an entry, and the database refuses it too. */
export const AUDIT_PER_PAGE = 50;

export interface AuditFilter {
  action?: string;
  /** Name, email or account number of whoever did it. */
  person?: string;
  entityType?: string;
  entityId?: string;
  /** Calendar days in the reader's own time zone, both included. */
  from?: string;
  to?: string;
  timeZone: string;
  page: number;
}

export async function auditPage(db: Db, filter: AuditFilter) {
  const people = filter.person
    ? db.select({ id: users.id }).from(users).where(or(eq(users.id, filter.person), ilike(users.name, contains(filter.person)), ilike(users.email, contains(filter.person))))
    : undefined;
  const where = and(
    filter.action ? eq(auditLogs.action, filter.action) : undefined,
    people ? inArray(auditLogs.actorId, people) : undefined,
    filter.entityType ? eq(auditLogs.entityType, filter.entityType) : undefined,
    filter.entityId ? eq(auditLogs.entityId, filter.entityId) : undefined,
    filter.from ? sql`${auditLogs.createdAt} >= (${filter.from}::date::timestamp at time zone ${filter.timeZone})` : undefined,
    filter.to ? sql`${auditLogs.createdAt} < ((${filter.to}::date + 1)::timestamp at time zone ${filter.timeZone})` : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select({ entry: auditLogs, name: users.name, email: users.email }).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.actorId)).where(where)
      .orderBy(desc(auditLogs.id)).limit(AUDIT_PER_PAGE).offset((filter.page - 1) * AUDIT_PER_PAGE),
    db.select({ n: count() }).from(auditLogs).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

/** What has happened so far, for the filter lists. */
export async function auditChoices(db: Db) {
  const [actions, entities] = await Promise.all([
    db.selectDistinct({ value: auditLogs.action }).from(auditLogs).orderBy(auditLogs.action), db.selectDistinct({ value: auditLogs.entityType }).from(auditLogs).orderBy(auditLogs.entityType),
  ]);
  return { actions: actions.map((row) => row.value), entities: entities.map((row) => row.value) };
}
