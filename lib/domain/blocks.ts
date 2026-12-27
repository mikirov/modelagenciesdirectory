import "server-only";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Db } from "@/lib/db";
import {
  abuseReports, agencyProfiles, agencyRepresentatives, blocks, brandClientProfiles, guardianRelationships, modelProfiles, photographerProfiles, users,
} from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import { isUnder18 } from "./age";
import { audit } from "./audit";
import { DomainError } from "./errors";

export const BLOCK_SUBJECTS = ["agency", "model", "photographer", "brand"] as const;
export type BlockSubject = (typeof BLOCK_SUBJECTS)[number];

/** What one person must not be shown, and must not be shown to. */
export interface Hidden { agencyIds: string[]; userIds: string[] }
export const NOTHING_HIDDEN: Hidden = { agencyIds: [], userIds: [] };

/**
 * A block works both ways. Blocking a person hides every profile of theirs, and
 * hides yours from them. Published reviews and replies are never affected.
 */
export async function hiddenFrom(db: Db, actor: Pick<Actor, "userId" | "agencyIds">): Promise<Hidden> {
  const mine = await db.select({ type: blocks.subjectType, id: blocks.subjectId }).from(blocks).where(eq(blocks.userId, actor.userId));
  const againstMe = await db.select({ userId: blocks.userId }).from(blocks).where(or(
    and(inArray(blocks.subjectType, ["model", "photographer", "brand"]), eq(blocks.subjectId, actor.userId)),
    actor.agencyIds.length ? and(eq(blocks.subjectType, "agency"), inArray(blocks.subjectId, actor.agencyIds)) : undefined,
  ));
  const blockers = againstMe.map((row) => row.userId);
  const theirAgencies = blockers.length
    ? await db.select({ id: agencyRepresentatives.agencyId }).from(agencyRepresentatives).where(and(inArray(agencyRepresentatives.userId, blockers), isNull(agencyRepresentatives.revokedAt)))
    : [];
  return {
    agencyIds: [...mine.filter((row) => row.type === "agency").map((row) => row.id), ...theirAgencies.map((row) => row.id)],
    userIds: [...mine.filter((row) => row.type !== "agency").map((row) => row.id), ...blockers],
  };
}

/** A person's profile is stored by their account, so that all their profiles go with it. */
async function subjectOf(db: Db, type: BlockSubject, id: string): Promise<{ subjectId: string; name: string; reportId: string } | null> {
  if (type === "agency") {
    const [row] = await db.select({ id: agencyProfiles.id, name: agencyProfiles.name }).from(agencyProfiles).where(eq(agencyProfiles.id, id)).limit(1);
    return row ? { subjectId: row.id, name: row.name, reportId: row.id } : null;
  }
  if (type === "model") {
    const [row] = await db.select({ id: modelProfiles.id, userId: modelProfiles.userId, name: modelProfiles.professionalName }).from(modelProfiles).where(eq(modelProfiles.id, id)).limit(1);
    return row ? { subjectId: row.userId, name: row.name, reportId: row.id } : null;
  }
  const table = type === "photographer" ? photographerProfiles : brandClientProfiles;
  const name = type === "photographer" ? photographerProfiles.professionalName : brandClientProfiles.companyName;
  const [row] = await db.select({ userId: table.userId, name }).from(table).where(eq(table.userId, id)).limit(1);
  return row ? { subjectId: row.userId, name: row.name, reportId: row.userId } : null;
}

const isUuid = (value: string) => z.uuid().safeParse(value).success;

export async function block(db: Db, actor: Actor, input: { type: BlockSubject; id: string; report: boolean }) {
  if ((input.type === "agency" || input.type === "model") && !isUuid(input.id)) throw new DomainError("not_found");
  const subject = await subjectOf(db, input.type, input.id);
  if (!subject) throw new DomainError("not_found");
  if (subject.subjectId === actor.userId || actor.agencyIds.includes(subject.subjectId)) throw new DomainError("cannot_block_self");
  const [added] = await db.insert(blocks).values({ userId: actor.userId, subjectType: input.type, subjectId: subject.subjectId }).onConflictDoNothing().returning({ id: blocks.id });
  const [row] = added ? [added] : await db.select({ id: blocks.id }).from(blocks).where(and(eq(blocks.userId, actor.userId), eq(blocks.subjectType, input.type), eq(blocks.subjectId, subject.subjectId)));
  if (added && input.report) {
    const [report] = await db.insert(abuseReports).values({ reporterId: actor.userId, subjectType: input.type, subjectId: subject.reportId, category: "other", body: "Reported while blocking this account." }).returning({ id: abuseReports.id });
    await audit(db, { actorId: actor.userId, action: "abuse.report", entityType: "abuse_report", entityId: report!.id, details: { category: "other" } });
  }
  return { id: row!.id };
}

/** Your own blocks and, for a guardian, those of the young members you look after. */
export async function blocksOf(db: Db, userId: string) {
  const wards = await db.select({ userId: guardianRelationships.minorUserId, name: users.name }).from(guardianRelationships)
    .innerJoin(users, eq(users.id, guardianRelationships.minorUserId))
    .where(and(eq(guardianRelationships.guardianUserId, userId), eq(guardianRelationships.status, "verified")));
  const young = await Promise.all(wards.map((ward) => isUnder18(db, ward.userId)));
  const owners = new Map([[userId, null as string | null], ...wards.filter((_, index) => young[index]).map((ward) => [ward.userId, ward.name] as const)]);
  const rows = await db.select().from(blocks).where(inArray(blocks.userId, [...owners.keys()])).orderBy(desc(blocks.createdAt)).limit(500);
  const named = await Promise.all(rows.map(async (row) => {
    const type = row.subjectType as BlockSubject;
    const name = type === "agency"
      ? (await subjectOf(db, type, row.subjectId))?.name
      : await personName(db, type, row.subjectId);
    return { id: row.id, type, name: name ?? "", blockedAt: row.createdAt, forWard: owners.get(row.userId) ?? null };
  }));
  return named;
}

async function personName(db: Db, type: Exclude<BlockSubject, "agency">, userId: string): Promise<string | undefined> {
  const table = type === "model" ? modelProfiles : type === "photographer" ? photographerProfiles : brandClientProfiles;
  const name = type === "model" ? modelProfiles.professionalName : type === "photographer" ? photographerProfiles.professionalName : brandClientProfiles.companyName;
  const [row] = await db.select({ name }).from(table).where(eq(table.userId, userId)).limit(1);
  return row?.name;
}

/** A young member can block without their guardian, and only the guardian can lift it. */
export async function unblock(db: Db, actor: Actor, id: string) {
  const [row] = await db.select().from(blocks).where(eq(blocks.id, id)).limit(1);
  if (!row) throw new DomainError("not_found");
  if (row.userId === actor.userId) {
    if (actor.isMinor) throw new DomainError("guardian_only");
  } else {
    const [link] = await db.select({ id: guardianRelationships.id }).from(guardianRelationships)
      .where(and(eq(guardianRelationships.guardianUserId, actor.userId), eq(guardianRelationships.minorUserId, row.userId), eq(guardianRelationships.status, "verified"))).limit(1);
    if (!link || !(await isUnder18(db, row.userId))) throw new DomainError("not_found");
  }
  await db.delete(blocks).where(eq(blocks.id, id));
}

export const blockOperations = [
  op({
    method: "GET", path: "/blocks", tag: "Safety", summary: "The accounts you have blocked, and those of young members in your care", auth: "user", output: dto.blockListDto,
    handler: async ({ db, actor }) => ({ rows: await blocksOf(db, actor.userId) }),
  }),
  op({
    method: "POST", path: "/blocks", tag: "Safety", summary: "Stop an account and yourself from seeing each other, and optionally report it", auth: "user", output: dto.createdDto, limit: { max: 50, windowSeconds: 86_400 },
    input: z.object({ type: f.choice(BLOCK_SUBJECTS), id: z.string().min(1).max(100), report: z.boolean().default(false) }),
    handler: ({ db, actor, input }) => block(db, actor, input),
  }),
  op({
    method: "DELETE", path: "/blocks/:id", tag: "Safety", summary: "Unblock an account", auth: "user", output: dto.emptyDto,
    handler: async ({ db, actor, params }) => {
      if (!isUuid(params.id!)) throw new DomainError("not_found");
      await unblock(db, actor, params.id!);
    },
  }),
];
