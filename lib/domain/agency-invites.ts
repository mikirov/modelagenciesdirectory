import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import { agencyClaims, agencyInvites, agencyProfiles, agencyRepresentatives, applications, profileClaims, users } from "@/lib/db/schema";
import { siteUrl } from "@/lib/env";
import { hashToken, newToken } from "@/lib/files/crypto";
import { withVercelShare } from "@/lib/auth/vercel-share";
import type { Actor } from "@/lib/permissions/check";
import { createdAgencyIdFromAnswers } from "./application-agencies";
import { audit } from "./audit";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { notify } from "./notify";
import { insertProfileClaim, isDuplicateClaimError } from "./profile-claims";

export const AGENCY_INVITE_DAYS = 30;
export const AGENCY_INVITE_APPLICATION_STATUSES = ["submitted", "under_review", "info_requested", "approved"] as const;
export const newAgencyInviteToken = newToken;
export const hashAgencyInviteToken = hashToken;
export const agencyInviteUrl = (token: string): string => `${siteUrl()}/agency-invite/${token}`;

export type AgencyInviteState = "valid" | "expired" | "used" | "archived" | "claimed" | "unavailable";
export type AgencyInviteRow = typeof agencyInvites.$inferSelect;

export interface AgencyInviteAgency {
  id: string;
  slug: string;
  name: string;
  kind: "mother" | "local";
  country: string;
  city: string;
  description: string;
  markets: string[];
  website: string | null;
  instagram: string | null;
  logoFileId: string | null;
  listed: boolean;
  claimedAt: Date | null;
  businessVerifiedAt: Date | null;
  archivedAt: Date | null;
  claimable: boolean;
}

export interface AgencyInviteLookup {
  invite: AgencyInviteRow;
  agency: AgencyInviteAgency;
  application: { id: string; userId: string };
  state: AgencyInviteState;
}

const agencyInviteColumns = {
  id: agencyProfiles.id, slug: agencyProfiles.slug, name: agencyProfiles.name, kind: agencyProfiles.kind,
  country: agencyProfiles.country, city: agencyProfiles.city, description: agencyProfiles.description,
  markets: agencyProfiles.markets, website: agencyProfiles.website, instagram: agencyProfiles.instagram,
  logoFileId: agencyProfiles.logoFileId, listed: agencyProfiles.listed, claimedAt: agencyProfiles.claimedAt,
  businessVerifiedAt: agencyProfiles.businessVerifiedAt, archivedAt: agencyProfiles.archivedAt, claimable: agencyProfiles.claimable,
};

export function agencyInviteState(
  invite: Pick<AgencyInviteRow, "usedAt" | "expiresAt">,
  agency: Pick<AgencyInviteAgency, "archivedAt" | "claimedAt" | "businessVerifiedAt" | "claimable" | "listed">,
  now = new Date(),
): AgencyInviteState {
  if (invite.usedAt) return "used";
  if (invite.expiresAt.getTime() <= now.getTime()) return "expired";
  if (agency.archivedAt) return "archived";
  if (agency.claimedAt || agency.businessVerifiedAt) return "claimed";
  if (!agency.claimable || !agency.listed) return "unavailable";
  return "valid";
}

export async function lookupAgencyInvite(db: Db, token: string): Promise<AgencyInviteLookup | null> {
  if (!token || token.length > 512) return null;
  const [row] = await db.select({
    invite: agencyInvites,
    agency: agencyInviteColumns,
    application: { id: applications.id, userId: applications.userId },
  }).from(agencyInvites)
    .innerJoin(agencyProfiles, eq(agencyProfiles.id, agencyInvites.agencyId))
    .innerJoin(applications, eq(applications.id, agencyInvites.applicationId))
    .where(eq(agencyInvites.tokenHash, hashAgencyInviteToken(token))).limit(1);
  if (!row) return null;
  const agency: AgencyInviteAgency = row.agency;
  return {
    invite: row.invite, agency, application: row.application,
    state: agencyInviteState(row.invite, agency),
  };
}

export type OwnerAgencyInviteState = "eligible" | "claimed" | "archived" | "pending_claim" | "unavailable";

export interface OwnerAgencyInviteStatus {
  state: OwnerAgencyInviteState;
  agencyName: string | null;
  hasInvite: boolean;
  inviteUsed: boolean;
  inviteExpired: boolean;
  expiresAt: Date | null;
}

export async function ownerAgencyInviteStatus(
  db: Db,
  application: { id: string; role: string; status: string; answers: Record<string, unknown> },
): Promise<OwnerAgencyInviteStatus | null> {
  if (application.role !== "represented_model") return null;
  if (!(AGENCY_INVITE_APPLICATION_STATUSES as readonly string[]).includes(application.status)) return null;
  const agencyId = createdAgencyIdFromAnswers(application.answers);
  if (!agencyId || !z.uuid().safeParse(agencyId).success) return null;

  const [agency] = await db.select({
    id: agencyProfiles.id, name: agencyProfiles.name, archivedAt: agencyProfiles.archivedAt,
    claimedAt: agencyProfiles.claimedAt, businessVerifiedAt: agencyProfiles.businessVerifiedAt,
    claimable: agencyProfiles.claimable, listed: agencyProfiles.listed,
  }).from(agencyProfiles).where(eq(agencyProfiles.id, agencyId)).limit(1);
  const [invite] = await db.select({ expiresAt: agencyInvites.expiresAt, usedAt: agencyInvites.usedAt })
    .from(agencyInvites).where(eq(agencyInvites.applicationId, application.id)).limit(1);
  const fallbackName = typeof application.answers.newAgencyName === "string" ? application.answers.newAgencyName
    : typeof application.answers.motherAgencyName === "string" ? application.answers.motherAgencyName : null;
  const base = {
    agencyName: agency?.name ?? fallbackName,
    hasInvite: Boolean(invite),
    inviteUsed: Boolean(invite?.usedAt),
    inviteExpired: Boolean(invite && invite.expiresAt.getTime() <= Date.now()),
    expiresAt: invite?.expiresAt ?? null,
  };
  if (!agency) return { ...base, state: "unavailable" };
  if (agency.archivedAt) return { ...base, state: "archived" };
  if (agency.claimedAt || agency.businessVerifiedAt) return { ...base, state: "claimed" };
  const [pendingProfileClaim] = await db.select({ id: profileClaims.id }).from(profileClaims).where(and(
    eq(profileClaims.targetType, "agency"), eq(profileClaims.targetId, agency.id), eq(profileClaims.status, "pending"),
  )).limit(1);
  const [pendingAgencyClaim] = await db.select({ id: agencyClaims.id }).from(agencyClaims).where(and(
    eq(agencyClaims.agencyId, agency.id), eq(agencyClaims.status, "pending"),
  )).limit(1);
  if (pendingProfileClaim || pendingAgencyClaim) return { ...base, state: "pending_claim" };
  if (!agency.claimable || !agency.listed) return { ...base, state: "unavailable" };
  return { ...base, state: "eligible" };
}

export async function generateAgencyInvite(db: Database, actor: Actor, applicationId: string) {
  if (actor.suspended) throw new DomainError("suspended");
  if (!actor.emailVerified) throw new DomainError("email_unverified");
  if (!z.uuid().safeParse(applicationId).success) throw new DomainError("not_found");
  return db.transaction(async (tx) => {
    const [application] = await tx.select().from(applications).where(eq(applications.id, applicationId)).for("update").limit(1);
    if (!application || application.userId !== actor.userId) throw new DomainError("not_found");
    if (application.role !== "represented_model") throw new DomainError("wrong_state");
    if (!(AGENCY_INVITE_APPLICATION_STATUSES as readonly string[]).includes(application.status)) throw new DomainError("wrong_state");
    const agencyId = createdAgencyIdFromAnswers(application.answers);
    if (!agencyId || !z.uuid().safeParse(agencyId).success) throw new DomainError("wrong_state");
    const [agency] = await tx.select().from(agencyProfiles).where(eq(agencyProfiles.id, agencyId)).for("update").limit(1);
    if (!agency || agency.archivedAt || agency.claimedAt || agency.businessVerifiedAt || !agency.claimable || !agency.listed) {
      throw new DomainError("wrong_state");
    }
    const [pendingProfileClaim] = await tx.select({ id: profileClaims.id }).from(profileClaims).where(and(
      eq(profileClaims.targetType, "agency"), eq(profileClaims.targetId, agency.id), eq(profileClaims.status, "pending"),
    )).limit(1);
    if (pendingProfileClaim) throw new DomainError("wrong_state");
    const [pendingAgencyClaim] = await tx.select({ id: agencyClaims.id }).from(agencyClaims).where(and(
      eq(agencyClaims.agencyId, agency.id), eq(agencyClaims.status, "pending"),
    )).limit(1);
    if (pendingAgencyClaim) throw new DomainError("wrong_state");

    const token = newAgencyInviteToken();
    const expiresAt = new Date(Date.now() + AGENCY_INVITE_DAYS * 86_400_000);
    const [invite] = await tx.insert(agencyInvites).values({
      applicationId: application.id, agencyId: agency.id, tokenHash: hashAgencyInviteToken(token), expiresAt,
    }).onConflictDoUpdate({
      target: agencyInvites.applicationId,
      set: { agencyId: agency.id, tokenHash: hashAgencyInviteToken(token), expiresAt, usedAt: null, usedBy: null },
    }).returning();
    await audit(tx, {
      actorId: actor.userId, action: "agency.invite", entityType: "agency", entityId: agency.id,
      details: { applicationId: application.id, inviteId: invite!.id, expiresAt: expiresAt.toISOString() },
    });
    return { url: agencyInviteUrl(token), expiresAt };
  });
}

const inviteClaimSchema = z.object({
  position: f.text(80),
  statement: f.text(1500, 20),
  files: f.requiredFiles,
});

export async function submitAgencyInviteClaim(
  db: Database, actor: Actor, token: string, input: z.output<typeof inviteClaimSchema>,
) {
  if (actor.suspended) throw new DomainError("suspended");
  if (!actor.emailVerified) throw new DomainError("email_unverified");
  const position = input.position.trim();
  if (!position) throw invalidField("position", "required");
  if (position.length > 80) throw invalidField("position", "too_long");
  const statement = input.statement.trim();
  if (statement.length < 20) throw invalidField("statement", "too_short");
  if (statement.length > 1500) throw invalidField("statement", "too_long");
  if (input.files.length === 0) throw invalidField("files", "files_required");
  if (!token || token.length > 512) throw new DomainError("not_found");

  const tokenHash = hashAgencyInviteToken(token);
  let result: { id: string; applicantId: string };
  try {
    result = await db.transaction(async (tx) => {
      // Lock in the same order as generation and application cleanup: application, agency, invite.
      const [hint] = await tx.select({ applicationId: agencyInvites.applicationId }).from(agencyInvites)
        .where(eq(agencyInvites.tokenHash, tokenHash)).limit(1);
      if (!hint) throw new DomainError("not_found");

      const [application] = await tx.select({ id: applications.id, userId: applications.userId })
        .from(applications).where(eq(applications.id, hint.applicationId)).for("update").limit(1);
      if (!application) throw new DomainError("not_found");

      const [current] = await tx.select().from(agencyInvites)
        .where(eq(agencyInvites.applicationId, application.id)).limit(1);
      if (!current || current.tokenHash !== tokenHash) throw new DomainError("not_found");

      const [agency] = await tx.select().from(agencyProfiles).where(eq(agencyProfiles.id, current.agencyId)).for("update").limit(1);
      if (!agency) throw new DomainError("not_found");

      const [invite] = await tx.select().from(agencyInvites)
        .where(eq(agencyInvites.id, current.id)).for("update").limit(1);
      if (!invite || invite.tokenHash !== tokenHash) throw new DomainError("not_found");

      const state = agencyInviteState(invite, agency);
      if (state === "used") throw new DomainError("invite_used");
      if (state === "expired") throw new DomainError("invite_expired");
      if (state !== "valid") throw new DomainError("wrong_state");

      const [user] = await tx.select({ id: users.id, suspendedAt: users.suspendedAt, emailVerified: users.emailVerified })
        .from(users).where(eq(users.id, actor.userId)).for("update").limit(1);
      if (!user) throw new DomainError("not_found");
      if (user.suspendedAt) throw new DomainError("suspended");
      if (!user.emailVerified) throw new DomainError("email_unverified");
      if (application.userId === actor.userId) throw new DomainError("wrong_state");

      const [representative] = await tx.select({ userId: agencyRepresentatives.userId }).from(agencyRepresentatives).where(and(
        eq(agencyRepresentatives.agencyId, agency.id), eq(agencyRepresentatives.userId, actor.userId),
        isNull(agencyRepresentatives.revokedAt),
      )).limit(1);
      if (representative) throw new DomainError("own_profile");

      const [pendingAgencyClaim] = await tx.select({ id: agencyClaims.id }).from(agencyClaims).where(and(
        eq(agencyClaims.agencyId, agency.id), eq(agencyClaims.status, "pending"),
      )).limit(1);
      if (pendingAgencyClaim) throw new DomainError("already_exists");

      const documents = await ownFiles(tx, actor.userId, input.files, "claim");
      const claim = await insertProfileClaim(tx, {
        claimantId: actor.userId, targetType: "agency", targetId: agency.id,
        statement, position, fileIds: documents.map((file) => file.id),
      });
      const [used] = await tx.update(agencyInvites).set({ usedAt: new Date(), usedBy: actor.userId })
        .where(and(eq(agencyInvites.id, invite.id), isNull(agencyInvites.usedAt))).returning({ id: agencyInvites.id });
      if (!used) throw new DomainError("invite_used");
      await audit(tx, {
        actorId: actor.userId, action: "profile_claim.submit", entityType: "profile_claim", entityId: claim.id,
        details: { targetType: "agency", targetId: agency.id, source: "invite", inviteId: invite.id, applicationId: application.id },
      });
      return { id: claim.id, applicantId: application.userId };
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    if (isDuplicateClaimError(error)) throw new DomainError("already_exists");
    throw error;
  }
  await notify(db, { userId: result.applicantId, type: "agency_invite_used", href: "/app/application" });
  return { id: result.id };
}

export const agencyInviteOperations = [
  op({
    method: "POST", path: "/applications/:id/agency-invite", tag: "Applications",
    summary: "Generate or replace the invite link for your new agency", auth: "user", input: z.object({}), output: dto.agencyInviteDto,
    handler: async ({ db, actor, params, request }) => {
      const invite = await generateAgencyInvite(db, actor, params.id!);
      return { ...invite, url: withVercelShare(invite.url, request) };
    },
  }),
  op({
    method: "POST", path: "/agency-invites/:token/claim", tag: "Profiles",
    summary: "Claim a new agency listing through an invite link", auth: "user", input: inviteClaimSchema, output: dto.createdDto,
    handler: ({ db, actor, params, input }) => submitAgencyInviteClaim(db, actor, params.token!, input),
  }),
];
