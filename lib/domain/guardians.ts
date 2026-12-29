import "server-only";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db, Transaction } from "@/lib/db";
import {
  agencyReviews, applications, brandReviews, financialReports, guardianApprovals, guardianConsents, guardianRelationships, memberships, modelProfiles, modelReviews,
  photographerReviews, professionalRelationships, userRoles, users, verificationDocuments, verificationRecords,
} from "@/lib/db/schema";
import { siteUrl } from "@/lib/env";
import { hashToken, newToken } from "@/lib/files/crypto";
import { mailText } from "@/lib/i18n/translate";
import { sendMail } from "@/lib/mail";
import type { Actor } from "@/lib/permissions/check";
import { cleanupUnclaimedCreatedAgency, createUnclaimedAgencyFromApplication } from "./application-agencies";
import { moveApplication } from "./application-state";
import { isUnder18 } from "./age";
import { audit } from "./audit";
import { MEMBER_ROLES, CONSENT_TYPES, REQUIRED_CONSENTS, type ConsentType, type MemberRole } from "./constants";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { notify } from "./notify";

const INVITE_DAYS = 7;
type Relationship = typeof guardianRelationships.$inferSelect;

/** Creates the invitation inside the caller's transaction. Call send() once it has been saved. */
export async function inviteGuardian(tx: Db, minor: Pick<Actor, "userId" | "name">, guardian: { name: string; email: string; relationship: string }) {
  const token = newToken();
  // Only one invitation can be open, so a replaced address stops working at once.
  await tx.update(guardianRelationships).set({ status: "withdrawn", withdrawnAt: new Date(), inviteTokenHash: null })
    .where(and(eq(guardianRelationships.minorUserId, minor.userId), eq(guardianRelationships.status, "invited")));
  const [row] = await tx.insert(guardianRelationships).values({
    minorUserId: minor.userId, guardianName: guardian.name, guardianEmail: guardian.email, relationship: guardian.relationship,
    inviteTokenHash: hashToken(token), inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
  }).returning();
  await audit(tx, { actorId: minor.userId, action: "guardian.invite", entityType: "guardian_relationship", entityId: row!.id });
  return {
    id: row!.id,
    send: () => sendMail({
      to: guardian.email, name: guardian.name, subject: mailText("guardianInvite.subject"), body: mailText("guardianInvite.body", { minor: minor.name }),
      action: { label: mailText("guardianInvite.action"), url: `${siteUrl()}/guardian/${token}` },
    }),
  };
}

export async function invitation(db: Db, token: string) {
  const [row] = await db.select({ relationship: guardianRelationships, minorName: users.name }).from(guardianRelationships)
    .innerJoin(users, eq(users.id, guardianRelationships.minorUserId)).where(eq(guardianRelationships.inviteTokenHash, hashToken(token))).limit(1);
  if (!row || row.relationship.status !== "invited") return null;
  return { ...row, expired: (row.relationship.inviteExpiresAt?.getTime() ?? 0) < Date.now() };
}

async function openInvitation(db: Db, actor: Actor, token: string) {
  const found = await invitation(db, token);
  if (!found) throw new DomainError("not_found");
  if (found.expired) throw new DomainError("invite_expired");
  if (found.relationship.guardianEmail !== actor.email.toLowerCase()) throw new DomainError("guardian_email_mismatch");
  if (actor.isMinor || found.relationship.minorUserId === actor.userId) throw new DomainError("guardian_is_minor");
  return found;
}

async function giveConsent(db: Database, actor: Actor, token: string, input: { consents: ConsentType[]; files: string[] }) {
  const { relationship } = await openInvitation(db, actor, token);
  if (!REQUIRED_CONSENTS.every((type) => input.consents.includes(type))) throw invalidField("consents", "consent_required");
  const documents = await ownFiles(db, actor.userId, input.files, "guardian");
  await db.transaction(async (tx) => {
    const [updated] = await tx.update(guardianRelationships)
      .set({ status: "consented", guardianUserId: actor.userId, consentedAt: new Date(), inviteTokenHash: null })
      .where(and(eq(guardianRelationships.id, relationship.id), eq(guardianRelationships.status, "invited"))).returning();
    if (!updated) throw new DomainError("conflict");
    await tx.insert(guardianConsents).values(CONSENT_TYPES.map((type) => ({
      guardianRelationshipId: relationship.id, type, granted: input.consents.includes(type), recordedBy: actor.userId,
    })));
    await tx.insert(verificationDocuments).values(documents.map((file) => ({ fileId: file.id, guardianRelationshipId: relationship.id })));
    await tx.insert(verificationRecords).values({ kind: "guardian", userId: actor.userId, guardianRelationshipId: relationship.id });
    const waiting = await tx.select().from(applications).where(and(eq(applications.userId, relationship.minorUserId), eq(applications.status, "awaiting_guardian")));
    for (const application of waiting) {
      const moved = await moveApplication(tx, application, "submitted", { actorId: actor.userId }, { submittedAt: new Date() });
      if (moved.role === "represented_model" && moved.answers.motherAgencySource === "new") {
        const created = await createUnclaimedAgencyFromApplication(tx, { id: moved.id, userId: moved.userId, answers: moved.answers }, {
          actorId: moved.userId, details: { via: "guardian_consent" },
        });
        await tx.update(applications).set({ answers: created.answers, updatedAt: new Date() }).where(eq(applications.id, moved.id));
      }
    }
    await audit(tx, { actorId: actor.userId, action: "guardian.consent", entityType: "guardian_relationship", entityId: relationship.id, details: { consents: input.consents } });
  });
  await notify(db, { userId: relationship.minorUserId, type: "guardian_consented", href: "/app/application" });
}

// --- After registration -----------------------------------------------------

/** The newest record for each type decides. Earlier ones stay as history. */
export async function currentConsents(db: Db, relationshipId: string): Promise<Record<ConsentType, boolean>> {
  const rows = await db.selectDistinctOn([guardianConsents.type]).from(guardianConsents)
    .where(eq(guardianConsents.guardianRelationshipId, relationshipId)).orderBy(guardianConsents.type, desc(guardianConsents.createdAt));
  return Object.fromEntries(CONSENT_TYPES.map((type) => [type, rows.find((row) => row.type === type)?.granted ?? false])) as Record<ConsentType, boolean>;
}

/**
 * Call when a member submits something sensitive. For members under 18 it
 * checks the guardian's consent and returns true: the item must then wait.
 */
export async function needsGuardian(db: Db, actor: Actor, consent: ConsentType): Promise<boolean> {
  if (!actor.isMinor) return false;
  if (!actor.guardianRelationshipId) throw new DomainError("guardian_required");
  if (!(await currentConsents(db, actor.guardianRelationshipId))[consent]) throw new DomainError("guardian_required");
  return true;
}

/** The approval stores "agency_review" for every kind of review, so the id is looked up in each table. */
async function moveWaitingReviews(tx: Transaction, which: { id: string } | { reviewerId: string }, values: { status: "submitted" | "withdrawn"; submittedAt?: Date }) {
  for (const table of [agencyReviews, modelReviews, photographerReviews, brandReviews]) {
    await tx.update(table).set(values).where(and("id" in which ? eq(table.id, which.id) : eq(table.reviewerId, which.reviewerId), eq(table.status, "awaiting_guardian")));
  }
}

export async function askGuardian(tx: Transaction, actor: Actor, subject: "relationship" | "agency_review" | "financial_report", subjectId: string) {
  await tx.insert(guardianApprovals).values({ guardianRelationshipId: actor.guardianRelationshipId!, subject, subjectId });
}

/** The young members this person is responsible for. Someone who has turned 18 is no longer among them. */
export async function wardsOf(db: Db, guardianUserId: string) {
  const all = await db.select({ relationship: guardianRelationships, name: users.name, profile: modelProfiles }).from(guardianRelationships)
    .innerJoin(users, eq(users.id, guardianRelationships.minorUserId)).leftJoin(modelProfiles, eq(modelProfiles.userId, guardianRelationships.minorUserId))
    .where(and(eq(guardianRelationships.guardianUserId, guardianUserId))).orderBy(desc(guardianRelationships.createdAt));
  const young = await Promise.all(all.map((row) => isUnder18(db, row.relationship.minorUserId)));
  const rows = all.filter((_, index) => young[index]);
  return Promise.all(rows.map(async (row) => ({
    ...row,
    consents: await currentConsents(db, row.relationship.id),
    history: await db.select().from(guardianConsents).where(eq(guardianConsents.guardianRelationshipId, row.relationship.id)).orderBy(desc(guardianConsents.createdAt)).limit(50),
    approvals: await db.select().from(guardianApprovals).where(eq(guardianApprovals.guardianRelationshipId, row.relationship.id)).orderBy(desc(guardianApprovals.createdAt)).limit(50),
    roles: (await db.select({ role: userRoles.role }).from(userRoles).where(and(eq(userRoles.userId, row.relationship.minorUserId), isNull(userRoles.revokedAt)))).map((item) => item.role).filter((role): role is MemberRole => (MEMBER_ROLES as readonly string[]).includes(role)),
    memberships: await db.select().from(memberships).where(eq(memberships.userId, row.relationship.minorUserId)),
    applications: await db.select({ id: applications.id, role: applications.role, status: applications.status }).from(applications).where(eq(applications.userId, row.relationship.minorUserId)),
  })));
}

async function ownRelationship(db: Db, actor: Actor, id: string, statuses: Relationship["status"][]): Promise<Relationship> {
  const [row] = await db.select().from(guardianRelationships).where(and(eq(guardianRelationships.id, id), eq(guardianRelationships.guardianUserId, actor.userId))).limit(1);
  if (!row) throw new DomainError("not_found");
  if (!statuses.includes(row.status)) throw new DomainError("wrong_state");
  return row;
}

async function decideApproval(db: Database, actor: Actor, approvalId: string, approved: boolean, note: string | null) {
  const [approval] = await db.select().from(guardianApprovals).where(eq(guardianApprovals.id, approvalId)).limit(1);
  if (!approval) throw new DomainError("not_found");
  const relationship = await ownRelationship(db, actor, approval.guardianRelationshipId, ["verified"]);
  if (!(await isUnder18(db, relationship.minorUserId))) throw new DomainError("wrong_state");
  await db.transaction(async (tx) => {
    const [done] = await tx.update(guardianApprovals).set({ status: approved ? "approved" : "declined", note, decidedAt: new Date() })
      .where(and(eq(guardianApprovals.id, approvalId), eq(guardianApprovals.status, "pending"))).returning();
    if (!done) throw new DomainError("wrong_state");
    const id = approval.subjectId;
    if (approval.subject === "relationship") {
      await tx.update(professionalRelationships).set(approved ? { status: "pending" } : { status: "rejected", reason: note })
        .where(and(eq(professionalRelationships.id, id), eq(professionalRelationships.status, "awaiting_guardian")));
    } else if (approval.subject === "agency_review") {
      await moveWaitingReviews(tx, { id }, { status: approved ? "submitted" : "withdrawn", submittedAt: new Date() });
    } else {
      await tx.update(financialReports).set(approved ? { status: "submitted", submittedAt: new Date() } : { status: "draft", reason: note })
        .where(and(eq(financialReports.id, id), eq(financialReports.status, "awaiting_guardian")));
    }
    await audit(tx, { actorId: actor.userId, action: approved ? "guardian.approve" : "guardian.decline", entityType: approval.subject, entityId: id, reason: note });
  });
  const href = { relationship: "/app/relationships", agency_review: "/app/reviews", financial_report: "/app/reports" }[approval.subject];
  await notify(db, { userId: relationship.minorUserId, type: "guardian_approval_decided", href });
}

/**
 * Run daily. What still waited for a guardian when the member turned 18 goes on
 * to our reviewers, because the member sent it and now decides alone.
 */
export async function releaseAdults(db: Database): Promise<number> {
  const waiting = await db.select({ approval: guardianApprovals, userId: guardianRelationships.minorUserId }).from(guardianApprovals)
    .innerJoin(guardianRelationships, eq(guardianRelationships.id, guardianApprovals.guardianRelationshipId)).where(eq(guardianApprovals.status, "pending"));
  let released = 0;
  for (const { approval, userId } of waiting) {
    if (await isUnder18(db, userId)) continue;
    await db.transaction(async (tx) => {
      const [gone] = await tx.delete(guardianApprovals).where(and(eq(guardianApprovals.id, approval.id), eq(guardianApprovals.status, "pending"))).returning();
      if (!gone) return;
      const id = approval.subjectId;
      if (approval.subject === "relationship") await tx.update(professionalRelationships).set({ status: "pending" }).where(and(eq(professionalRelationships.id, id), eq(professionalRelationships.status, "awaiting_guardian")));
      else if (approval.subject === "agency_review") await moveWaitingReviews(tx, { id }, { status: "submitted", submittedAt: new Date() });
      else await tx.update(financialReports).set({ status: "submitted", submittedAt: new Date() }).where(and(eq(financialReports.id, id), eq(financialReports.status, "awaiting_guardian")));
      await audit(tx, { actorId: null, action: "guardian.ended", entityType: approval.subject, entityId: id });
      released += 1;
    });
  }
  return released;
}

/** Guardians are part of everything that concerns the young member they speak for. */
export async function isGuardianOf(db: Db, guardianUserId: string, minorUserId: string): Promise<boolean> {
  const [row] = await db.select({ id: guardianRelationships.id }).from(guardianRelationships)
    .where(and(eq(guardianRelationships.guardianUserId, guardianUserId), eq(guardianRelationships.minorUserId, minorUserId), inArray(guardianRelationships.status, ["consented", "verified"]))).limit(1);
  return Boolean(row);
}

export const guardianOperations = [
  op({
    method: "POST", path: "/guardian/invitations/:token/consent", tag: "Guardians", summary: "Give consent as parent or legal guardian", auth: "user", output: dto.emptyDto,
    input: z.object({
      authority: f.agree,
      consents: z.array(f.choice(CONSENT_TYPES), { error: f.code("consent_required") }),
      files: f.requiredFiles,
    }),
    handler: ({ db, actor, params, input }) => giveConsent(db, actor, params.token!, input),
  }),
  op({
    method: "POST", path: "/guardian/invitations/:token/decline", tag: "Guardians", summary: "Decline an invitation", auth: "user", output: dto.emptyDto, input: z.object({}),
    handler: async ({ db, actor, params }) => {
      const { relationship } = await openInvitation(db, actor, params.token!);
      await db.transaction(async (tx) => {
        await tx.update(guardianRelationships).set({ status: "rejected", guardianUserId: actor.userId, inviteTokenHash: null }).where(eq(guardianRelationships.id, relationship.id));
        const waiting = await tx.select().from(applications).where(and(eq(applications.userId, relationship.minorUserId), eq(applications.status, "awaiting_guardian")));
        for (const application of waiting) {
          await moveApplication(tx, application, "withdrawn", { actorId: actor.userId });
          await cleanupUnclaimedCreatedAgency(tx, { id: application.id, userId: application.userId, answers: application.answers }, {
            actorId: actor.userId, reason: "guardian declined invitation",
          });
        }
        await audit(tx, { actorId: actor.userId, action: "guardian.decline_invitation", entityType: "guardian_relationship", entityId: relationship.id });
      });
      await notify(db, { userId: relationship.minorUserId, type: "guardian_declined", href: "/app/application" });
    },
  }),
  op({
    method: "POST", path: "/guardian/invitations/resend", tag: "Guardians", summary: "Send the guardian a new invitation", auth: "user", output: dto.emptyDto, input: z.object({}), limit: { max: 3, windowSeconds: 3600 },
    handler: async ({ db, actor }) => {
      const [current] = await db.select().from(guardianRelationships).where(and(eq(guardianRelationships.minorUserId, actor.userId), eq(guardianRelationships.status, "invited"))).limit(1);
      if (!current) throw new DomainError("wrong_state");
      const next = await db.transaction((tx) => inviteGuardian(tx, actor, { name: current.guardianName, email: current.guardianEmail, relationship: current.relationship }));
      await next.send();
    },
  }),
  op({
    method: "POST", path: "/guardian/relationships/:id/consents", tag: "Guardians", summary: "Change an optional consent", auth: "user", output: dto.emptyDto,
    input: z.object({ type: f.choice(CONSENT_TYPES), granted: z.boolean() }),
    handler: async ({ db, actor, params, input }) => {
      const relationship = await ownRelationship(db, actor, params.id!, ["consented", "verified"]);
      // Withdrawing a required consent means withdrawing from MAD. altogether, which has its own step.
      if (REQUIRED_CONSENTS.includes(input.type)) throw new DomainError("wrong_state");
      if (!(await isUnder18(db, relationship.minorUserId))) throw new DomainError("wrong_state");
      if (input.type === "profile_visibility") {
        const [profile] = await db.select({ archivedAt: modelProfiles.archivedAt }).from(modelProfiles).where(eq(modelProfiles.userId, relationship.minorUserId)).limit(1);
        if (profile?.archivedAt) throw new DomainError("wrong_state");
      }
      await db.transaction(async (tx) => {
        await tx.insert(guardianConsents).values({ guardianRelationshipId: relationship.id, type: input.type, granted: input.granted, recordedBy: actor.userId });
        if (input.type === "profile_visibility" && !input.granted) await tx.update(modelProfiles).set({ visibility: "private" }).where(eq(modelProfiles.userId, relationship.minorUserId));
        await audit(tx, { actorId: actor.userId, action: "guardian.consent_change", entityType: "guardian_relationship", entityId: relationship.id, details: input });
      });
    },
  }),
  op({
    method: "POST", path: "/guardian/relationships/:id/visibility", tag: "Guardians", summary: "Set who can see the young member's profile", auth: "user", output: dto.emptyDto,
    input: z.object({ visibility: z.enum(["private", "members"]) }),
    handler: async ({ db, actor, params, input }) => {
      const relationship = await ownRelationship(db, actor, params.id!, ["verified"]);
      if (!(await isUnder18(db, relationship.minorUserId))) throw new DomainError("wrong_state");
      const [profile] = await db.select({ archivedAt: modelProfiles.archivedAt }).from(modelProfiles).where(eq(modelProfiles.userId, relationship.minorUserId)).limit(1);
      if (profile?.archivedAt) throw new DomainError("wrong_state");
      if (input.visibility === "members" && !(await currentConsents(db, relationship.id)).profile_visibility) throw new DomainError("consent_required");
      await db.transaction(async (tx) => {
        await tx.update(modelProfiles).set({ visibility: input.visibility, updatedAt: new Date() }).where(eq(modelProfiles.userId, relationship.minorUserId));
        await audit(tx, { actorId: actor.userId, action: "guardian.visibility", entityType: "guardian_relationship", entityId: relationship.id, details: input });
      });
    },
  }),
  op({
    method: "POST", path: "/guardian/relationships/:id/withdraw", tag: "Guardians", summary: "Withdraw consent. Pauses the young member's account", auth: "user", output: dto.emptyDto,
    input: z.object({ reason: f.optionalText(1000) }),
    handler: async ({ db, actor, params, input }) => {
      const relationship = await ownRelationship(db, actor, params.id!, ["consented", "verified"]);
      await db.transaction(async (tx) => {
        await tx.update(guardianRelationships).set({ status: "withdrawn", withdrawnAt: new Date() }).where(eq(guardianRelationships.id, relationship.id));
        await tx.insert(guardianConsents).values(CONSENT_TYPES.map((type) => ({ guardianRelationshipId: relationship.id, type, granted: false, recordedBy: actor.userId })));
        await tx.update(guardianApprovals).set({ status: "declined", decidedAt: new Date() }).where(and(eq(guardianApprovals.guardianRelationshipId, relationship.id), eq(guardianApprovals.status, "pending")));
        // Nobody is left to approve what was waiting, so it must not wait for ever.
        const minor = relationship.minorUserId;
        await tx.update(professionalRelationships).set({ status: "rejected" }).where(and(eq(professionalRelationships.userId, minor), eq(professionalRelationships.status, "awaiting_guardian")));
        await moveWaitingReviews(tx, { reviewerId: minor }, { status: "withdrawn" });
        await tx.update(financialReports).set({ status: "draft" }).where(and(eq(financialReports.userId, minor), eq(financialReports.status, "awaiting_guardian")));
        await tx.update(modelProfiles).set({ visibility: "private" }).where(eq(modelProfiles.userId, minor));
        const open = await tx.select().from(applications).where(and(eq(applications.userId, relationship.minorUserId), inArray(applications.status, ["submitted", "under_review", "info_requested"])));
        for (const application of open) {
          await moveApplication(tx, application, "withdrawn", { actorId: actor.userId });
          await cleanupUnclaimedCreatedAgency(tx, { id: application.id, userId: application.userId, answers: application.answers }, {
            actorId: actor.userId, reason: "guardian withdrew consent",
          });
        }
        await audit(tx, { actorId: actor.userId, action: "guardian.withdraw", entityType: "guardian_relationship", entityId: relationship.id, reason: input.reason });
      });
      await notify(db, { userId: relationship.minorUserId, type: "guardian_withdrawn", href: "/app/account" });
    },
  }),
  op({
    method: "POST", path: "/guardian/approvals/:id/decide", tag: "Guardians", summary: "Approve or decline something the young member submitted", auth: "user", output: dto.emptyDto,
    input: z.object({ approve: z.boolean(), note: f.optionalText(1000) }),
    handler: ({ db, actor, params, input }) => decideApproval(db, actor, params.id!, input.approve, input.note),
  }),
];
