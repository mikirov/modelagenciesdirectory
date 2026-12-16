import "server-only";
import { and, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db, Transaction } from "@/lib/db";
import { auditLogs, consentRecords, dataRequests, guardianConsents, guardianRelationships, users } from "@/lib/db/schema";
import { memberText } from "@/lib/i18n/translate";
import type { Actor } from "@/lib/permissions/check";
import { loadActor } from "@/lib/permissions/load-actor";
import { audit } from "./audit";
import { DATA_REQUEST_KINDS, type QUEUE_STATUSES } from "./constants";
import { buildExport } from "./data-export";
import { today } from "./dates";
import { eraseAccount } from "./erasure";
import { DomainError, invalidField } from "./errors";
import { notify } from "./notify";
import type { Settings } from "./settings";

type DataRequest = typeof dataRequests.$inferSelect;
type Kind = DataRequest["kind"];
export interface DataSubject {
  userId: string;
  name: string;
  /** A guardian acting for a young member. */
  forWard: boolean;
  isMinor: boolean;
  /** False after the guardian withdrew: they may still ask for deletion, but no longer read the data. */
  mayRead: boolean;
}

/**
 * Whose data this person may act for: their own, and that of a member under 18
 * they are the verified guardian of. Control passes to the member at 18.
 * A verified guardian who withdrew consent can still have the data deleted or
 * restricted, unless somebody else has become the guardian.
 */
export async function dataSubjects(db: Db, actor: Actor, settings: Settings): Promise<DataSubject[]> {
  const own: DataSubject = { userId: actor.userId, name: actor.name, forWard: false, isMinor: actor.isMinor, mayRead: true };
  const links = await db.select().from(guardianRelationships).where(and(eq(guardianRelationships.guardianUserId, actor.userId), inArray(guardianRelationships.status, ["verified", "withdrawn"])));
  const wards: DataSubject[] = [];
  for (const minorUserId of new Set(links.map((link) => link.minorUserId))) {
    const mine = links.filter((link) => link.minorUserId === minorUserId);
    const verified = mine.some((link) => link.status === "verified");
    if (!verified) {
      if (!mine.some((link) => link.verifiedAt !== null)) continue;
      const [successor] = await db.select({ id: guardianRelationships.id }).from(guardianRelationships)
        .where(and(eq(guardianRelationships.minorUserId, minorUserId), ne(guardianRelationships.guardianUserId, actor.userId), inArray(guardianRelationships.status, ["consented", "verified"]))).limit(1);
      if (successor) continue;
    }
    const minor = await loadActor(db, minorUserId, settings);
    if (minor?.isMinor) wards.push({ userId: minorUserId, name: minor.name, forWard: true, isMinor: true, mayRead: verified });
  }
  return [own, ...wards];
}

async function subjectFor(db: Db, actor: Actor, settings: Settings, forUserId: string | null): Promise<DataSubject> {
  const subject = (await dataSubjects(db, actor, settings)).find((item) => item.userId === (forUserId ?? actor.userId));
  if (!subject) throw new DomainError("not_found");
  return subject;
}

async function requestData(db: Database, actor: Actor, settings: Settings, input: { kind: (typeof DATA_REQUEST_KINDS)[number]; details: string | null; forUserId: string | null }) {
  const subject = await subjectFor(db, actor, settings, input.forUserId);
  // Under 18, ending or pausing the account is the guardian's decision.
  if (input.kind !== "correction" && subject.isMinor && !subject.forWard) throw new DomainError("guardian_only");
  if (input.kind === "correction" && !subject.mayRead) throw new DomainError("not_found");
  if (input.kind === "correction" && !input.details) throw invalidField("details", "required");
  return db.transaction(async (tx) => {
    // Two presses at once must not create two requests.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`data-request ${subject.userId}`}))`);
    const [open] = await tx.select({ id: dataRequests.id }).from(dataRequests).where(and(eq(dataRequests.userId, subject.userId), eq(dataRequests.kind, input.kind), ne(dataRequests.status, "closed"))).limit(1);
    if (open) throw new DomainError("already_exists");
    const [row] = await tx.insert(dataRequests).values({ userId: subject.userId, kind: input.kind, details: input.details }).returning();
    await audit(tx, { actorId: actor.userId, action: "data_request.open", entityType: "data_request", entityId: row!.id, details: { kind: input.kind, byGuardian: subject.forWard } });
    return { id: row!.id };
  });
}

async function lockRequest(tx: Transaction, id: string): Promise<DataRequest> {
  const [row] = await tx.select().from(dataRequests).where(eq(dataRequests.id, id)).for("update").limit(1);
  if (!row) throw new DomainError("not_found");
  return row;
}

/** Nobody handles a request about themselves or a young member they are responsible for. */
async function concerns(db: Db, staff: Actor, userId: string): Promise<boolean> {
  if (userId === staff.userId) return true;
  const [guardian] = await db.select({ id: guardianRelationships.id }).from(guardianRelationships).where(and(eq(guardianRelationships.minorUserId, userId), eq(guardianRelationships.guardianUserId, staff.userId))).limit(1);
  return Boolean(guardian);
}

async function lockForStaff(tx: Transaction, staff: Actor, id: string): Promise<DataRequest> {
  const row = await lockRequest(tx, id);
  if (await concerns(tx, staff, row.userId)) throw new DomainError("conflict_of_interest");
  if (row.status === "closed") throw new DomainError("wrong_state");
  return row;
}

/** Who sent the request: the member, or their guardian. Kept in the audit log only. */
async function requesterOf(db: Db, request: DataRequest): Promise<string> {
  const [entry] = await db.select({ actorId: auditLogs.actorId }).from(auditLogs).where(and(eq(auditLogs.entityType, "data_request"), eq(auditLogs.entityId, request.id), eq(auditLogs.action, "data_request.open"))).limit(1);
  return entry?.actorId ?? request.userId;
}

const forHref = (request: DataRequest) => `/app/settings/privacy?for=${request.userId}`;

// --- Reading ----------------------------------------------------------------

/** Staff identities stay out of what members see. */
export const requestsOf = (db: Db, userId: string) =>
  db.select({ id: dataRequests.id, kind: dataRequests.kind, details: dataRequests.details, status: dataRequests.status, resolution: dataRequests.resolution, createdAt: dataRequests.createdAt, closedAt: dataRequests.closedAt })
    .from(dataRequests).where(eq(dataRequests.userId, userId)).orderBy(desc(dataRequests.createdAt)).limit(50);

export const policyConsents = (db: Db, userId: string) => db.select().from(consentRecords).where(eq(consentRecords.userId, userId)).orderBy(desc(consentRecords.createdAt)).limit(100);

/** Consent history of a young member. A guardian who withdrew sees only what they recorded themselves. */
export const guardianConsentsOf = (db: Db, minorUserId: string, recordedBy?: string) =>
  db.select({ id: guardianConsents.id, type: guardianConsents.type, granted: guardianConsents.granted, createdAt: guardianConsents.createdAt }).from(guardianConsents)
    .innerJoin(guardianRelationships, eq(guardianRelationships.id, guardianConsents.guardianRelationshipId))
    .where(and(eq(guardianRelationships.minorUserId, minorUserId), recordedBy ? eq(guardianConsents.recordedBy, recordedBy) : undefined)).orderBy(desc(guardianConsents.createdAt)).limit(100);

export const REQUESTS_PER_PAGE = 20;
export async function requestQueue(db: Db, staff: Actor, filter: { status?: (typeof QUEUE_STATUSES)[number]; kind?: Kind; page: number }) {
  // Immediate downloads are finished by the time they are recorded, so they only show when asked for.
  const where = and(filter.status ? eq(dataRequests.status, filter.status) : undefined, filter.kind ? eq(dataRequests.kind, filter.kind) : ne(dataRequests.kind, "export"));
  const [rows, [total]] = await Promise.all([
    db.select({ request: dataRequests, name: users.name, email: users.email }).from(dataRequests).innerJoin(users, eq(users.id, dataRequests.userId)).where(where)
      .orderBy(sql`${dataRequests.status} = 'closed'`, dataRequests.createdAt).limit(REQUESTS_PER_PAGE).offset((filter.page - 1) * REQUESTS_PER_PAGE),
    db.select({ n: count() }).from(dataRequests).where(where),
  ]);
  return { rows: await Promise.all(rows.map(async (row) => ({ ...row, byGuardian: (await requesterOf(db, row.request)) !== row.request.userId, isOwn: await concerns(db, staff, row.request.userId) }))), total: total?.n ?? 0 };
}

// --- Operations -------------------------------------------------------------

const forUserId = z.string().max(100).optional().transform((v) => v || null);

export const privacyOperations = [
  op({
    method: "POST", path: "/account/export", tag: "Privacy", summary: "Create a copy of your data, or that of the young member you are the guardian of", auth: "user", output: dto.exportDto, limit: { max: 10, windowSeconds: 3600 },
    input: z.object({ forUserId }),
    handler: async ({ db, actor, settings, input }) => {
      const subject = await subjectFor(db, actor, settings, input.forUserId);
      if (!subject.mayRead) throw new DomainError("not_found");
      const content = await buildExport(db, subject.userId, { forGuardian: subject.forWard });
      await db.transaction(async (tx) => {
        const [row] = await tx.insert(dataRequests).values({ userId: subject.userId, kind: "export", status: "closed", closedAt: new Date() }).returning();
        await audit(tx, { actorId: actor.userId, action: "data_request.export", entityType: "data_request", entityId: row!.id, details: { byGuardian: subject.forWard } });
      });
      return { fileName: `mad-data-${today()}.json`, content };
    },
  }),
  op({
    method: "POST", path: "/data-requests", tag: "Privacy", summary: "Ask for correction, deletion or restriction", auth: "user", output: dto.createdDto, limit: { max: 10, windowSeconds: 86_400 },
    input: z.object({ kind: f.choice(DATA_REQUEST_KINDS), details: f.optionalText(2000), forUserId }),
    handler: ({ db, actor, settings, input }) => requestData(db, actor, settings, input),
  }),
  op({
    method: "POST", path: "/data-requests/:id/withdraw", tag: "Privacy", summary: "Take back a request that is still open", auth: "user", output: dto.emptyDto, input: z.object({}),
    handler: ({ db, actor, settings, params }) => db.transaction(async (tx) => {
      const row = await lockRequest(tx, params.id!);
      const subject = await subjectFor(tx, actor, settings, row.userId);
      if (row.kind !== "correction" && subject.isMinor && !subject.forWard) throw new DomainError("guardian_only");
      if (row.status === "closed") throw new DomainError("wrong_state");
      await tx.update(dataRequests).set({ status: "closed", resolution: memberText("privacy.takenBack"), closedAt: new Date() }).where(eq(dataRequests.id, row.id));
      await audit(tx, { actorId: actor.userId, action: "data_request.withdraw", entityType: "data_request", entityId: row.id });
    }),
  }),
  op({
    method: "POST", path: "/admin/data-requests/:id/start", tag: "Administration", summary: "Take a data request", auth: { staff: "privacy" }, output: dto.emptyDto, input: z.object({}),
    handler: ({ db, actor, params }) => db.transaction(async (tx) => {
      const row = await lockForStaff(tx, actor, params.id!);
      if (row.status !== "open") throw new DomainError("wrong_state");
      await tx.update(dataRequests).set({ status: "in_progress", handledBy: actor.userId }).where(eq(dataRequests.id, row.id));
      await audit(tx, { actorId: actor.userId, asStaff: true, action: "data_request.start", entityType: "data_request", entityId: row.id });
    }),
  }),
  op({
    method: "POST", path: "/admin/data-requests/:id/close", tag: "Administration", summary: "Close a data request with a written answer. Never deletes anything", auth: { staff: "privacy" }, output: dto.emptyDto, input: z.object({ resolution: f.reason }),
    handler: async ({ db, actor, params, input }) => {
      const row = await db.transaction(async (tx) => {
        const current = await lockForStaff(tx, actor, params.id!);
        await tx.update(dataRequests).set({ status: "closed", resolution: input.resolution, handledBy: actor.userId, closedAt: new Date() }).where(eq(dataRequests.id, current.id));
        await audit(tx, { actorId: actor.userId, asStaff: true, action: "data_request.close", entityType: "data_request", entityId: current.id, details: { kind: current.kind } });
        return current;
      });
      await notify(db, { userId: row.userId, type: "data_request_closed", href: "/app/settings/privacy", guardianHref: forHref(row) });
      // After withdrawing, the guardian is no longer the account's contact, but still has to hear the answer.
      const requester = await requesterOf(db, row);
      if (requester !== row.userId) await tellRequester(db, row, requester);
    },
  }),
  op({
    method: "POST", path: "/admin/data-requests/:id/erase", tag: "Administration", summary: "Carry out a deletion request. Cannot be undone", auth: { staff: "privacy" }, output: dto.erasureDto, input: z.object({ resolution: f.reason, confirm: f.agree }),
    handler: async ({ db, actor, params, input }) => {
      const requester = await requesterOf(db, await db.transaction((tx) => lockForStaff(tx, actor, params.id!)));
      return eraseAccount(db, actor, { requesterId: requester, resolution: input.resolution, lock: (tx) => lockForStaff(tx, actor, params.id!) });
    },
  }),
];

async function tellRequester(db: Db, request: DataRequest, requesterId: string) {
  const [current] = await db.select({ id: guardianRelationships.id }).from(guardianRelationships)
    .where(and(eq(guardianRelationships.minorUserId, request.userId), eq(guardianRelationships.guardianUserId, requesterId), inArray(guardianRelationships.status, ["consented", "verified"]))).limit(1);
  if (!current) await notify(db, { userId: requesterId, type: "data_request_closed", href: forHref(request) });
}
