import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { agencyClaims, agencyInvites, agencyProfiles, agencyRepresentatives, profileClaims } from "@/lib/db/schema";
import { audit } from "./audit";
import { invalidField } from "./errors";
import { uniqueSlug } from "./slug";

export const MOTHER_AGENCY_SOURCES = ["existing", "new"] as const;
export type MotherAgencySource = (typeof MOTHER_AGENCY_SOURCES)[number];
export const NEW_AGENCY_KINDS = ["local", "mother"] as const;
export type NewAgencyKind = (typeof NEW_AGENCY_KINDS)[number];

const ACTIVE_CLAIM_STATUSES = ["awaiting_guardian", "pending", "info_requested"] as const;
const uuid = z.uuid();

export interface ApplicationAgencyTarget {
  id: string;
  userId: string;
  answers: Record<string, unknown>;
}

export interface ApplicationAgencyFields {
  name: string;
  kind: NewAgencyKind;
  country: string;
  city: string;
  website: string | null;
  instagram: string | null;
  logoFileId: string | null;
}

interface CleanupOptions {
  actorId?: string | null;
  asStaff?: boolean;
  reason?: string | null;
}

interface CreateOptions extends CleanupOptions {
  previousCreatedAgencyId?: string | null;
  details?: Record<string, unknown>;
}

export interface CleanupResult {
  agencyId: string | null;
  archived: boolean;
  inviteInvalidated: boolean;
}

export interface CreateAgencyResult {
  agencyId: string;
  created: boolean;
  reused: boolean;
  logoFileId: string | null;
  answers: Record<string, unknown>;
}

const text = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

export const createdAgencyIdFromAnswers = (answers: Record<string, unknown> | null | undefined): string | null =>
  text(answers?.createdAgencyId);

export function representedAgencyIdFromAnswers(answers: Record<string, unknown> | null | undefined): string | null {
  if (!answers) return null;
  if (answers.motherAgencySource === "existing") return text(answers.motherAgencyId);
  if (answers.motherAgencySource === "new") return createdAgencyIdFromAnswers(answers);
  return text(answers.motherAgencyId) ?? createdAgencyIdFromAnswers(answers);
}

function logoFileIdFromAnswers(answers: Record<string, unknown>): string | null {
  const value = answers.newAgencyLogo;
  if (Array.isArray(value)) return text(value[0]);
  return text(value);
}

export function newAgencyFieldsFromAnswers(answers: Record<string, unknown>): ApplicationAgencyFields {
  const name = text(answers.newAgencyName);
  if (!name) throw invalidField("newAgencyName", "required");
  const kind = answers.newAgencyKind;
  if (kind !== "local" && kind !== "mother") throw invalidField("newAgencyKind", "bad_choice");
  const country = text(answers.newAgencyCountry);
  if (!country) throw invalidField("newAgencyCountry", "required");
  const city = text(answers.newAgencyCity);
  if (!city) throw invalidField("newAgencyCity", "required");
  return {
    name, kind, country, city, website: text(answers.newAgencyWebsite), instagram: text(answers.newAgencyInstagram),
    logoFileId: logoFileIdFromAnswers(answers),
  };
}

async function agencyHasActiveClaims(db: Db, agencyId: string): Promise<boolean> {
  const [legacy] = await db.select({ id: agencyClaims.id }).from(agencyClaims).where(and(
    eq(agencyClaims.agencyId, agencyId), inArray(agencyClaims.status, [...ACTIVE_CLAIM_STATUSES]),
  )).limit(1);
  if (legacy) return true;
  const [claim] = await db.select({ id: profileClaims.id }).from(profileClaims).where(and(
    eq(profileClaims.targetType, "agency"), eq(profileClaims.targetId, agencyId),
    inArray(profileClaims.status, [...ACTIVE_CLAIM_STATUSES]),
  )).limit(1);
  return Boolean(claim);
}

async function agencyHasActiveRepresentatives(db: Db, agencyId: string): Promise<boolean> {
  const [row] = await db.select({ userId: agencyRepresentatives.userId }).from(agencyRepresentatives).where(and(
    eq(agencyRepresentatives.agencyId, agencyId), isNull(agencyRepresentatives.revokedAt),
  )).limit(1);
  return Boolean(row);
}

async function agencyIsUnclaimed(db: Db, agency: { id: string; claimedAt: Date | null; businessVerifiedAt: Date | null }): Promise<boolean> {
  if (agency.claimedAt || agency.businessVerifiedAt) return false;
  if (await agencyHasActiveRepresentatives(db, agency.id)) return false;
  return !(await agencyHasActiveClaims(db, agency.id));
}

export async function isUnclaimedAgencyReusable(db: Db, agencyId: string): Promise<boolean> {
  const parsed = uuid.safeParse(agencyId);
  if (!parsed.success) return false;
  const [agency] = await db.select().from(agencyProfiles).where(eq(agencyProfiles.id, parsed.data)).limit(1);
  if (!agency || agency.archivedAt) return false;
  return agencyIsUnclaimed(db, agency);
}

export async function invalidateAgencyInvite(db: Db, applicationId: string): Promise<boolean> {
  const [removed] = await db.delete(agencyInvites).where(eq(agencyInvites.applicationId, applicationId)).returning({ id: agencyInvites.id });
  return Boolean(removed);
}

async function cleanupAgencyById(
  tx: Db,
  agencyId: string,
  applicationId: string,
  fallbackActorId: string,
  options: CleanupOptions,
): Promise<CleanupResult> {
  const parsed = uuid.safeParse(agencyId);
  if (!parsed.success) return { agencyId: null, archived: false, inviteInvalidated: false };
  const [agency] = await tx.select().from(agencyProfiles).where(eq(agencyProfiles.id, parsed.data)).for("update").limit(1);
  if (!agency) {
    return { agencyId: null, archived: false, inviteInvalidated: await invalidateAgencyInvite(tx, applicationId) };
  }
  if (!(await agencyIsUnclaimed(tx, agency))) {
    return { agencyId: agency.id, archived: false, inviteInvalidated: await invalidateAgencyInvite(tx, applicationId) };
  }
  let archived = false;
  if (!agency.archivedAt) {
    const now = new Date();
    await tx.update(agencyProfiles).set({ archivedAt: now, claimable: false, updatedAt: now }).where(eq(agencyProfiles.id, agency.id));
    await audit(tx, {
      actorId: options.actorId ?? fallbackActorId, asStaff: options.asStaff ?? false, action: "agency.archive",
      entityType: "agency", entityId: agency.id, reason: options.reason ?? null,
      details: { applicationId, source: "application", cleanup: true },
    });
    archived = true;
  }
  return { agencyId: agency.id, archived, inviteInvalidated: await invalidateAgencyInvite(tx, applicationId) };
}

export async function cleanupUnclaimedCreatedAgency(
  tx: Db,
  application: ApplicationAgencyTarget,
  options: CleanupOptions = {},
): Promise<CleanupResult> {
  const agencyId = createdAgencyIdFromAnswers(application.answers);
  if (!agencyId) return { agencyId: null, archived: false, inviteInvalidated: false };
  return cleanupAgencyById(tx, agencyId, application.id, application.userId, options);
}

function answersWithCreatedAgency(
  answers: Record<string, unknown>, fields: ApplicationAgencyFields, agencyId: string, logoFileId: string | null,
): Record<string, unknown> {
  const { motherAgencyId: _motherAgencyId, ...rest } = answers;
  return {
    ...rest,
    motherAgencySource: "new",
    createdAgencyId: agencyId,
    newAgencyName: fields.name,
    newAgencyKind: fields.kind,
    newAgencyCountry: fields.country,
    newAgencyCity: fields.city,
    newAgencyWebsite: fields.website,
    newAgencyInstagram: fields.instagram,
    newAgencyLogo: logoFileId ? [logoFileId] : [],
    motherAgencyName: fields.name,
    motherAgencyCountry: fields.country,
  };
}

export async function createUnclaimedAgencyFromApplication(
  tx: Db, application: ApplicationAgencyTarget, options: CreateOptions = {},
): Promise<CreateAgencyResult> {
  const fields = newAgencyFieldsFromAnswers(application.answers);
  const actorId = options.actorId ?? application.userId;
  const priorId = options.previousCreatedAgencyId !== undefined
    ? options.previousCreatedAgencyId
    : createdAgencyIdFromAnswers(application.answers);

  if (priorId) {
    const priorParsed = uuid.safeParse(priorId);
    const [prior] = priorParsed.success
      ? await tx.select().from(agencyProfiles).where(eq(agencyProfiles.id, priorParsed.data)).for("update").limit(1)
      : [];
    if (prior && !prior.archivedAt && await agencyIsUnclaimed(tx, prior)) {
      const logoFileId = fields.logoFileId ?? prior.logoFileId;
      await tx.update(agencyProfiles).set({
        name: fields.name, kind: fields.kind, country: fields.country, city: fields.city,
        website: fields.website, instagram: fields.instagram, logoFileId,
        listed: true, claimable: true, updatedAt: new Date(),
      }).where(eq(agencyProfiles.id, prior.id));
      await audit(tx, {
        actorId, asStaff: options.asStaff ?? false, action: "agency.update", entityType: "agency", entityId: prior.id,
        reason: options.reason ?? null, details: { applicationId: application.id, reused: true, ...(options.details ?? {}) },
      });
      return {
        agencyId: prior.id, created: false, reused: true, logoFileId,
        answers: answersWithCreatedAgency(application.answers, fields, prior.id, logoFileId),
      };
    }
    if (prior) {
      await cleanupAgencyById(tx, prior.id, application.id, application.userId, {
        actorId, asStaff: options.asStaff, reason: options.reason ?? "application agency replaced",
      });
    }
  }

  const logoFileId = fields.logoFileId;
  const [created] = await tx.insert(agencyProfiles).values({
    slug: uniqueSlug(fields.name), name: fields.name, kind: fields.kind, country: fields.country, city: fields.city,
    description: "", markets: [], website: fields.website, instagram: fields.instagram, logoFileId,
    offersOnStay: false, offersDirectBooking: false,
    listed: true, claimedAt: null, businessVerifiedAt: null, claimable: true, synthetic: false,
  }).returning({ id: agencyProfiles.id });
  await audit(tx, {
    actorId, asStaff: options.asStaff ?? false, action: "agency.create", entityType: "agency", entityId: created!.id,
    reason: options.reason ?? null, details: { applicationId: application.id, source: "application", claimable: true, ...(options.details ?? {}) },
  });
  return {
    agencyId: created!.id, created: true, reused: false, logoFileId,
    answers: answersWithCreatedAgency(application.answers, fields, created!.id, logoFileId),
  };
}
