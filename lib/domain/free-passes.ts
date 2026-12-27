import "server-only";
import { randomInt } from "node:crypto";
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db, Transaction } from "@/lib/db";
import { applications, freePasses, memberships, userRoles, users } from "@/lib/db/schema";
import { siteUrl } from "@/lib/env";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { ROLE_PRODUCT, type MemberRole, type Product } from "./constants";
import { DomainError } from "./errors";
import { notify } from "./notify";

export const FREE_PASS_MONTHS = ["1", "3", "6", "12", "none"] as const;
export const DEFAULT_FREE_PASS_MONTHS: (typeof FREE_PASS_MONTHS)[number] = "12";
export const FREE_PASS_LINK_DAYS = 90;

export type FreePass = typeof freePasses.$inferSelect;
export type FreePassState = "open" | "expired" | "accepted" | "active" | "ended" | "withdrawn";

// Without I, L, O and U, so a code read aloud or typed from paper cannot be mistaken.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const GROUPS = 3;
const GROUP_LENGTH = 4;
const CODE_LENGTH = GROUPS * GROUP_LENGTH;

const grouped = (characters: string) => `MAD-${characters.match(new RegExp(`.{${GROUP_LENGTH}}`, "g"))!.join("-")}`;
export const newFreePassCode = () => grouped(Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join(""));

/** Accepts what people type or paste: lower case, spaces, a missing prefix, the whole link. */
export function normalizeFreePassCode(input: string): string | null {
  const last = input.trim().split("/").at(-1)!;
  const characters = last.toUpperCase().replace(/^\s*MAD[\s-]*/, "").replace(/[\s-]/g, "").replaceAll("O", "0").replace(/[IL]/g, "1");
  return characters.length === CODE_LENGTH && [...characters].every((character) => ALPHABET.includes(character)) ? grouped(characters) : null;
}

export const freePassUrl = (code: string): string => `${siteUrl()}/invited/${code}`;

/** The same day some months later, or the last day of a shorter month. */
export function addMonths(from: Date, months: number): Date {
  const result = new Date(from);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(from.getUTCDate(), lastDay));
  return result;
}

export function freePassState(pass: Pick<FreePass, "revokedAt" | "activatedAt" | "claimedBy" | "expiresAt">, running = true, now = new Date()): FreePassState {
  if (pass.revokedAt) return "withdrawn";
  if (pass.activatedAt) return running ? "active" : "ended";
  if (pass.claimedBy) return "accepted";
  return pass.expiresAt <= now ? "expired" : "open";
}

const isWaitingFor = (userId: string) => and(eq(freePasses.claimedBy, userId), isNull(freePasses.activatedAt), isNull(freePasses.revokedAt));

/** An accepted invitation that starts as soon as the application is approved. */
export async function waitingFreePass(db: Db, userId: string): Promise<FreePass | null> {
  const [pass] = await db.select().from(freePasses).where(isWaitingFor(userId)).limit(1);
  return pass ?? null;
}

export async function findFreePass(db: Db, input: string): Promise<FreePass | null> {
  const code = normalizeFreePassCode(input);
  if (!code) return null;
  const [pass] = await db.select().from(freePasses).where(eq(freePasses.code, code)).limit(1);
  return pass ?? null;
}

/** Accepting and approving can happen at the same moment. Taking turns makes sure one of them sees the other. */
const takeTurn = (tx: Transaction, userId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`free_pass:${userId}`}))`);

const PAID_FOR = ["active", "past_due"] as const;

/** Starts the membership when an accepted invitation is waiting. Returns whether it did. */
export async function activateFreePass(tx: Transaction, userId: string, product: Product): Promise<boolean> {
  await takeTurn(tx, userId);
  const [pass] = await tx.select().from(freePasses).where(isWaitingFor(userId)).for("update").limit(1);
  if (!pass) return false;
  const [current] = await tx.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.product, product))).for("update").limit(1);
  if (current && PAID_FOR.some((status) => status === current.status)) return false;
  const now = new Date();
  const end = pass.months === null ? null : addMonths(now, pass.months);
  const values = { status: "active" as const, currentPeriodEnd: end, cancelAtPeriodEnd: end !== null, pastDueSince: null, freePassId: pass.id, updatedAt: now };
  const [membership] = await tx.insert(memberships).values({ userId, product, ...values })
    .onConflictDoUpdate({ target: [memberships.userId, memberships.product], set: values }).returning({ id: memberships.id });
  await tx.update(freePasses).set({ activatedAt: now }).where(eq(freePasses.id, pass.id));
  await audit(tx, { actorId: null, action: "membership.active", entityType: "membership", entityId: membership!.id, details: { product, freePassId: pass.id } });
  return true;
}

export async function claimFreePass(db: Database, actor: Actor, input: string): Promise<{ active: boolean }> {
  if (actor.suspended) throw new DomainError("suspended");
  const code = normalizeFreePassCode(input);
  if (!code) throw new DomainError("pass_unknown");
  return db.transaction(async (tx) => {
    await takeTurn(tx, actor.userId);
    const [pass] = await tx.select().from(freePasses).where(eq(freePasses.code, code)).for("update").limit(1);
    if (!pass || pass.revokedAt) throw new DomainError("pass_unknown");
    if (pass.claimedBy === actor.userId) return { active: pass.activatedAt !== null };
    if (pass.claimedBy) throw new DomainError("invite_used");
    if (pass.expiresAt <= new Date()) throw new DomainError("invite_expired");
    if (await waitingFreePass(tx, actor.userId)) throw new DomainError("pass_waiting");
    const [running] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.userId, actor.userId), inArray(memberships.status, [...PAID_FOR]))).limit(1);
    if (running) throw new DomainError("already_active");

    await tx.update(freePasses).set({ claimedBy: actor.userId, claimedAt: new Date() }).where(eq(freePasses.id, pass.id));
    await audit(tx, { actorId: actor.userId, action: "free_pass.accept", entityType: "free_pass", entityId: pass.id });
    const [granted] = await tx.select({ role: userRoles.role }).from(userRoles).where(and(eq(userRoles.userId, actor.userId), isNull(userRoles.revokedAt))).limit(1);
    const product = granted ? ROLE_PRODUCT[granted.role as MemberRole] : undefined;
    return { active: product ? await activateFreePass(tx, actor.userId, product) : false };
  });
}

/** Where someone continues after accepting: the membership, the application under way, or a new one. */
export async function afterFreePass(db: Db, userId: string, active: boolean): Promise<string> {
  if (active) return "/app/membership";
  const [application] = await db.select({ id: applications.id }).from(applications)
    .where(and(eq(applications.userId, userId), inArray(applications.status, ["draft", "awaiting_guardian", "submitted", "under_review", "info_requested"]))).limit(1);
  return application ? "/app/application" : "/app/apply";
}

async function withdrawFreePass(db: Database, staff: Actor, id: string): Promise<void> {
  const endedFor = await db.transaction(async (tx) => {
    const [hint] = await tx.select({ claimedBy: freePasses.claimedBy }).from(freePasses).where(eq(freePasses.id, id)).limit(1);
    if (!hint) throw new DomainError("not_found");
    if (hint.claimedBy) await takeTurn(tx, hint.claimedBy);
    const [pass] = await tx.select().from(freePasses).where(eq(freePasses.id, id)).for("update").limit(1);
    if (!pass || pass.revokedAt || pass.claimedBy !== hint.claimedBy) throw new DomainError("wrong_state");
    const now = new Date();
    await tx.update(freePasses).set({ revokedAt: now }).where(eq(freePasses.id, id));
    const [ended] = await tx.update(memberships).set({ status: "expired", currentPeriodEnd: now, cancelAtPeriodEnd: false, updatedAt: now })
      .where(and(eq(memberships.freePassId, id), eq(memberships.status, "active"))).returning({ userId: memberships.userId });
    await audit(tx, { actorId: staff.userId, asStaff: true, action: "free_pass.withdraw", entityType: "free_pass", entityId: id, details: { endedMembership: Boolean(ended) } });
    return ended?.userId;
  });
  if (endedFor) await notify(db, { userId: endedFor, type: "membership_ended", href: "/app/membership" });
}

/** Free access ends by itself. Nothing is charged, because no card was ever asked for. */
export async function endFreeAccess(db: Database): Promise<number> {
  const ended = await db.transaction(async (tx) => {
    const now = new Date();
    const rows = await tx.update(memberships).set({ status: "expired", cancelAtPeriodEnd: false, updatedAt: now })
      .where(and(isNotNull(memberships.freePassId), eq(memberships.status, "active"), lt(memberships.currentPeriodEnd, now)))
      .returning({ id: memberships.id, userId: memberships.userId, product: memberships.product });
    for (const row of rows) await audit(tx, { actorId: null, action: "membership.expired", entityType: "membership", entityId: row.id, details: { product: row.product, from: "active" } });
    return rows;
  });
  for (const row of ended) await notify(db, { userId: row.userId, type: "membership_ended", href: "/app/membership" });
  return ended.length;
}

export const FREE_PASS_PAGE_SIZE = 50;
export async function freePassList(db: Db, page: number) {
  const member = alias(users, "member");
  const [rows, [total]] = await Promise.all([
    db.select({ pass: freePasses, memberName: member.name, memberEmail: member.email, membershipId: memberships.id, endsAt: memberships.currentPeriodEnd })
      .from(freePasses).leftJoin(member, eq(member.id, freePasses.claimedBy))
      .leftJoin(memberships, and(eq(memberships.freePassId, freePasses.id), eq(memberships.status, "active")))
      .orderBy(desc(freePasses.createdAt)).limit(FREE_PASS_PAGE_SIZE).offset((page - 1) * FREE_PASS_PAGE_SIZE),
    db.select({ n: count() }).from(freePasses),
  ]);
  return {
    rows: rows.map(({ membershipId, ...row }) => ({ ...row, state: freePassState(row.pass, membershipId !== null) })),
    total: total?.n ?? 0,
  };
}

export const freePassOperations = [
  op({
    method: "POST", path: "/free-passes/claim", tag: "Membership", summary: "Accept a free membership with an invitation code", auth: "user", output: dto.redirectDto,
    input: z.object({ code: f.text(300) }), limit: { max: 10, windowSeconds: 600 },
    handler: async ({ db, actor, input }) => {
      const { active } = await claimFreePass(db, actor, input.code);
      return { url: `${siteUrl()}${await afterFreePass(db, actor.userId, active)}` };
    },
  }),
  op({
    method: "POST", path: "/admin/free-passes", tag: "Administration", summary: "Create an invitation to a free membership", auth: { staff: "billing" }, output: dto.createdDto,
    input: z.object({ recipient: f.optionalText(80), months: f.choice(FREE_PASS_MONTHS) }),
    handler: ({ db, actor, input }) => db.transaction(async (tx) => {
      const months = input.months === "none" ? null : Number(input.months);
      const [pass] = await tx.insert(freePasses).values({
        code: newFreePassCode(), recipient: input.recipient, months, createdBy: actor.userId, expiresAt: new Date(Date.now() + FREE_PASS_LINK_DAYS * 86_400_000),
      }).returning({ id: freePasses.id });
      await audit(tx, { actorId: actor.userId, asStaff: true, action: "free_pass.create", entityType: "free_pass", entityId: pass!.id, details: { months } });
      return { id: pass!.id };
    }),
  }),
  op({
    method: "POST", path: "/admin/free-passes/:id/withdraw", tag: "Administration", summary: "Withdraw an invitation, and end the free membership it started", auth: { staff: "billing" }, output: dto.emptyDto, input: z.object({}),
    handler: ({ db, actor, params }) => {
      if (!z.uuid().safeParse(params.id).success) throw new DomainError("not_found");
      return withdrawFreePass(db, actor, params.id!);
    },
  }),
];
