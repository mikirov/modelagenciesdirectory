import "server-only";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Transaction } from "@/lib/db";
import { memberships, storeAccounts, storePurchases, userRoles } from "@/lib/db/schema";
import { appStoreConfigured, appStoreSubscription } from "@/lib/stores/apple";
import { playStoreConfigured, playStoreSubscription } from "@/lib/stores/google";
import { storeProductId, STORES, type Store, type StoreSubscription } from "@/lib/stores/types";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { closeOpenCheckouts, holderFor, tellMember } from "./billing";
import { PRODUCTS, ROLE_PRODUCT, type MemberRole, type Product } from "./constants";
import { DomainError } from "./errors";

export type StoreReader = (store: Store, reference: string) => Promise<StoreSubscription | null>;

const configured: Record<Store, () => boolean> = { app_store: appStoreConfigured, play_store: playStoreConfigured };

export const readStore: StoreReader = async (store, reference) => {
  if (!configured[store]()) throw new DomainError("billing_unavailable");
  try {
    return await (store === "app_store" ? appStoreSubscription(reference) : playStoreSubscription(reference));
  } catch (error) {
    console.error("[stores] could not be read:", error instanceof Error ? error.message : "unknown error");
    throw new DomainError("billing_unavailable");
  }
};

const productOf = (productId: string): Product | undefined => PRODUCTS.find((product) => storeProductId(product) === productId);

async function accountToken(db: Database, userId: string): Promise<string> {
  await db.insert(storeAccounts).values({ userId }).onConflictDoNothing();
  const [row] = await db.select({ token: storeAccounts.token }).from(storeAccounts).where(eq(storeAccounts.userId, userId)).limit(1);
  return row!.token;
}

/**
 * Stores what the store says now. The member is found by the random id the app
 * attached to the purchase, never by anything a caller claims.
 */
async function record(tx: Transaction, store: Store, found: StoreSubscription) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${store} ${found.externalId}`}))`);
  const product = productOf(found.productId);
  const [existing] = await tx.select().from(storePurchases).where(and(eq(storePurchases.store, store), eq(storePurchases.externalId, found.externalId))).limit(1);
  const [account] = found.accountToken && z.uuid().safeParse(found.accountToken).success
    ? await tx.select().from(storeAccounts).where(eq(storeAccounts.token, found.accountToken)).limit(1) : [];
  const userId = existing?.userId ?? account?.userId;
  if (!product || !userId) return null;

  const values = { product, status: found.status, expiresAt: found.expiresAt, updatedAt: new Date() };
  await tx.insert(storePurchases).values({ userId, store, externalId: found.externalId, ...values })
    .onConflictDoUpdate({ target: [storePurchases.store, storePurchases.externalId], set: values });

  const [before] = await tx.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.product, product))).for("update").limit(1);
  const running = found.status === "active" || found.status === "past_due";
  const paidElsewhere = before && before.store !== store && (before.status === "active" || before.status === "past_due");
  // A subscription that is over, or a second one, never takes the place of what is already paid or given.
  if (paidElsewhere && (!running || !before.freePassId)) return { userId, membership: before, changed: false };
  const [live] = running ? [] : await tx.select({ id: storePurchases.id }).from(storePurchases).where(and(
    eq(storePurchases.userId, userId), eq(storePurchases.product, product), eq(storePurchases.store, store),
    inArray(storePurchases.status, ["active", "past_due"]), sql`${storePurchases.externalId} <> ${found.externalId}`,
  )).limit(1);
  if (live && before) return { userId, membership: before, changed: false };
  if (!running && before && before.store !== store) return { userId, membership: before, changed: false };

  const next = {
    status: found.status, store, currentPeriodEnd: found.expiresAt, cancelAtPeriodEnd: !found.willRenew, updatedAt: new Date(),
    pastDueSince: found.status === "past_due" ? (before?.pastDueSince ?? new Date()) : null, freePassId: null,
  };
  const [membership] = await tx.insert(memberships).values({ userId, product, ...next })
    .onConflictDoUpdate({ target: [memberships.userId, memberships.product], set: next }).returning();
  const changed = before?.status !== found.status;
  if (changed) await audit(tx, { actorId: null, action: `membership.${found.status}`, entityType: "membership", entityId: membership!.id, details: { product, store, from: before?.status ?? null } });
  return { userId, membership: membership!, changed };
}

export async function syncStorePurchase(db: Database, store: Store, reference: string, read: StoreReader = readStore) {
  const found = await read(store, reference);
  if (!found) return null;
  const result = await db.transaction((tx) => record(tx, store, found));
  if (result) await tellMember(db, result);
  if (result && found.status === "active") {
    await closeOpenCheckouts(db, result.userId, result.membership.product).catch((error) => console.error("[stores] open payment pages stayed open:", error instanceof Error ? error.message : "unknown error"));
  }
  return result;
}

async function approvedProduct(db: Database, userId: string, product: Product): Promise<void> {
  const roles = await db.select({ role: userRoles.role }).from(userRoles).where(and(eq(userRoles.userId, userId), isNull(userRoles.revokedAt)));
  if (!roles.some(({ role }) => ROLE_PRODUCT[role as MemberRole] === product)) throw new DomainError("not_approved");
}

/** Asked before the store's purchase sheet opens, so that nobody pays for something they cannot use. */
export async function prepareStorePurchase(db: Database, actor: Actor, store: Store, product: Product, forUserId: string | null) {
  if (actor.isMinor && !forUserId) throw new DomainError("guardian_only");
  if (!configured[store]()) throw new DomainError("billing_unavailable");
  const userId = await holderFor(db, actor, forUserId);
  await approvedProduct(db, userId, product);
  const [current] = await db.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.product, product))).limit(1);
  if (current && !current.freePassId && (current.status === "active" || current.status === "past_due")) throw new DomainError("already_active");
  await closeOpenCheckouts(db, userId, product);
  return { productId: storeProductId(product), accountToken: await accountToken(db, userId) };
}

/** Daily safety net for store notices that never arrived. */
export async function reconcileStorePurchases(db: Database, read: StoreReader = readStore): Promise<number> {
  const rows = await db.select({ store: storePurchases.store, externalId: storePurchases.externalId }).from(storePurchases)
    .where(and(inArray(storePurchases.status, ["active", "past_due", "pending"]), lt(storePurchases.expiresAt, new Date(Date.now() - 3_600_000)))).limit(100);
  let checked = 0;
  for (const row of rows) {
    if (!configured[row.store]()) continue;
    await syncStorePurchase(db, row.store, row.externalId, read);
    checked += 1;
  }
  return checked;
}

export const storeBillingOperations = [
  op({
    method: "POST", path: "/billing/store/prepare", tag: "Membership", summary: "Before an in-app purchase: the store product and the id to attach to it", auth: "user", output: dto.storePreparationDto,
    input: z.object({ store: f.choice(STORES), product: f.choice(PRODUCTS), forUserId: z.string().max(100).optional().transform((v) => v ?? null) }), limit: { max: 30, windowSeconds: 600 },
    handler: ({ db, actor, input }) => prepareStorePurchase(db, actor, input.store, input.product, input.forUserId),
  }),
  op({
    method: "POST", path: "/billing/store/purchases", tag: "Membership", summary: "Activate or restore a purchase. Send Apple's transaction id or Google's purchase token", auth: "user", output: dto.storeResultDto,
    input: z.object({ store: f.choice(STORES), reference: z.string().min(6).max(2000) }), limit: { max: 30, windowSeconds: 600 },
    handler: async ({ db, actor, input }) => {
      const result = await syncStorePurchase(db, input.store, input.reference);
      if (!result) throw new DomainError("not_found");
      await holderFor(db, actor, result.userId);
      return { product: result.membership.product, status: result.membership.status, currentPeriodEnd: result.membership.currentPeriodEnd };
    },
  }),
];
