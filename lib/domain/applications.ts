import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import { parse } from "@/lib/api/parse";
import type { Database, Db } from "@/lib/db";
import {
  agencyPrivate, agencyProfiles, agencyRepresentatives, applicationEvents, applications, brandClientProfiles, files,
  guardianRelationships, modelPrivate, modelProfiles, photographerProfiles, professionalRelationships, userRoles, users, verificationDocuments, verificationRecords,
} from "@/lib/db/schema";
import { siteUrl } from "@/lib/env";
import { adminText, labelText, mailText } from "@/lib/i18n/translate";
import { isUndeliverable, sendMail } from "@/lib/mail";
import type { Actor } from "@/lib/permissions/check";
import { cleanupUnclaimedCreatedAgency, createUnclaimedAgencyFromApplication, createdAgencyIdFromAnswers, MOTHER_AGENCY_SOURCES, representedAgencyIdFromAnswers } from "./application-agencies";
import { moveApplication } from "./application-state";
import { audit } from "./audit";
import { ADULT_AGE, AGENCY_ROLES, MARKETS, MEMBER_ROLES, MODEL_ROLES, ROLE_PRODUCT, type ApplicationStatus, type FilePurpose, type MemberRole } from "./constants";
import { ageOn, today } from "./dates";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { activateFreePass } from "./free-passes";
import { inviteGuardian } from "./guardians";
import { notify } from "./notify";
import type { Settings } from "./settings";
import { uniqueSlug } from "./slug";

type VerificationKind = (typeof verificationRecords.$inferSelect)["kind"];

const guardianFields = {
  guardianName: z.string().trim().max(120, f.code("too_long")).optional(),
  guardianEmail: z.string().trim().toLowerCase().max(254).optional(),
  guardianRelationship: z.string().trim().max(60, f.code("too_long")).optional(),
};
const model = {
  professionalName: f.text(120), dateOfBirth: f.pastDate, country: f.country, city: f.text(80),
  portfolioUrl: f.url, instagramUrl: f.optionalUrl, experience: f.text(2000, 20), ...guardianFields,
  profileImage: f.singleFile,
};
const agency = {
  agencyName: f.text(120), legalName: f.text(160), registrationNumber: f.text(60), country: f.country, city: f.text(80),
  website: f.url, contactEmail: f.email, contactPhone: f.optionalText(40), position: f.text(80),
  markets: z.array(f.choice(MARKETS), { error: f.code("required") }).min(1, f.code("required")),
  description: f.text(1500, 20), existingAgencyId: z.string().optional().transform((v) => v || null), businessFiles: f.requiredFiles, proofFiles: f.requiredFiles,
  logo: f.singleFile,
};

const optionalTrimmed = (max: number) => z.string().trim().max(max, f.code("too_long")).optional().transform((v) => v || null);
const optionalPlain = z.string().trim().optional().transform((v) => v || null);
const optionalUrl = z.preprocess((value) => (value === null ? undefined : value), f.optionalUrl);
const representedLegacyFields = z.object({ motherAgencyName: f.text(120), motherAgencyCountry: f.country });
const representedExistingFields = z.object({ motherAgencyId: z.uuid(f.code("bad_choice")) });
const representedNewFields = z.object({
  newAgencyName: f.text(120), newAgencyCountry: f.country, newAgencyCity: f.text(80),
});
const representedModel = z.object({
  ...model,
  motherAgencySource: z.enum(MOTHER_AGENCY_SOURCES, { error: f.code("bad_choice") }).optional(),
  motherAgencyId: optionalTrimmed(64),
  motherAgencyName: optionalTrimmed(120),
  motherAgencyCountry: optionalPlain,
  newAgencyName: optionalTrimmed(120),
  newAgencyKind: optionalPlain,
  newAgencyCountry: optionalPlain,
  newAgencyCity: optionalTrimmed(80),
  newAgencyWebsite: optionalUrl,
  newAgencyInstagram: optionalUrl,
  newAgencyLogo: f.singleFile,
  representedSince: f.pastDate,
  proofFiles: f.requiredFiles,
}).superRefine((value, ctx) => {
  if (!value.motherAgencySource && !value.motherAgencyName && !value.motherAgencyCountry) {
    ctx.addIssue({ code: "custom", path: ["motherAgencySource"], message: f.code("required") });
    return;
  }
  const fields = value.motherAgencySource === "existing" ? representedExistingFields
    : value.motherAgencySource === "new" ? representedNewFields : representedLegacyFields;
  const result = fields.safeParse(value);
  if (!result.success) {
    for (const issue of result.error.issues) ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
  }
});

/** What each account type is asked. Only what its review needs. */
export const APPLICATION_SCHEMAS = {
  freelance_model: z.object({ ...model }),
  represented_model: representedModel,
  mother_agency: z.object(agency),
  photographer: z.object({
    professionalName: f.text(120), country: f.country, city: f.text(80), portfolioUrl: f.url, instagramUrl: f.optionalUrl,
    experience: f.text(2000, 20), proofFiles: f.requiredFiles, profileImage: f.singleFile,
  }),
  brand_client: z.object({
    companyName: f.text(120), legalName: f.text(160), registrationNumber: f.text(60), country: f.country, website: f.url,
    representativeName: f.text(120), position: f.text(80), experience: f.text(2000, 20), businessFiles: f.requiredFiles, proofFiles: f.requiredFiles,
    profileImage: f.singleFile,
  }),
} satisfies Record<MemberRole, z.ZodType>;

/** Checks a reviewer has to complete before approval. */
export const REQUIRED_CHECKS: Record<MemberRole, VerificationKind[]> = {
  freelance_model: ["role"],
  represented_model: ["role"],
  mother_agency: ["business", "role"],
  photographer: ["role"],
  brand_client: ["business", "role"],
};

const FILE_FIELDS: Record<string, FilePurpose> = { businessFiles: "business", proofFiles: "professional_proof" };
const EDITABLE: ApplicationStatus[] = ["draft", "info_requested", "rejected", "withdrawn"];
const BLOCKING: ApplicationStatus[] = ["draft", "awaiting_guardian", "submitted", "under_review", "info_requested", "approved"];

const ownReviewConflict = (actor: Actor, userId: string) => userId === actor.userId && !actor.staffRoles.includes("super_admin");

export * from "./application-agencies";

async function saveApplication(db: Database, actor: Actor, settings: Settings, body: Record<string, unknown>) {
  const role = parse(f.choice(MEMBER_ROLES), body.role);
  if (actor.roles.length > 0) throw new DomainError("role_exists");
  const mine = await db.select().from(applications).where(eq(applications.userId, actor.userId));
  if (mine.some((item) => item.role !== role && BLOCKING.includes(item.status))) throw new DomainError("application_exists");
  const existing = mine.find((item) => item.role === role);
  if (existing && !EDITABLE.includes(existing.status)) throw new DomainError("wrong_state");
  const schema = APPLICATION_SCHEMAS[role];

  if (body.intent === "draft") {
    // Drafts keep only known questions, as short plain values.
    const known = Object.keys(schema.shape);
    const answers = Object.fromEntries(Object.entries(body).filter(([key, value]) => known.includes(key) && JSON.stringify(value).length < 4000));
    if (existing && typeof existing.answers.createdAgencyId === "string") answers.createdAgencyId = existing.answers.createdAgencyId;
    const { dateOfBirth, ...rest } = answers;
    const birth = f.pastDate.safeParse(dateOfBirth);
    const values = { answers: rest, dateOfBirth: birth.success ? birth.data : (existing?.dateOfBirth ?? null), updatedAt: new Date() };
    const [row] = existing
      ? await db.update(applications).set(values).where(eq(applications.id, existing.id)).returning()
      : await db.insert(applications).values({ userId: actor.userId, role, ...values }).returning();
    return { id: row!.id, status: row!.status };
  }

  const input = parse(schema as z.ZodType<Record<string, unknown>>, body);
  const dateOfBirth = (input.dateOfBirth as string | undefined) ?? null;
  const countries = settings["launch.countries"];
  if (countries && !countries.includes(String(input.country))) throw invalidField("country", "country_closed");

  const age = dateOfBirth ? ageOn(dateOfBirth, today()) : null;
  const isMinor = age !== null && age < ADULT_AGE;
  let guardian: { name: string; email: string; relationship: string } | null = null;
  if (isMinor) {
    const minimum = settings["minors.minimum_age"];
    if (!settings["minors.registration_open"] || minimum === null) throw new DomainError("minors_closed");
    if (age < minimum) throw invalidField("dateOfBirth", "below_minimum_age");
    const details = parse(z.object({ guardianName: f.text(120), guardianEmail: f.email, guardianRelationship: f.text(60) }), input);
    if (details.guardianEmail === actor.email.toLowerCase()) throw invalidField("guardianEmail", "guardian_same_email");
    guardian = { name: details.guardianName, email: details.guardianEmail, relationship: details.guardianRelationship };
  }

  if (input.existingAgencyId) {
    const [listing] = await db.select({ id: agencyProfiles.id }).from(agencyProfiles)
      .where(and(eq(agencyProfiles.id, parse(f.uuid, input.existingAgencyId)), eq(agencyProfiles.listed, true), isNull(agencyProfiles.claimedAt), isNull(agencyProfiles.archivedAt))).limit(1);
    if (!listing) throw invalidField("existingAgencyId", "bad_choice");
  }

  type RepresentedChoice =
    | { source: "existing"; id: string; name: string; country: string }
    | { source: "new"; logoFileId: string | null }
    | { source: "legacy" };
  let represented: RepresentedChoice | null = null;
  if (role === "represented_model") {
    if (input.motherAgencySource === "existing") {
      const parsed = z.uuid().safeParse(input.motherAgencyId);
      if (!parsed.success) throw invalidField("motherAgencyId", "bad_choice");
      const [listing] = await db.select({ id: agencyProfiles.id, name: agencyProfiles.name, country: agencyProfiles.country }).from(agencyProfiles)
        .where(and(eq(agencyProfiles.id, parsed.data), eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt))).limit(1);
      if (!listing) throw invalidField("motherAgencyId", "bad_choice");
      represented = { source: "existing", ...listing };
    } else if (input.motherAgencySource === "new") {
      const countries = settings["launch.countries"];
      if (countries && !countries.includes(String(input.newAgencyCountry))) throw invalidField("newAgencyCountry", "country_closed");
      const logoIds = (input.newAgencyLogo as string[] | undefined) ?? [];
      const logo = logoIds.length ? (await ownFiles(db, actor.userId, logoIds, "agency_logo", "newAgencyLogo"))[0]! : null;
      represented = { source: "new", logoFileId: logo?.id ?? null };
    } else {
      represented = { source: "legacy" };
    }
  }

  const documents: string[] = [];
  for (const [field, purpose] of Object.entries(FILE_FIELDS)) {
    const ids = (input[field] as string[] | undefined) ?? [];
    documents.push(...(await ownFiles(db, actor.userId, ids, purpose, field)).map((file) => file.id));
  }

  const pictureField = AGENCY_ROLES.includes(role) ? "logo" : "profileImage";
  const picturePurpose = AGENCY_ROLES.includes(role) ? "agency_logo" : "profile_image";
  const pictureIds = input[pictureField] as string[];
  const uploaded = pictureIds.length ? (await ownFiles(db, actor.userId, pictureIds, picturePurpose, pictureField))[0]! : null;
  const picture = uploaded?.id ?? existing?.profileImageFileId ?? null;

  const {
    dateOfBirth: _birth, existingAgencyId, guardianName: _n, guardianEmail: _e, guardianRelationship: _r, profileImage: _picture, logo: _logo,
    motherAgencySource: _source, motherAgencyId: _motherAgencyId, motherAgencyName, motherAgencyCountry,
    newAgencyName, newAgencyKind: _newAgencyKind, newAgencyCountry, newAgencyCity, newAgencyWebsite, newAgencyInstagram, newAgencyLogo: _newAgencyLogo,
    ...baseAnswers
  } = input;
  let answers: Record<string, unknown> = { ...baseAnswers };
  if (represented) {
    if (represented.source === "existing") {
      answers = {
        ...answers, motherAgencySource: "existing", motherAgencyId: represented.id,
        motherAgencyName: represented.name, motherAgencyCountry: represented.country,
      };
    } else if (represented.source === "new") {
      answers = {
        ...answers, motherAgencySource: "new",
        newAgencyName: String(newAgencyName), newAgencyKind: "mother", newAgencyCountry: String(newAgencyCountry),
        newAgencyCity: String(newAgencyCity),
        newAgencyWebsite: typeof newAgencyWebsite === "string" ? newAgencyWebsite : null,
        newAgencyInstagram: typeof newAgencyInstagram === "string" ? newAgencyInstagram : null,
        newAgencyLogo: represented.logoFileId ? [represented.logoFileId] : [],
        motherAgencyName: String(newAgencyName), motherAgencyCountry: String(newAgencyCountry),
      };
    } else {
      answers = { ...answers, motherAgencyName: String(motherAgencyName), motherAgencyCountry: String(motherAgencyCountry) };
    }
  }
  const result = await db.transaction(async (tx) => {
    const blocking = await tx.select({ id: applications.id }).from(applications)
      .where(and(eq(applications.userId, actor.userId), ne(applications.role, role), inArray(applications.status, [...BLOCKING]))).limit(1);
    if (blocking.length > 0) throw new DomainError("application_exists");
    const current = existing
      ? await lockApplication(tx, existing.id)
      : (await tx.insert(applications).values({ userId: actor.userId, role }).returning())[0]!;
    if (existing && !EDITABLE.includes(current.status)) throw new DomainError("wrong_state");
    const [relationship] = isMinor
      ? await tx.select().from(guardianRelationships)
          .where(and(eq(guardianRelationships.minorUserId, actor.userId), inArray(guardianRelationships.status, ["consented", "verified"]))).limit(1)
      : [];
    const to: ApplicationStatus = isMinor && !relationship ? "awaiting_guardian" : "submitted";
    const previousCreatedAgencyId = createdAgencyIdFromAnswers(current.answers);
    let storedAnswers = answers;
    if (represented) {
      if (represented.source === "existing" && represented.id === previousCreatedAgencyId) {
        throw invalidField("motherAgencyId", "bad_choice");
      }
      if (to === "submitted" && represented.source === "new") {
        const created = await createUnclaimedAgencyFromApplication(tx, {
          id: current.id, userId: current.userId, answers,
        }, {
          previousCreatedAgencyId, actorId: actor.userId, details: { via: "application_submit" },
        });
        storedAnswers = created.answers;
      } else if (previousCreatedAgencyId) {
        await cleanupUnclaimedCreatedAgency(tx, { id: current.id, userId: current.userId, answers: current.answers }, {
          actorId: actor.userId,
          reason: represented.source === "existing" ? "application agency changed" : "application submitted without new agency",
        });
      }
    }
    const wasUpdated = Boolean(current.submittedAt);
    const row = await moveApplication(tx, current, to, {
      actorId: actor.userId,
      // Reviewers should notice when an age changes between versions.
      internalNote: current.dateOfBirth && current.dateOfBirth !== dateOfBirth ? adminText("applications.birthChanged") : null,
    }, {
      answers: storedAnswers, dateOfBirth, existingAgencyId: (existingAgencyId as string | null) ?? null, submittedAt: new Date(), decidedAt: null, decidedBy: null, decisionReason: null,
      profileImageFileId: picture,
    });
    await tx.delete(verificationDocuments).where(eq(verificationDocuments.applicationId, row.id));
    if (documents.length) await tx.insert(verificationDocuments).values(documents.map((fileId) => ({ fileId, applicationId: row.id })));
    for (const kind of REQUIRED_CHECKS[role]) {
      await tx.insert(verificationRecords).values({ kind, userId: actor.userId, applicationId: row.id })
        // New answers need a new look, even when a check had passed before.
        .onConflictDoUpdate({ target: [verificationRecords.applicationId, verificationRecords.kind], set: { status: "pending", reason: null, reviewedBy: null, reviewedAt: null } });
    }
    const invitation = guardian && !relationship ? await inviteGuardian(tx, actor, guardian) : null;
    return { row, invitation, wasUpdated };
  });

  await result.invitation?.send();
  await notify(db, { userId: actor.userId, type: "application_received", href: "/app/application" });
  await alertTeam(result.row.id, role, result.wasUpdated, actor.email);
  return { id: result.row.id, status: result.row.status };
}

/**
 * Tells the team's inbox (TEAM_EMAIL) that an application waits. Only the role
 * and a link to the admin area: the answers stay in MAD. Test accounts don't alert.
 */
async function alertTeam(id: string, role: MemberRole, updated: boolean, applicant: string): Promise<void> {
  const to = process.env.TEAM_EMAIL;
  if (!to || isUndeliverable(applicant)) return;
  const label = labelText(`role.${role}`);
  await sendMail({
    to,
    subject: mailText("newApplication.subject"),
    body: mailText(updated ? "newApplication.updatedBody" : "newApplication.body", { role: label }),
    action: { label: mailText("newApplication.action"), url: `${siteUrl()}/admin/applications/${id}` },
  });
}

// --- Decisions --------------------------------------------------------------

async function lockApplication(db: Db, id: string) {
  const [row] = await db.select().from(applications).where(eq(applications.id, id)).for("update").limit(1);
  if (!row) throw new DomainError("not_found");
  return row;
}

async function approveApplication(db: Database, staff: Actor, id: string, agencyId: string | null, internalNote: string | null) {
  const { application, free } = await db.transaction(async (tx) => {
    const row = await lockApplication(tx, id);
    if (!(MEMBER_ROLES as readonly string[]).includes(row.role)) throw new DomainError("not_found");
    if (ownReviewConflict(staff, row.userId)) throw new DomainError("conflict_of_interest");
    if (row.status !== "under_review") throw new DomainError("wrong_state");

    const activeRoles = await tx.select({ role: userRoles.role }).from(userRoles)
      .where(and(eq(userRoles.userId, row.userId), isNull(userRoles.revokedAt))).for("update");
    if (activeRoles.some((item) => item.role !== row.role)) throw new DomainError("role_exists");
    const rowRole = row.role as MemberRole;

    const checks = await tx.select().from(verificationRecords).where(eq(verificationRecords.applicationId, id));
    if (!REQUIRED_CHECKS[rowRole].every((kind) => checks.some((check) => check.kind === kind && check.status === "verified"))) throw new DomainError("checks_incomplete");
    if (row.dateOfBirth && ageOn(row.dateOfBirth, today()) < ADULT_AGE) {
      const [guardian] = await tx.select({ id: guardianRelationships.id }).from(guardianRelationships)
        .where(and(eq(guardianRelationships.minorUserId, row.userId), eq(guardianRelationships.status, "verified"))).limit(1);
      if (!guardian) throw new DomainError("guardian_unverified");
    }

    const createsAgency = AGENCY_ROLES.includes(rowRole);
    if (agencyId && !createsAgency) throw invalidField("agencyId", "bad_choice");
    const targetAgencyId = createsAgency ? (agencyId ?? row.existingAgencyId) : null;
    if (targetAgencyId) {
      if (agencyId && !z.uuid().safeParse(agencyId).success) throw new DomainError("not_found");
      const [agency] = await tx.select({ id: agencyProfiles.id, listed: agencyProfiles.listed, claimedAt: agencyProfiles.claimedAt, archivedAt: agencyProfiles.archivedAt })
        .from(agencyProfiles).where(eq(agencyProfiles.id, targetAgencyId)).for("update").limit(1);
      if (!agency) throw new DomainError(agencyId ? "not_found" : "conflict");
      if (agency.archivedAt) throw new DomainError("wrong_state");
      if (!agency.listed || agency.claimedAt) {
        if (agencyId) throw invalidField("agencyId", "bad_choice");
        throw new DomainError("conflict");
      }
    }

    let motherAgencyId: string | null = null;
    if (rowRole === "represented_model") {
      const resolved = representedAgencyIdFromAnswers(row.answers);
      if (resolved) {
        const parsed = z.uuid().safeParse(resolved);
        if (!parsed.success) throw new DomainError("not_found");
        const [agency] = await tx.select({ id: agencyProfiles.id, listed: agencyProfiles.listed, archivedAt: agencyProfiles.archivedAt })
          .from(agencyProfiles).where(eq(agencyProfiles.id, parsed.data)).for("update").limit(1);
        if (!agency) throw new DomainError("not_found");
        if (!agency.listed || agency.archivedAt) throw new DomainError("wrong_state");
        motherAgencyId = agency.id;
      }
    }

    const now = new Date();
    await moveApplication(tx, row, "approved", { actorId: staff.userId, asStaff: true, internalNote }, { decidedAt: now, decidedBy: staff.userId });
    await tx.insert(userRoles).values({ userId: row.userId, role: rowRole, grantedBy: staff.userId })
      .onConflictDoUpdate({ target: [userRoles.userId, userRoles.role], set: { revokedAt: null, grantedBy: staff.userId, grantedAt: now } });
    await createProfile(tx, row, targetAgencyId, motherAgencyId);
    if (motherAgencyId) await ensureRepresentedRelationship(tx, row, staff, motherAgencyId);
    return { application: row, free: await activateFreePass(tx, row.userId, ROLE_PRODUCT[rowRole]) };
  });
  await notify(db, free
    ? { userId: application.userId, type: "application_approved_free", href: "/app" }
    : { userId: application.userId, type: "application_approved", href: "/app/membership" });
}

async function ensureRepresentedRelationship(
  tx: Db, application: typeof applications.$inferSelect, staff: Actor, agencyId: string,
): Promise<void> {
  const representedSince = typeof application.answers.representedSince === "string" ? application.answers.representedSince : today();
  const rows = await tx.select().from(professionalRelationships).where(and(
    eq(professionalRelationships.userId, application.userId),
    eq(professionalRelationships.role, "represented_model"),
    eq(professionalRelationships.targetAgencyId, agencyId),
    isNull(professionalRelationships.archivedAt),
  )).orderBy(asc(professionalRelationships.createdAt), asc(professionalRelationships.id)).for("update");
  if (rows.some((row) => row.status === "verified")) return;
  const now = new Date();
  const open = rows.find((row) => ["awaiting_guardian", "pending", "info_requested"].includes(row.status));
  if (open) {
    await tx.update(professionalRelationships).set({
      status: "verified", startedOn: representedSince, decidedBy: staff.userId, decidedAt: now,
    }).where(eq(professionalRelationships.id, open.id));
    await audit(tx, {
      actorId: staff.userId, asStaff: true, action: "relationship.update", entityType: "relationship", entityId: open.id,
      details: { status: "verified", targetType: "agency", applicationId: application.id, agencyId },
    });
    return;
  }
  const [inserted] = await tx.insert(professionalRelationships).values({
    userId: application.userId, role: "represented_model", agencyId: null, targetAgencyId: agencyId, targetModelId: null,
    kind: "representation", startedOn: representedSince, endedOn: null,
    description: "Representation confirmed through an approved represented-model application.",
    status: "verified", decidedBy: staff.userId, decidedAt: now,
  }).returning({ id: professionalRelationships.id });
  await audit(tx, {
    actorId: staff.userId, asStaff: true, action: "relationship.create", entityType: "relationship", entityId: inserted!.id,
    details: { status: "verified", role: "represented_model", kind: "representation", targetType: "agency", applicationId: application.id, agencyId },
  });
}

/** Copies approved answers into the profile. Private answers go to the private tables. */
async function createProfile(db: Db, application: typeof applications.$inferSelect, existingAgencyId: string | null, motherAgencyId: string | null) {
  const a = application.answers as Record<string, string & string[]>;
  const { userId } = application;
  const role = application.role as MemberRole;

  if (MODEL_ROLES.includes(role)) {
    const [profile] = await db.insert(modelProfiles).values({
      userId, slug: uniqueSlug(a.professionalName!), professionalName: a.professionalName!, country: a.country!, city: a.city ?? null,
      experience: a.experience ?? "", portfolioUrl: a.portfolioUrl ?? null, instagramUrl: a.instagramUrl ?? null,
      motherAgencyId, profileImageFileId: application.profileImageFileId,
      visibility: application.dateOfBirth && ageOn(application.dateOfBirth, today()) < ADULT_AGE ? "private" : "members",
    }).onConflictDoUpdate({
      target: modelProfiles.userId,
      set: {
        updatedAt: new Date(),
        ...(application.profileImageFileId ? { profileImageFileId: application.profileImageFileId } : {}),
        ...(motherAgencyId ? { motherAgencyId } : {}),
      },
    }).returning({ id: modelProfiles.id });
    await db.insert(modelPrivate).values({ modelProfileId: profile!.id, dateOfBirth: application.dateOfBirth! }).onConflictDoNothing();
    return;
  }
  if (role === "photographer") {
    await db.insert(photographerProfiles).values({
      userId, professionalName: a.professionalName!, country: a.country!, city: a.city ?? null, portfolioUrl: a.portfolioUrl!,
      profileImageFileId: application.profileImageFileId,
    }).onConflictDoNothing();
    return;
  }
  if (role === "brand_client") {
    await db.insert(brandClientProfiles).values({
      userId, companyName: a.companyName!, country: a.country!, website: a.website ?? null, representativeName: a.representativeName!, position: a.position!,
      profileImageFileId: application.profileImageFileId,
    }).onConflictDoNothing();
    return;
  }

  let agencyId = existingAgencyId;
  const now = new Date();
  if (agencyId) {
    const [claimed] = await db.update(agencyProfiles).set({
      claimedAt: now, businessVerifiedAt: now, updatedAt: now,
      logoFileId: sql`coalesce(${agencyProfiles.logoFileId}, ${application.profileImageFileId})`,
    }).where(and(eq(agencyProfiles.id, agencyId), isNull(agencyProfiles.claimedAt), isNull(agencyProfiles.archivedAt))).returning({ id: agencyProfiles.id });
    if (!claimed) throw new DomainError("conflict");
  } else {
    const [created] = await db.insert(agencyProfiles).values({
      slug: uniqueSlug(a.agencyName!), name: a.agencyName!, kind: "mother", country: a.country!, city: a.city!,
      description: a.description ?? "", markets: a.markets ?? [], website: a.website ?? null, listed: true, claimedAt: now, businessVerifiedAt: now,
      logoFileId: application.profileImageFileId,
    }).returning({ id: agencyProfiles.id });
    agencyId = created!.id;
  }
  await db.insert(agencyPrivate).values({ agencyId, legalName: a.legalName, registrationNumber: a.registrationNumber, contactEmail: a.contactEmail, contactPhone: a.contactPhone ?? null })
    .onConflictDoUpdate({ target: agencyPrivate.agencyId, set: { legalName: a.legalName, registrationNumber: a.registrationNumber, contactEmail: a.contactEmail } });
  await db.insert(agencyRepresentatives).values({ agencyId, userId, position: a.position ?? null }).onConflictDoNothing();
}

// --- Reading ----------------------------------------------------------------

export async function myApplications(db: Db, userId: string) {
  return db.select().from(applications).where(eq(applications.userId, userId)).orderBy(desc(applications.updatedAt));
}

export async function applicationEventsFor(db: Db, applicationId: string) {
  return db.select().from(applicationEvents).where(eq(applicationEvents.applicationId, applicationId)).orderBy(asc(applicationEvents.createdAt));
}

/** Files already attached, so an applicant answering a question does not upload them again. */
export async function attachedFiles(db: Db, applicationId: string) {
  return db.select({ id: files.id, name: files.originalName, size: files.size, purpose: files.purpose }).from(verificationDocuments)
    .innerJoin(files, eq(files.id, verificationDocuments.fileId)).where(and(eq(verificationDocuments.applicationId, applicationId), isNull(files.deletedAt)));
}

export const PAGE_SIZE = 25;

export async function applicationQueue(db: Db, filter: { status?: ApplicationStatus; role?: MemberRole; q?: string; page: number }) {
  const where = and(
    filter.status ? eq(applications.status, filter.status) : ne(applications.status, "draft"),
    filter.role ? eq(applications.role, filter.role) : undefined,
    filter.q ? or(ilike(users.name, `%${filter.q}%`), ilike(users.email, `%${filter.q}%`)) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select({ id: applications.id, role: applications.role, status: applications.status, submittedAt: applications.submittedAt, name: users.name, email: users.email, dateOfBirth: applications.dateOfBirth, assignedTo: applications.assignedTo, profileImageFileId: applications.profileImageFileId })
      .from(applications).innerJoin(users, eq(users.id, applications.userId)).where(where)
      .orderBy(asc(applications.submittedAt)).limit(PAGE_SIZE).offset((filter.page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(applications).innerJoin(users, eq(users.id, applications.userId)).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

export async function applicationDetail(db: Db, id: string) {
  const [row] = await db.select({ application: applications, name: users.name, email: users.email }).from(applications)
    .innerJoin(users, eq(users.id, applications.userId)).where(eq(applications.id, id)).limit(1);
  if (!row) return null;
  const [events, checks, documents, guardians, similar] = await Promise.all([
    applicationEventsFor(db, id),
    db.select().from(verificationRecords).where(eq(verificationRecords.applicationId, id)),
    attachedFiles(db, id),
    db.select().from(guardianRelationships).where(eq(guardianRelationships.minorUserId, row.application.userId)).orderBy(desc(guardianRelationships.createdAt)),
    typeof row.application.answers.agencyName === "string"
      ? db.select({ id: agencyProfiles.id, name: agencyProfiles.name, city: agencyProfiles.city }).from(agencyProfiles)
          .where(and(isNull(agencyProfiles.claimedAt), isNull(agencyProfiles.archivedAt), ilike(agencyProfiles.name, `%${row.application.answers.agencyName.split(" ")[0]}%`))).limit(10)
      : Promise.resolve([]),
  ]);
  return { ...row, events, checks, documents, guardians, similar };
}

const note = f.optionalText(2000);

export const applicationOperations = [
  op({
    method: "POST", path: "/applications", tag: "Applications", summary: "Save a draft application, or submit it for review", auth: "user", output: dto.applicationDto,
    input: z.looseObject({ role: f.choice(MEMBER_ROLES), intent: z.enum(["draft", "submit"]).default("submit") }),
    handler: ({ db, actor, settings, input }) => saveApplication(db, actor, settings, input),
  }),
  op({
    method: "POST", path: "/applications/:id/withdraw", tag: "Applications", summary: "Withdraw your own application", auth: "user", output: dto.emptyDto, input: z.object({}),
    handler: ({ db, actor, params }) => db.transaction(async (tx) => {
      const row = await lockApplication(tx, params.id!);
      if (row.userId !== actor.userId) throw new DomainError("not_found");
      if (["approved", "rejected", "withdrawn"].includes(row.status)) throw new DomainError("wrong_state");
      await moveApplication(tx, row, "withdrawn", { actorId: actor.userId });
      await cleanupUnclaimedCreatedAgency(tx, { id: row.id, userId: row.userId, answers: row.answers }, {
        actorId: actor.userId, reason: "application withdrawn",
      });
    }),
  }),
  op({
    method: "POST", path: "/admin/applications/:id/start", tag: "Administration", summary: "Take an application into review", auth: { staff: "applications" }, output: dto.emptyDto, input: z.object({}),
    handler: ({ db, actor, params }) => db.transaction(async (tx) => {
      const row = await lockApplication(tx, params.id!);
      if (ownReviewConflict(actor, row.userId)) throw new DomainError("conflict_of_interest");
      if (row.status !== "submitted") throw new DomainError("wrong_state");
      await moveApplication(tx, row, "under_review", { actorId: actor.userId, asStaff: true }, { assignedTo: actor.userId });
    }),
  }),
  op({
    method: "POST", path: "/admin/applications/:id/request-information", tag: "Administration", summary: "Ask the applicant for more information", auth: { staff: "applications" }, output: dto.emptyDto,
    input: z.object({ message: f.reason, internalNote: note }),
    handler: async ({ db, actor, params, input }) => {
      const row = await db.transaction(async (tx) => {
        const current = await lockApplication(tx, params.id!);
        if (ownReviewConflict(actor, current.userId)) throw new DomainError("conflict_of_interest");
        if (current.status !== "under_review") throw new DomainError("wrong_state");
        return moveApplication(tx, current, "info_requested", { actorId: actor.userId, asStaff: true, ...input });
      });
      await notify(db, { userId: row.userId, type: "application_info_requested", href: "/app/application" });
    },
  }),
  op({
    method: "POST", path: "/admin/applications/:id/reject", tag: "Administration", summary: "Reject an application with a reason", auth: { staff: "applications" }, output: dto.emptyDto,
    input: z.object({ message: f.reason, internalNote: note }),
    handler: async ({ db, actor, params, input }) => {
      const row = await db.transaction(async (tx) => {
        const current = await lockApplication(tx, params.id!);
        if (!(MEMBER_ROLES as readonly string[]).includes(current.role)) throw new DomainError("not_found");
        if (ownReviewConflict(actor, current.userId)) throw new DomainError("conflict_of_interest");
        if (current.status !== "under_review") throw new DomainError("wrong_state");
        const rejected = await moveApplication(tx, current, "rejected", { actorId: actor.userId, asStaff: true, ...input }, { decidedAt: new Date(), decidedBy: actor.userId, decisionReason: input.message });
        await cleanupUnclaimedCreatedAgency(tx, { id: rejected.id, userId: rejected.userId, answers: rejected.answers }, {
          actorId: actor.userId, asStaff: true, reason: "application rejected",
        });
        return rejected;
      });
      await notify(db, { userId: row.userId, type: "application_rejected", href: "/app/application" });
    },
  }),
  op({
    method: "POST", path: "/admin/applications/:id/approve", tag: "Administration", summary: "Approve an application. Does not activate a paid membership", auth: { staff: "applications" }, output: dto.emptyDto,
    input: z.object({ agencyId: z.string().optional().transform((v) => v || null), internalNote: note }),
    handler: ({ db, actor, params, input }) => approveApplication(db, actor, params.id!, input.agencyId, input.internalNote),
  }),
  op({
    method: "POST", path: "/admin/verifications/:id/decide", tag: "Administration", summary: "Mark one verification check as verified or rejected", auth: { staff: "verification" }, output: dto.emptyDto,
    input: z.object({ status: z.enum(["verified", "rejected"]), reason: note }),
    handler: async ({ db, actor, params, input }) => {
      const [record] = await db.select().from(verificationRecords).where(eq(verificationRecords.id, params.id!)).limit(1);
      if (!record) throw new DomainError("not_found");
      if (ownReviewConflict(actor, record.userId)) throw new DomainError("conflict_of_interest");
      if (input.status === "rejected" && !input.reason) throw invalidField("reason", "required");
      await db.transaction(async (tx) => {
        await tx.update(verificationRecords).set({ status: input.status, reason: input.reason, reviewedBy: actor.userId, reviewedAt: new Date() }).where(eq(verificationRecords.id, record.id));
        if (record.kind === "guardian" && record.guardianRelationshipId) {
          const [relationship] = await tx.update(guardianRelationships)
            .set(input.status === "verified" ? { status: "verified", verifiedAt: new Date(), verifiedBy: actor.userId } : { status: "rejected" })
            .where(and(eq(guardianRelationships.id, record.guardianRelationshipId), inArray(guardianRelationships.status, ["consented", "verified", "rejected"]))).returning();
          if (!relationship) throw new DomainError("wrong_state");
        }
        await audit(tx, { actorId: actor.userId, asStaff: true, action: `verification.${input.status}`, entityType: "verification", entityId: record.id, reason: input.reason, details: { kind: record.kind } });
      });
      if (record.kind === "guardian") {
        const [relationship] = await db.select().from(guardianRelationships).where(eq(guardianRelationships.id, record.guardianRelationshipId!));
        if (relationship) await notify(db, { userId: relationship.minorUserId, type: input.status === "verified" ? "guardian_verified" : "guardian_rejected", href: "/app/application" });
      }
    },
  }),
];


