import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db, Transaction } from "@/lib/db";
import { policyVersions, users } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { POLICY_SLUGS, type PolicySlug } from "./constants";
import { DomainError } from "./errors";

/** The public page splits on blank lines, so every heading gets a block of its own. */
export const tidyPolicy = (text: string) =>
  text.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/^(## .*)$/gm, "\n\n$1\n\n").replace(/\n{3,}/g, "\n\n").trim();
export const policyBlocks = (text: string) => text.split(/\n{2,}/);
/** Square brackets mark facts that are not decided yet. Internal links `[words](/path)` are not open points. */
export const openPoints = (text: string): string[] =>
  text.replace(/\[[^\]\n]+\]\(\/[\w\-/#]*\)/g, "").match(/\[[^\]]+\]/g) ?? [];

const body = f.text(60_000, 20).transform(tidyPolicy);

async function lockDraft(tx: Transaction, id: string) {
  const [row] = await tx.select().from(policyVersions).where(eq(policyVersions.id, id)).for("update").limit(1);
  if (!row) throw new DomainError("not_found");
  // A published text is what people agreed to. Changing it means a new version.
  if (row.status !== "draft") throw new DomainError("policy_published");
  return row;
}

async function createDraft(db: Database, actor: Actor, slug: PolicySlug, text: string) {
  return db.transaction(async (tx) => {
    const [latest] = await tx.select().from(policyVersions).where(eq(policyVersions.slug, slug)).orderBy(desc(policyVersions.version)).limit(1);
    if (latest?.status === "draft") throw new DomainError("draft_exists");
    // The unique version number also stops two people creating a draft at the same moment.
    const [row] = await tx.insert(policyVersions).values({ slug, version: (latest?.version ?? 0) + 1, body: text, createdBy: actor.userId }).onConflictDoNothing().returning({ id: policyVersions.id, version: policyVersions.version });
    if (!row) throw new DomainError("draft_exists");
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "policy.draft", entityType: "policy", entityId: row.id, details: { slug, version: row.version } });
    return { id: row.id };
  });
}

async function publishPolicy(db: Database, actor: Actor, id: string, input: { legallyReviewed: boolean; reason: string }) {
  await db.transaction(async (tx) => {
    const draft = await lockDraft(tx, id);
    await tx.update(policyVersions).set({ status: "published", legallyReviewed: input.legallyReviewed, publishedAt: new Date() }).where(eq(policyVersions.id, id));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "policy.publish", entityType: "policy", entityId: id, reason: input.reason, details: { slug: draft.slug, version: draft.version, legallyReviewed: input.legallyReviewed } });
  });
}

export const policyHistory = (db: Db, slug: PolicySlug) =>
  db.select({ policy: policyVersions, author: users.name }).from(policyVersions).leftJoin(users, eq(users.id, policyVersions.createdBy)).where(eq(policyVersions.slug, slug)).orderBy(desc(policyVersions.version)).limit(200);

/** One line per policy: the version readers see now, and whether a draft is waiting. */
export async function policyOverview(db: Db) {
  const rows = await db.select({ slug: policyVersions.slug, version: policyVersions.version, status: policyVersions.status, legallyReviewed: policyVersions.legallyReviewed, publishedAt: policyVersions.publishedAt })
    .from(policyVersions).orderBy(desc(policyVersions.version));
  return POLICY_SLUGS.map((slug) => ({
    slug, published: rows.find((row) => row.slug === slug && row.status === "published") ?? null, draft: rows.find((row) => row.slug === slug && row.status === "draft") ?? null,
  }));
}

export const policyOperations = [
  op({
    method: "POST", path: "/admin/policies", tag: "Administration", summary: "Start a new draft of a policy", auth: { staff: "policies" }, output: dto.createdDto, input: z.object({ slug: f.choice(POLICY_SLUGS), body }),
    handler: ({ db, actor, input }) => createDraft(db, actor, input.slug, input.body),
  }),
  op({
    method: "PATCH", path: "/admin/policies/:id", tag: "Administration", summary: "Change a draft. Published versions cannot be changed", auth: { staff: "policies" }, output: dto.emptyDto, input: z.object({ body }),
    handler: ({ db, actor, params, input }) => db.transaction(async (tx) => {
      const draft = await lockDraft(tx, params.id!);
      await tx.update(policyVersions).set({ body: input.body }).where(and(eq(policyVersions.id, draft.id), eq(policyVersions.status, "draft")));
      await audit(tx, { actorId: actor.userId, asStaff: true, action: "policy.edit_draft", entityType: "policy", entityId: draft.id, details: { slug: draft.slug, version: draft.version } });
    }),
  }),
  op({
    method: "POST", path: "/admin/policies/:id/publish", tag: "Administration", summary: "Publish a draft, stating whether a lawyer reviewed it", auth: { staff: "policies" }, output: dto.emptyDto,
    // No default: whoever publishes has to say it either way.
    input: z.object({ legallyReviewed: z.boolean({ error: f.code("required") }), reason: f.reason }),
    handler: ({ db, actor, params, input }) => publishPolicy(db, actor, params.id!, input),
  }),
];
