import "server-only";
import { and, asc, count, desc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Db, Transaction } from "@/lib/db";
import { supportCases, supportMessages, users } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { SUPPORT_TOPICS, type QUEUE_STATUSES, type SupportTopic } from "./constants";
import { DomainError } from "./errors";
import { notify } from "./notify";

type Case = typeof supportCases.$inferSelect;
type QueueStatus = (typeof QUEUE_STATUSES)[number];
export const isSupportTopic = (value: string): value is SupportTopic => (SUPPORT_TOPICS as readonly string[]).includes(value);

async function lockCase(tx: Transaction, id: string): Promise<Case> {
  const [row] = await tx.select().from(supportCases).where(eq(supportCases.id, id)).for("update").limit(1);
  if (!row) throw new DomainError("not_found");
  return row;
}

/** Staff can help anyone except themselves. */
async function lockForStaff(tx: Transaction, staff: Actor, id: string): Promise<Case> {
  const row = await lockCase(tx, id);
  if (row.userId === staff.userId) throw new DomainError("conflict_of_interest");
  if (row.status === "closed") throw new DomainError("wrong_state");
  return row;
}

const say = (tx: Transaction, row: Case, authorId: string, fromStaff: boolean, body: string) =>
  tx.insert(supportMessages).values({ caseId: row.id, authorId, fromStaff, body });

// --- Reading ----------------------------------------------------------------

export const mySupportCases = (db: Db, userId: string) =>
  db.select().from(supportCases).where(eq(supportCases.userId, userId)).orderBy(desc(supportCases.updatedAt)).limit(50);

/** Names of staff members are never part of this. */
export const supportThread = (db: Db, caseId: string) =>
  db.select({ id: supportMessages.id, fromStaff: supportMessages.fromStaff, body: supportMessages.body, createdAt: supportMessages.createdAt })
    .from(supportMessages).where(eq(supportMessages.caseId, caseId)).orderBy(asc(supportMessages.createdAt), asc(supportMessages.id));

export async function mySupportCase(db: Db, userId: string, id: string) {
  const [row] = await db.select().from(supportCases).where(and(eq(supportCases.id, id), eq(supportCases.userId, userId))).limit(1);
  return row ? { ...row, messages: await supportThread(db, row.id) } : null;
}

export async function supportCaseForStaff(db: Db, id: string) {
  const [row] = await db.select({ case: supportCases, name: users.name, email: users.email }).from(supportCases).innerJoin(users, eq(users.id, supportCases.userId)).where(eq(supportCases.id, id)).limit(1);
  return row ? { ...row, messages: await supportThread(db, id) } : null;
}

export const SUPPORT_PAGE_SIZE = 25;
export async function supportQueue(db: Db, filter: { status?: QueueStatus; topic?: SupportTopic; q?: string; page: number }) {
  const where = and(
    filter.status ? eq(supportCases.status, filter.status) : undefined,
    filter.topic ? eq(supportCases.topic, filter.topic) : undefined,
    filter.q ? or(ilike(users.name, `%${filter.q}%`), ilike(users.email, `%${filter.q}%`), ilike(supportCases.subject, `%${filter.q}%`)) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select({ case: supportCases, name: users.name, email: users.email }).from(supportCases).innerJoin(users, eq(users.id, supportCases.userId)).where(where)
      // Waiting for us first, then the longest wait first.
      .orderBy(sql`${supportCases.status} = 'open' desc`, asc(supportCases.updatedAt)).limit(SUPPORT_PAGE_SIZE).offset((filter.page - 1) * SUPPORT_PAGE_SIZE),
    db.select({ n: count() }).from(supportCases).innerJoin(users, eq(users.id, supportCases.userId)).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

const body = f.text(4000, 2);

export const supportOperations = [
  op({
    method: "POST", path: "/support", tag: "Support", summary: "Ask for help", auth: "user", output: dto.createdDto, limit: { max: 10, windowSeconds: 86_400 },
    input: z.object({ topic: f.choice(SUPPORT_TOPICS), subject: f.text(120, 3), message: f.text(4000, 10) }),
    handler: ({ db, actor, input }) => db.transaction(async (tx) => {
      const [row] = await tx.insert(supportCases).values({ userId: actor.userId, topic: input.topic, subject: input.subject }).returning();
      await say(tx, row!, actor.userId, false, input.message);
      await audit(tx, { actorId: actor.userId, action: "support.open", entityType: "support_case", entityId: row!.id, details: { topic: input.topic } });
      return { id: row!.id };
    }),
  }),
  op({
    method: "POST", path: "/support/:id/messages", tag: "Support", summary: "Answer in your own support case. Reopens it if it was closed", auth: "user", output: dto.emptyDto, limit: { max: 30, windowSeconds: 3600 },
    input: z.object({ body }),
    handler: ({ db, actor, params, input }) => db.transaction(async (tx) => {
      const row = await lockCase(tx, params.id!);
      if (row.userId !== actor.userId) throw new DomainError("not_found");
      await say(tx, row, actor.userId, false, input.body);
      await tx.update(supportCases).set({ status: "open", updatedAt: new Date() }).where(eq(supportCases.id, row.id));
      await audit(tx, { actorId: actor.userId, action: row.status === "closed" ? "support.reopen" : "support.message", entityType: "support_case", entityId: row.id });
    }),
  }),
  op({
    method: "POST", path: "/admin/support/:id/reply", tag: "Administration", summary: "Reply to a support case", auth: { staff: "support" }, output: dto.emptyDto, input: z.object({ body }),
    handler: async ({ db, actor, params, input }) => {
      const row = await db.transaction(async (tx) => {
        const current = await lockForStaff(tx, actor, params.id!);
        await say(tx, current, actor.userId, true, input.body);
        await tx.update(supportCases).set({ status: "in_progress", assignedTo: actor.userId, updatedAt: new Date() }).where(eq(supportCases.id, current.id));
        await audit(tx, { actorId: actor.userId, asStaff: true, action: "support.reply", entityType: "support_case", entityId: current.id });
        return current;
      });
      await notify(db, { userId: row.userId, type: "support_reply", href: `/app/support/${row.id}` });
    },
  }),
  op({
    method: "POST", path: "/admin/support/:id/close", tag: "Administration", summary: "Close a support case with a last message to the member", auth: { staff: "support" }, output: dto.emptyDto, input: z.object({ message: f.reason }),
    handler: async ({ db, actor, params, input }) => {
      const row = await db.transaction(async (tx) => {
        const current = await lockForStaff(tx, actor, params.id!);
        // The reason is the message itself. It stays in the case, because audit entries cannot be removed later.
        await say(tx, current, actor.userId, true, input.message);
        await tx.update(supportCases).set({ status: "closed", assignedTo: actor.userId, updatedAt: new Date() }).where(and(eq(supportCases.id, current.id), ne(supportCases.status, "closed")));
        await audit(tx, { actorId: actor.userId, asStaff: true, action: "support.close", entityType: "support_case", entityId: current.id });
        return current;
      });
      await notify(db, { userId: row.userId, type: "support_reply", href: `/app/support/${row.id}` });
    },
  }),
];
