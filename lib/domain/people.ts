import "server-only";
import { and, asc, count, desc, eq, exists, ilike, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db, Transaction } from "@/lib/db";
import { agencyProfiles, agencyRepresentatives, applications, auditLogs, brandClientProfiles, memberships, modelProfiles, passkeys, photographerProfiles, sessions, staffRoles, userRoles, users } from "@/lib/db/schema";
import { canStaff, type Actor } from "@/lib/permissions/check";
import { moveApplication } from "./application-state";
import { audit } from "./audit";
import { isErased, MEMBER_ROLES, MODEL_ROLES, STAFF_ROLES, type MemberRole, type StaffRole } from "./constants";
import { DomainError } from "./errors";
import { notify } from "./notify";

export const UNCLAIMED_DOMAIN = "unclaimed.invalid";
export const isUnclaimedEmail = (email: string) => email.toLowerCase().endsWith(`@${UNCLAIMED_DOMAIN}`);
export const isReservedEmail = (email: string) => email.toLowerCase().endsWith(".invalid");

type Person = typeof users.$inferSelect;

async function lockPerson(tx: Transaction, id: string): Promise<Person> {
  const [row] = await tx.select().from(users).where(eq(users.id, id)).for("update").limit(1);
  if (!row) throw new DomainError("not_found");
  return row;
}

/** Nobody changes their own access, in either direction. */
function refuseSelf(actor: Actor, id: string): void {
  if (actor.userId === id) throw new DomainError("own_account");
}

/** A membership reviewer must not be able to lock out the people who supervise them. */
async function refuseStaffTarget(tx: Transaction, actor: Actor, id: string): Promise<void> {
  if (canStaff(actor, "staff")) return;
  const [role] = await tx.select({ role: staffRoles.role }).from(staffRoles).where(eq(staffRoles.userId, id)).limit(1);
  if (role) throw new DomainError("staff_account");
}

/** Locks every super administrator first, so two people cannot remove each other at the same moment. */
const lockSuperAdmins = (tx: Transaction) =>
  tx.select({ userId: staffRoles.userId }).from(staffRoles).where(eq(staffRoles.role, "super_admin")).orderBy(asc(staffRoles.userId)).for("update");

/** Someone who can really work as super administrator has to be left: not suspended, with two-factor sign-in or a passkey. */
async function requireSuperAdminBesides(tx: Transaction, id: string): Promise<void> {
  const [other] = await tx.select({ id: users.id }).from(staffRoles).innerJoin(users, eq(users.id, staffRoles.userId))
    .where(and(
      eq(staffRoles.role, "super_admin"),
      ne(users.id, id),
      isNull(users.suspendedAt),
      or(
        eq(users.twoFactorEnabled, true),
        exists(tx.select({ one: sql`1` }).from(passkeys).where(eq(passkeys.userId, users.id))),
      ),
    )).limit(1);
  if (!other) throw new DomainError("last_super_admin");
}

async function suspend(db: Database, actor: Actor, id: string, reason: string) {
  refuseSelf(actor, id);
  await db.transaction(async (tx) => {
    const admins = await lockSuperAdmins(tx);
    const person = await lockPerson(tx, id);
    await refuseStaffTarget(tx, actor, id);
    if (person.suspendedAt) throw new DomainError("wrong_state");
    if (admins.some((row) => row.userId === id)) await requireSuperAdminBesides(tx, id);
    await tx.update(users).set({ suspendedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, id));
    const ended = await tx.delete(sessions).where(eq(sessions.userId, id)).returning({ id: sessions.id });
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "account.suspend", entityType: "user", entityId: id, reason, details: { sessionsEnded: ended.length } });
  });
}

async function restore(db: Database, actor: Actor, id: string, reason: string) {
  refuseSelf(actor, id);
  await db.transaction(async (tx) => {
    const person = await lockPerson(tx, id);
    await refuseStaffTarget(tx, actor, id);
    // A deleted account is only an empty shell that kept records point to.
    if (!person.suspendedAt || isErased(person.email)) throw new DomainError("wrong_state");
    await tx.update(users).set({ suspendedAt: null, updatedAt: new Date() }).where(eq(users.id, id));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "account.restore", entityType: "user", entityId: id, reason });
  });
}

/**
 * Takes a member role away. The approved application it came from is reopened as
 * "not approved", because otherwise the person could never apply for it again.
 */
async function revokeRole(db: Database, actor: Actor, id: string, role: MemberRole, reason: string) {
  refuseSelf(actor, id);
  await db.transaction(async (tx) => {
    await lockPerson(tx, id);
    const [row] = await tx.update(userRoles).set({ revokedAt: new Date() }).where(and(eq(userRoles.userId, id), eq(userRoles.role, role), isNull(userRoles.revokedAt))).returning();
    if (!row) throw new DomainError("wrong_state");
    const [application] = await tx.select().from(applications).where(and(eq(applications.userId, id), eq(applications.role, role), eq(applications.status, "approved"))).for("update").limit(1);
    if (application) await moveApplication(tx, application, "rejected", { actorId: actor.userId, asStaff: true, message: reason }, { decidedAt: new Date(), decidedBy: actor.userId, decisionReason: reason });
    if (MODEL_ROLES.includes(role)) {
      const [other] = await tx.select({ role: userRoles.role }).from(userRoles).where(and(eq(userRoles.userId, id), inArray(userRoles.role, [...MODEL_ROLES]), isNull(userRoles.revokedAt))).limit(1);
      if (!other) await tx.update(modelProfiles).set({ visibility: "private", updatedAt: new Date() }).where(eq(modelProfiles.userId, id));
    }
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "role.revoke", entityType: "user", entityId: id, reason, details: { role } });
  });
  await notify(db, { userId: id, type: "application_rejected", href: "/app/application" });
}

async function grantStaffRole(db: Database, actor: Actor, id: string, role: StaffRole, reason: string) {
  refuseSelf(actor, id);
  await db.transaction(async (tx) => {
    const person = await lockPerson(tx, id);
    if (!person.emailVerified || person.suspendedAt) throw new DomainError("person_not_ready");
    const [row] = await tx.insert(staffRoles).values({ userId: id, role, grantedBy: actor.userId }).onConflictDoNothing().returning();
    if (!row) throw new DomainError("has_staff_role");
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "staff.grant", entityType: "user", entityId: id, reason, details: { role } });
  });
}

async function revokeStaffRole(db: Database, actor: Actor, id: string, role: StaffRole, reason: string) {
  refuseSelf(actor, id);
  await db.transaction(async (tx) => {
    if (role === "super_admin") {
      await lockSuperAdmins(tx);
      await requireSuperAdminBesides(tx, id);
    }
    const [row] = await tx.delete(staffRoles).where(and(eq(staffRoles.userId, id), eq(staffRoles.role, role))).returning();
    if (!row) throw new DomainError("wrong_state");
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "staff.revoke", entityType: "user", entityId: id, reason, details: { role } });
  });
}

// --- Reading ----------------------------------------------------------------

/** Used in "contains" searches, so that % and _ are ordinary characters. */
export const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

export const PEOPLE_PER_PAGE = 50;
export const PEOPLE_FILTERS = ["suspended", "staff", "unconfirmed"] as const;

/** Roles and statuses only. Prices, periods and payments stay in the billing area. */
async function standing(db: Db, ids: string[]) {
  if (ids.length === 0) return { roles: [], staff: [], open: [], paid: [] };
  const [roles, staff, open, paid] = await Promise.all([
    db.select({ userId: userRoles.userId, role: userRoles.role, grantedAt: userRoles.grantedAt, revokedAt: userRoles.revokedAt }).from(userRoles).where(inArray(userRoles.userId, ids)),
    db.select({ userId: staffRoles.userId, role: staffRoles.role, grantedAt: staffRoles.grantedAt }).from(staffRoles).where(inArray(staffRoles.userId, ids)),
    db.select({ userId: applications.userId, id: applications.id, role: applications.role, status: applications.status, submittedAt: applications.submittedAt }).from(applications).where(and(inArray(applications.userId, ids), ne(applications.status, "draft"))),
    db.select({ userId: memberships.userId, product: memberships.product, status: memberships.status }).from(memberships).where(inArray(memberships.userId, ids)),
  ]);
  return { roles, staff, open, paid };
}

/** One picture per person, preferring the model profile, then the photographer, then the brand. */
async function photosOf(db: Db, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const [models, photographers, brands] = await Promise.all([
    db.select({ userId: modelProfiles.userId, fileId: modelProfiles.profileImageFileId }).from(modelProfiles)
      .where(and(inArray(modelProfiles.userId, ids), isNotNull(modelProfiles.profileImageFileId))),
    db.select({ userId: photographerProfiles.userId, fileId: photographerProfiles.profileImageFileId }).from(photographerProfiles)
      .where(and(inArray(photographerProfiles.userId, ids), isNotNull(photographerProfiles.profileImageFileId))),
    db.select({ userId: brandClientProfiles.userId, fileId: brandClientProfiles.profileImageFileId }).from(brandClientProfiles)
      .where(and(inArray(brandClientProfiles.userId, ids), isNotNull(brandClientProfiles.profileImageFileId))),
  ]);
  const photos = new Map<string, string>();
  for (const row of [...brands, ...photographers, ...models]) if (row.fileId) photos.set(row.userId, row.fileId);
  return photos;
}

export async function searchPeople(db: Db, filter: { q?: string; role?: MemberRole; status?: (typeof PEOPLE_FILTERS)[number]; page: number }) {
  const holds = (role: MemberRole) => exists(db.select({ one: sql`1` }).from(userRoles).where(and(eq(userRoles.userId, users.id), eq(userRoles.role, role), isNull(userRoles.revokedAt))));
  const where = and(
    filter.q ? or(ilike(users.name, contains(filter.q)), ilike(users.email, contains(filter.q))) : undefined,
    filter.role ? holds(filter.role) : undefined,
    filter.status === "suspended" ? isNotNull(users.suspendedAt) : undefined,
    filter.status === "unconfirmed" ? eq(users.emailVerified, false) : undefined,
    filter.status === "staff" ? exists(db.select({ one: sql`1` }).from(staffRoles).where(eq(staffRoles.userId, users.id))) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select({ id: users.id, name: users.name, email: users.email, emailVerified: users.emailVerified, suspendedAt: users.suspendedAt, createdAt: users.createdAt }).from(users).where(where)
      .orderBy(asc(users.name), asc(users.id)).limit(PEOPLE_PER_PAGE).offset((filter.page - 1) * PEOPLE_PER_PAGE),
    db.select({ n: count() }).from(users).where(where),
  ]);
  const [{ roles, staff, open, paid }, photos] = await Promise.all([standing(db, rows.map((row) => row.id)), photosOf(db, rows.map((row) => row.id))]);
  return {
    total: total?.n ?? 0,
    rows: rows.map((row) => ({
      ...row, photoFileId: photos.get(row.id) ?? null,
      roles: roles.filter((item) => item.userId === row.id && !item.revokedAt).map((item) => item.role), staffRoles: staff.filter((item) => item.userId === row.id).map((item) => item.role),
      applications: open.filter((item) => item.userId === row.id), memberships: paid.filter((item) => item.userId === row.id),
    })),
  };
}

export async function personDetail(db: Db, id: string) {
  const [person] = await db.select({
    id: users.id, name: users.name, email: users.email, emailVerified: users.emailVerified, suspendedAt: users.suspendedAt, createdAt: users.createdAt, twoFactorEnabled: users.twoFactorEnabled,
  }).from(users).where(eq(users.id, id)).limit(1);
  if (!person) return null;
  const [{ roles, staff, open, paid }, agencies, history, photos, [passkeyTotal]] = await Promise.all([
    standing(db, [id]),
    db.select({ id: agencyProfiles.id, name: agencyProfiles.name }).from(agencyRepresentatives).innerJoin(agencyProfiles, eq(agencyProfiles.id, agencyRepresentatives.agencyId))
      .where(and(eq(agencyRepresentatives.userId, id), isNull(agencyRepresentatives.revokedAt))),
    db.select({ id: auditLogs.id, action: auditLogs.action, reason: auditLogs.reason, details: auditLogs.details, createdAt: auditLogs.createdAt, actor: users.name }).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(and(eq(auditLogs.entityType, "user"), eq(auditLogs.entityId, id), inArray(auditLogs.action, ["account.suspend", "account.restore", "role.revoke", "staff.grant", "staff.revoke"]))).orderBy(desc(auditLogs.createdAt)).limit(50),
    photosOf(db, [id]),
    db.select({ n: count() }).from(passkeys).where(eq(passkeys.userId, id)),
  ]);
  return { person, photoFileId: photos.get(id) ?? null, roles, staff, applications: open, memberships: paid, agencies, history, passkeyCount: passkeyTotal?.n ?? 0 };
}

const why = z.object({ reason: f.reason });
const memberRole = (params: Record<string, string>): MemberRole => {
  if (!MEMBER_ROLES.includes(params.role as MemberRole)) throw new DomainError("not_found");
  return params.role as MemberRole;
};
const staffRole = (params: Record<string, string>): StaffRole => {
  if (!STAFF_ROLES.includes(params.role as StaffRole)) throw new DomainError("not_found");
  return params.role as StaffRole;
};

export const peopleOperations = [
  op({
    method: "POST", path: "/admin/users/:id/suspend", tag: "Administration", summary: "Suspend an account and end its sessions", auth: { staff: "users" }, output: dto.emptyDto, input: why,
    handler: ({ db, actor, params, input }) => suspend(db, actor, params.id!, input.reason),
  }),
  op({
    method: "POST", path: "/admin/users/:id/restore", tag: "Administration", summary: "Lift a suspension", auth: { staff: "users" }, output: dto.emptyDto, input: why,
    handler: ({ db, actor, params, input }) => restore(db, actor, params.id!, input.reason),
  }),
  op({
    method: "POST", path: "/admin/users/:id/roles/:role/revoke", tag: "Administration", summary: "Take a member role away", auth: { staff: "users" }, output: dto.emptyDto, input: why,
    handler: ({ db, actor, params, input }) => revokeRole(db, actor, params.id!, memberRole(params), input.reason),
  }),
  op({
    method: "POST", path: "/admin/users/:id/staff-roles", tag: "Administration", summary: "Give someone a staff role", auth: { staff: "staff" }, output: dto.emptyDto, input: z.object({ role: f.choice(STAFF_ROLES), reason: f.reason }),
    handler: ({ db, actor, params, input }) => grantStaffRole(db, actor, params.id!, input.role, input.reason),
  }),
  op({
    method: "POST", path: "/admin/users/:id/staff-roles/:role/revoke", tag: "Administration", summary: "Take a staff role away", auth: { staff: "staff" }, output: dto.emptyDto, input: why,
    handler: ({ db, actor, params, input }) => revokeStaffRole(db, actor, params.id!, staffRole(params), input.reason),
  }),
];
