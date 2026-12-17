import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Db } from "@/lib/db";
import {
  agencyPrivate, agencyProfiles, agencyRepresentatives, brandClientProfiles, modelPrivate, modelProfiles,
  photographerProfiles, userRoles, users,
} from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { ADULT_AGE, MARKETS, MODEL_ROLES, type MemberRole } from "./constants";
import { ageOn, today } from "./dates";
import { DomainError, invalidField } from "./errors";
import { ownFiles } from "./files";
import { isReservedEmail, isUnclaimedEmail } from "./people";
import { uniqueSlug } from "./slug";

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.includes(".") && !url.username;
  } catch {
    return false;
  }
};

const optionalTextPatch = (max: number) => z.string().trim().max(max, f.code("too_long")).optional();
const nullableText = (max: number) => optionalTextPatch(max).transform((value) => (value === undefined ? undefined : value || null));
const nullableUrlPatch = z.string().trim().max(500, f.code("too_long")).optional()
  .refine((value) => !value || isHttpUrl(value), f.code("bad_url"))
  .transform((value) => (value === undefined ? undefined : value || null));
const optionalEmail = z.string().trim().toLowerCase().max(254, f.code("too_long")).optional()
  .refine((value) => !value || z.email().safeParse(value).success, f.code("bad_email"));
const ownerEmailField = optionalEmail.transform((value) => value || null);
const privateEmailPatch = optionalEmail.transform((value) => (value === undefined ? undefined : value || null));
const imagePatch = z.array(z.uuid(f.code("bad_file"))).max(1, f.code("bad_file")).optional();
const archiveInput = z.object({ reason: f.reason });

const modelCreateSchema = z.object({
  ownerEmail: ownerEmailField,
  claimable: z.boolean().default(false),
  professionalName: f.text(120),
  dateOfBirth: f.pastDate,
  country: f.country,
  city: nullableText(80),
  showCity: z.boolean().default(false),
  bio: f.optionalText(1000),
  experience: optionalTextPatch(2000),
  portfolioUrl: f.optionalUrl,
  instagramUrl: f.optionalUrl,
  visibility: z.enum(["private", "members"]).optional(),
  image: f.singleFile,
  reason: f.reason,
});
const modelUpdateSchema = z.object({
  professionalName: f.text(120).optional(),
  dateOfBirth: f.pastDate.optional(),
  country: f.country.optional(),
  city: nullableText(80),
  showCity: z.boolean().optional(),
  bio: optionalTextPatch(1000),
  experience: optionalTextPatch(2000),
  portfolioUrl: nullableUrlPatch,
  instagramUrl: nullableUrlPatch,
  visibility: z.enum(["private", "members"]).optional(),
  claimable: z.boolean().optional(),
  image: imagePatch,
  reason: f.reason,
});

const photographerCreateSchema = z.object({
  ownerEmail: ownerEmailField,
  claimable: z.boolean().default(false),
  professionalName: f.text(120),
  country: f.country,
  city: nullableText(80),
  portfolioUrl: f.url,
  visibility: z.enum(["private", "members"]).default("members"),
  image: f.singleFile,
  reason: f.reason,
});
const photographerUpdateSchema = z.object({
  professionalName: f.text(120).optional(),
  country: f.country.optional(),
  city: nullableText(80),
  portfolioUrl: f.url.optional(),
  visibility: z.enum(["private", "members"]).optional(),
  claimable: z.boolean().optional(),
  image: imagePatch,
  reason: f.reason,
});

const brandCreateSchema = z.object({
  ownerEmail: ownerEmailField,
  claimable: z.boolean().default(false),
  companyName: f.text(120),
  country: f.country,
  website: f.optionalUrl,
  representativeName: f.text(120),
  position: f.text(80),
  visibility: z.enum(["private", "members"]).default("members"),
  image: f.singleFile,
  reason: f.reason,
});
const brandUpdateSchema = z.object({
  companyName: f.text(120).optional(),
  country: f.country.optional(),
  website: nullableUrlPatch,
  representativeName: f.text(120).optional(),
  position: f.text(80).optional(),
  visibility: z.enum(["private", "members"]).optional(),
  claimable: z.boolean().optional(),
  image: imagePatch,
  reason: f.reason,
});

const agencySchema = z.object({
  name: f.text(120),
  kind: z.enum(["mother", "local"], { error: f.code("bad_choice") }),
  country: f.country,
  city: f.text(80),
  description: f.optionalText(1500),
  website: f.optionalUrl,
  instagram: nullableUrlPatch,
  markets: z.array(f.choice(MARKETS)).default([]),
  listed: z.boolean().default(false),
  founderAffiliated: z.boolean().default(false),
  offersOnStay: z.boolean().optional(),
  offersDirectBooking: z.boolean().optional(),
  bookingVerified: z.boolean().optional(),
  claimed: z.boolean().optional(),
  verifiedBusiness: z.boolean().optional(),
  claimable: z.boolean().optional(),
  logo: imagePatch,
  legalName: nullableText(160),
  registrationNumber: nullableText(60),
  contactEmail: privateEmailPatch,
  contactPhone: nullableText(40),
  archived: z.boolean().optional(),
  reason: f.reason,
});

type ProfileKind = "model" | "photographer" | "brand";
type PlaceholderRole = "represented_model" | "photographer" | "brand_client";
type ImagePurpose = "profile_image" | "agency_logo";

const REQUIRED_ROLES: Record<ProfileKind, readonly MemberRole[]> = {
  model: MODEL_ROLES,
  photographer: ["photographer"],
  brand: ["brand_client"],
};
const PLACEHOLDER_ROLES: Record<ProfileKind, PlaceholderRole> = {
  model: "represented_model",
  photographer: "photographer",
  brand: "brand_client",
};

export function resolveAgencyVerification(
  current: { claimedAt: Date | null; businessVerifiedAt: Date | null },
  input: { claimed?: boolean; verifiedBusiness?: boolean },
  now = new Date(),
): { claimedAt: Date | null; businessVerifiedAt: Date | null } {
  if (input.claimed === false && input.verifiedBusiness === true) throw invalidField("verifiedBusiness", "bad_choice");
  let claimedAt = current.claimedAt;
  let businessVerifiedAt = current.businessVerifiedAt;
  if (input.claimed === true && !claimedAt) claimedAt = now;
  if (input.verifiedBusiness === true) {
    businessVerifiedAt = businessVerifiedAt ?? now;
    claimedAt = claimedAt ?? now;
  }
  if (input.verifiedBusiness === false) businessVerifiedAt = null;
  if (input.claimed === false) {
    claimedAt = null;
    businessVerifiedAt = null;
  }
  return { claimedAt, businessVerifiedAt };
}

export async function createPlaceholderOwner(
  db: Db,
  name: string,
  role: PlaceholderRole,
  grantedBy: string,
): Promise<{ id: string; email: string }> {
  const uuid = randomUUID();
  const id = `unclaimed-${uuid}`;
  const email = `unclaimed-${uuid}@unclaimed.invalid`;
  await db.insert(users).values({ id, name, email, emailVerified: false });
  await db.insert(userRoles).values({ userId: id, role, grantedBy });
  return { id, email };
}

async function hasProfile(db: Db, kind: ProfileKind, userId: string): Promise<boolean> {
  if (kind === "model") return Boolean((await db.select({ id: modelProfiles.id }).from(modelProfiles).where(eq(modelProfiles.userId, userId)).limit(1))[0]);
  if (kind === "photographer") return Boolean((await db.select({ id: photographerProfiles.userId }).from(photographerProfiles).where(eq(photographerProfiles.userId, userId)).limit(1))[0]);
  return Boolean((await db.select({ id: brandClientProfiles.userId }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, userId)).limit(1))[0]);
}

async function resolveOwner(
  db: Db,
  actor: Actor,
  kind: ProfileKind,
  input: { ownerEmail: string | null; claimable: boolean; name: string },
): Promise<{ userId: string; placeholder: boolean }> {
  if (!input.ownerEmail) {
    if (!input.claimable) throw invalidField("ownerEmail", "required");
    const owner = await createPlaceholderOwner(db, input.name, PLACEHOLDER_ROLES[kind], actor.userId);
    return { userId: owner.id, placeholder: true };
  }
  if (isReservedEmail(input.ownerEmail)) throw invalidField("ownerEmail", "bad_choice");
  const [user] = await db.select({ id: users.id, emailVerified: users.emailVerified }).from(users).where(eq(users.email, input.ownerEmail)).limit(1);
  if (!user || !user.emailVerified) throw invalidField("ownerEmail", "bad_choice");
  if (await hasProfile(db, kind, user.id)) throw new DomainError("already_exists");
  const [role] = await db.select({ role: userRoles.role }).from(userRoles)
    .where(and(eq(userRoles.userId, user.id), inArray(userRoles.role, [...REQUIRED_ROLES[kind]]), isNull(userRoles.revokedAt))).limit(1);
  if (!role) throw invalidField("ownerEmail", "bad_choice");
  return { userId: user.id, placeholder: false };
}

async function resolveImage(
  db: Db, actor: Actor, ids: string[], current: string | null, purpose: ImagePurpose, field: string,
): Promise<string | null> {
  const next = ids[0] ?? null;
  if (next && next !== current) await ownFiles(db, actor.userId, [next], purpose, field);
  return next;
}

const valueChanged = (next: unknown, current: unknown) =>
  current instanceof Date && next instanceof Date ? current.getTime() !== next.getTime() : next !== current;

function changedKeys(current: Record<string, unknown>, next: Record<string, unknown>): string[] {
  return Object.keys(next).filter((key) => valueChanged(next[key], current[key]));
}

export async function createAdminModel(db: Db, actor: Actor, input: z.output<typeof modelCreateSchema>) {
  const minor = ageOn(input.dateOfBirth, today()) < ADULT_AGE;
  if (minor && input.visibility === "members") throw new DomainError("guardian_only");
  const visibility = minor ? "private" : (input.visibility ?? "members");
  return db.transaction(async (tx) => {
    const image = await resolveImage(tx, actor, input.image, null, "profile_image", "image");
    const owner = await resolveOwner(tx, actor, "model", { ownerEmail: input.ownerEmail, claimable: input.claimable, name: input.professionalName });
    const [row] = await tx.insert(modelProfiles).values({
      userId: owner.userId, slug: uniqueSlug(input.professionalName), professionalName: input.professionalName,
      country: input.country, city: input.city ?? null, showCity: minor ? false : input.showCity,
      bio: input.bio ?? "", experience: input.experience ?? "", portfolioUrl: input.portfolioUrl, instagramUrl: input.instagramUrl,
      profileImageFileId: image, visibility, claimable: input.claimable,
    }).returning({ id: modelProfiles.id });
    await tx.insert(modelPrivate).values({ modelProfileId: row!.id, dateOfBirth: input.dateOfBirth });
    await audit(tx, {
      actorId: actor.userId, asStaff: true, action: "model.create", entityType: "model", entityId: row!.id, reason: input.reason,
      details: { claimable: input.claimable, visibility, placeholder: owner.placeholder },
    });
    return { id: row!.id };
  });
}

export async function updateAdminModel(db: Db, actor: Actor, id: string, input: z.output<typeof modelUpdateSchema>) {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(modelProfiles).where(eq(modelProfiles.id, id)).for("update").limit(1);
    if (!current) throw new DomainError("not_found");
    if (current.archivedAt) throw new DomainError("wrong_state");
    const [privateRow] = await tx.select({ dateOfBirth: modelPrivate.dateOfBirth }).from(modelPrivate).where(eq(modelPrivate.modelProfileId, id)).limit(1);
    const currentDob = privateRow?.dateOfBirth ?? null;
    const nextDob = input.dateOfBirth ?? currentDob;
    const currentMinor = currentDob !== null && ageOn(currentDob, today()) < ADULT_AGE;
    const nextMinor = nextDob !== null && ageOn(nextDob, today()) < ADULT_AGE;
    const nextVisibility = input.visibility ?? current.visibility;
    if (nextMinor && input.visibility === "members") throw new DomainError("guardian_only");
    if (nextMinor && nextVisibility === "members" && input.dateOfBirth !== undefined && !currentMinor && input.visibility !== "private") {
      throw new DomainError("guardian_only");
    }
    const currentImage = current.profileImageFileId;
    const image = input.image === undefined ? currentImage : await resolveImage(tx, actor, input.image, currentImage, "profile_image", "image");
    const next = {
      professionalName: input.professionalName ?? current.professionalName,
      country: input.country ?? current.country,
      city: input.city !== undefined ? input.city : current.city,
      showCity: nextMinor ? false : (input.showCity ?? current.showCity),
      bio: input.bio !== undefined ? input.bio : current.bio,
      experience: input.experience !== undefined ? input.experience : current.experience,
      portfolioUrl: input.portfolioUrl !== undefined ? input.portfolioUrl : current.portfolioUrl,
      instagramUrl: input.instagramUrl !== undefined ? input.instagramUrl : current.instagramUrl,
      profileImageFileId: image,
      visibility: nextVisibility,
      claimable: input.claimable ?? current.claimable,
    };
    const changed = changedKeys(current as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>);
    await tx.update(modelProfiles).set({ ...next, updatedAt: new Date() }).where(eq(modelProfiles.id, id));
    if (input.dateOfBirth !== undefined && input.dateOfBirth !== currentDob) {
      await tx.insert(modelPrivate).values({ modelProfileId: id, dateOfBirth: input.dateOfBirth })
        .onConflictDoUpdate({ target: modelPrivate.modelProfileId, set: { dateOfBirth: input.dateOfBirth } });
      changed.push("dateOfBirth");
    }
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "model.update", entityType: "model", entityId: id, reason: input.reason, details: { changed } });
  });
}

export async function createAdminPhotographer(db: Db, actor: Actor, input: z.output<typeof photographerCreateSchema>) {
  return db.transaction(async (tx) => {
    const image = await resolveImage(tx, actor, input.image, null, "profile_image", "image");
    const owner = await resolveOwner(tx, actor, "photographer", { ownerEmail: input.ownerEmail, claimable: input.claimable, name: input.professionalName });
    await tx.insert(photographerProfiles).values({
      userId: owner.userId, professionalName: input.professionalName, country: input.country, city: input.city ?? null,
      portfolioUrl: input.portfolioUrl, profileImageFileId: image, visibility: input.visibility, claimable: input.claimable,
    });
    await audit(tx, {
      actorId: actor.userId, asStaff: true, action: "photographer.create", entityType: "photographer", entityId: owner.userId, reason: input.reason,
      details: { claimable: input.claimable, visibility: input.visibility, placeholder: owner.placeholder },
    });
    return { id: owner.userId };
  });
}

export async function updateAdminPhotographer(db: Db, actor: Actor, userId: string, input: z.output<typeof photographerUpdateSchema>) {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(photographerProfiles).where(eq(photographerProfiles.userId, userId)).for("update").limit(1);
    if (!current) throw new DomainError("not_found");
    if (current.archivedAt) throw new DomainError("wrong_state");
    const currentImage = current.profileImageFileId;
    const image = input.image === undefined ? currentImage : await resolveImage(tx, actor, input.image, currentImage, "profile_image", "image");
    const next = {
      professionalName: input.professionalName ?? current.professionalName,
      country: input.country ?? current.country,
      city: input.city !== undefined ? input.city : current.city,
      portfolioUrl: input.portfolioUrl ?? current.portfolioUrl,
      profileImageFileId: image,
      visibility: input.visibility ?? current.visibility,
      claimable: input.claimable ?? current.claimable,
    };
    const changed = changedKeys(current as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>);
    await tx.update(photographerProfiles).set(next).where(eq(photographerProfiles.userId, userId));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "photographer.update", entityType: "photographer", entityId: userId, reason: input.reason, details: { changed } });
  });
}

export async function createAdminBrand(db: Db, actor: Actor, input: z.output<typeof brandCreateSchema>) {
  return db.transaction(async (tx) => {
    const image = await resolveImage(tx, actor, input.image, null, "profile_image", "image");
    const owner = await resolveOwner(tx, actor, "brand", { ownerEmail: input.ownerEmail, claimable: input.claimable, name: input.companyName });
    await tx.insert(brandClientProfiles).values({
      userId: owner.userId, companyName: input.companyName, country: input.country, website: input.website,
      representativeName: input.representativeName, position: input.position, profileImageFileId: image,
      visibility: input.visibility, claimable: input.claimable,
    });
    await audit(tx, {
      actorId: actor.userId, asStaff: true, action: "brand.create", entityType: "brand", entityId: owner.userId, reason: input.reason,
      details: { claimable: input.claimable, visibility: input.visibility, placeholder: owner.placeholder },
    });
    return { id: owner.userId };
  });
}

export async function updateAdminBrand(db: Db, actor: Actor, userId: string, input: z.output<typeof brandUpdateSchema>) {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(brandClientProfiles).where(eq(brandClientProfiles.userId, userId)).for("update").limit(1);
    if (!current) throw new DomainError("not_found");
    if (current.archivedAt) throw new DomainError("wrong_state");
    const currentImage = current.profileImageFileId;
    const image = input.image === undefined ? currentImage : await resolveImage(tx, actor, input.image, currentImage, "profile_image", "image");
    const next = {
      companyName: input.companyName ?? current.companyName,
      country: input.country ?? current.country,
      website: input.website !== undefined ? input.website : current.website,
      representativeName: input.representativeName ?? current.representativeName,
      position: input.position ?? current.position,
      profileImageFileId: image,
      visibility: input.visibility ?? current.visibility,
      claimable: input.claimable ?? current.claimable,
    };
    const changed = changedKeys(current as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>);
    await tx.update(brandClientProfiles).set(next).where(eq(brandClientProfiles.userId, userId));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "brand.update", entityType: "brand", entityId: userId, reason: input.reason, details: { changed } });
  });
}

type PrivateFields = { legalName?: string | null; registrationNumber?: string | null; contactEmail?: string | null; contactPhone?: string | null };

function privateFieldsOf(input: z.output<typeof agencySchema>): PrivateFields {
  const fields: PrivateFields = {};
  if (input.legalName !== undefined) fields.legalName = input.legalName;
  if (input.registrationNumber !== undefined) fields.registrationNumber = input.registrationNumber;
  if (input.contactEmail !== undefined) fields.contactEmail = input.contactEmail;
  if (input.contactPhone !== undefined) fields.contactPhone = input.contactPhone;
  return fields;
}

export async function createAdminAgency(db: Db, actor: Actor, input: z.output<typeof agencySchema>) {
  return db.transaction(async (tx) => {
    const now = new Date();
    const offersOnStay = input.offersOnStay ?? false;
    const offersDirectBooking = input.offersDirectBooking ?? false;
    const bookingVerified = input.bookingVerified ?? false;
    const logo = await resolveImage(tx, actor, input.logo ?? [], null, "agency_logo", "logo");
    const { claimedAt, businessVerifiedAt } = resolveAgencyVerification({ claimedAt: null, businessVerifiedAt: null }, input, now);
    const [row] = await tx.insert(agencyProfiles).values({
      slug: uniqueSlug(input.name), name: input.name, kind: input.kind, country: input.country, city: input.city,
      description: input.description ?? "", markets: input.markets, website: input.website, instagram: input.instagram ?? null,
      logoFileId: logo, listed: input.listed, founderAffiliated: input.founderAffiliated,
      offersOnStay, offersDirectBooking, bookingModelVerifiedAt: bookingVerified ? now : null, claimedAt, businessVerifiedAt,
      claimable: input.claimable ?? false, archivedAt: input.archived ? now : null,
    }).returning({ id: agencyProfiles.id });
    const details = privateFieldsOf(input);
    if (Object.keys(details).length > 0) await tx.insert(agencyPrivate).values({ agencyId: row!.id, ...details });
    await audit(tx, {
      actorId: actor.userId, asStaff: true, action: "agency.create", entityType: "agency", entityId: row!.id, reason: input.reason,
      details: {
        claimed: Boolean(claimedAt), verifiedBusiness: Boolean(businessVerifiedAt), claimable: input.claimable ?? false, archived: Boolean(input.archived),
        offersOnStay, offersDirectBooking, bookingVerified,
      },
    });
    return { id: row!.id };
  });
}

export async function updateAdminAgency(db: Db, actor: Actor, id: string, input: z.output<typeof agencySchema>) {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(agencyProfiles).where(eq(agencyProfiles.id, id)).for("update").limit(1);
    if (!current) throw new DomainError("not_found");
    if (current.archivedAt && input.archived !== false) throw new DomainError("wrong_state");
    const now = new Date();
    const logo = input.logo === undefined ? current.logoFileId : await resolveImage(tx, actor, input.logo, current.logoFileId, "agency_logo", "logo");
    const { claimedAt, businessVerifiedAt } = resolveAgencyVerification(current, input, now);
    const archivedAt = input.archived === true ? (current.archivedAt ?? now) : input.archived === false ? null : current.archivedAt;
    const claimable = input.claimable ?? current.claimable;
    const offersOnStay = input.offersOnStay !== undefined ? input.offersOnStay : current.offersOnStay;
    const offersDirectBooking = input.offersDirectBooking !== undefined ? input.offersDirectBooking : current.offersDirectBooking;
    const nextBookingVerified = input.bookingVerified ?? (current.bookingModelVerifiedAt !== null);
    const bookingModelVerifiedAt = nextBookingVerified ? (current.bookingModelVerifiedAt ?? now) : null;
    await tx.update(agencyProfiles).set({
      name: input.name, kind: input.kind, country: input.country, city: input.city,
      description: input.description ?? "", markets: input.markets, website: input.website,
      instagram: input.instagram !== undefined ? input.instagram : current.instagram,
      logoFileId: logo, listed: input.listed, founderAffiliated: input.founderAffiliated,
      offersOnStay, offersDirectBooking, bookingModelVerifiedAt, claimedAt, businessVerifiedAt, claimable, archivedAt, updatedAt: now,
    }).where(eq(agencyProfiles.id, id));
    const details = privateFieldsOf(input);
    if (Object.keys(details).length > 0) {
      await tx.insert(agencyPrivate).values({ agencyId: id, ...details })
        .onConflictDoUpdate({ target: agencyPrivate.agencyId, set: details });
    }
    await audit(tx, {
      actorId: actor.userId, asStaff: true, action: "agency.correct", entityType: "agency", entityId: id, reason: input.reason,
      details: {
        listed: input.listed, founderAffiliated: input.founderAffiliated, bookingVerified: nextBookingVerified,
        offersOnStay, offersDirectBooking,
        claimed: Boolean(claimedAt), verifiedBusiness: Boolean(businessVerifiedAt), claimable, archived: Boolean(archivedAt),
      },
    });
  });
}

export async function archiveAdminModel(db: Db, actor: Actor, id: string, reason: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ archivedAt: modelProfiles.archivedAt }).from(modelProfiles).where(eq(modelProfiles.id, id)).for("update").limit(1);
    if (!row) throw new DomainError("not_found");
    if (row.archivedAt) throw new DomainError("wrong_state");
    await tx.update(modelProfiles).set({ archivedAt: new Date(), updatedAt: new Date() }).where(eq(modelProfiles.id, id));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "model.archive", entityType: "model", entityId: id, reason });
  });
}

export async function unarchiveAdminModel(db: Db, actor: Actor, id: string, reason: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ archivedAt: modelProfiles.archivedAt }).from(modelProfiles).where(eq(modelProfiles.id, id)).for("update").limit(1);
    if (!row) throw new DomainError("not_found");
    if (!row.archivedAt) throw new DomainError("wrong_state");
    await tx.update(modelProfiles).set({ archivedAt: null, updatedAt: new Date() }).where(eq(modelProfiles.id, id));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "model.unarchive", entityType: "model", entityId: id, reason });
  });
}

export async function archiveAdminPhotographer(db: Db, actor: Actor, userId: string, reason: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ archivedAt: photographerProfiles.archivedAt }).from(photographerProfiles).where(eq(photographerProfiles.userId, userId)).for("update").limit(1);
    if (!row) throw new DomainError("not_found");
    if (row.archivedAt) throw new DomainError("wrong_state");
    await tx.update(photographerProfiles).set({ archivedAt: new Date() }).where(eq(photographerProfiles.userId, userId));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "photographer.archive", entityType: "photographer", entityId: userId, reason });
  });
}

export async function unarchiveAdminPhotographer(db: Db, actor: Actor, userId: string, reason: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ archivedAt: photographerProfiles.archivedAt }).from(photographerProfiles).where(eq(photographerProfiles.userId, userId)).for("update").limit(1);
    if (!row) throw new DomainError("not_found");
    if (!row.archivedAt) throw new DomainError("wrong_state");
    await tx.update(photographerProfiles).set({ archivedAt: null }).where(eq(photographerProfiles.userId, userId));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "photographer.unarchive", entityType: "photographer", entityId: userId, reason });
  });
}

export async function archiveAdminBrand(db: Db, actor: Actor, userId: string, reason: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ archivedAt: brandClientProfiles.archivedAt }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, userId)).for("update").limit(1);
    if (!row) throw new DomainError("not_found");
    if (row.archivedAt) throw new DomainError("wrong_state");
    await tx.update(brandClientProfiles).set({ archivedAt: new Date() }).where(eq(brandClientProfiles.userId, userId));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "brand.archive", entityType: "brand", entityId: userId, reason });
  });
}

export async function unarchiveAdminBrand(db: Db, actor: Actor, userId: string, reason: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ archivedAt: brandClientProfiles.archivedAt }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, userId)).for("update").limit(1);
    if (!row) throw new DomainError("not_found");
    if (!row.archivedAt) throw new DomainError("wrong_state");
    await tx.update(brandClientProfiles).set({ archivedAt: null }).where(eq(brandClientProfiles.userId, userId));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "brand.unarchive", entityType: "brand", entityId: userId, reason });
  });
}

export async function archiveAdminAgency(db: Db, actor: Actor, id: string, reason: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ archivedAt: agencyProfiles.archivedAt }).from(agencyProfiles).where(eq(agencyProfiles.id, id)).for("update").limit(1);
    if (!row) throw new DomainError("not_found");
    if (row.archivedAt) throw new DomainError("wrong_state");
    await tx.update(agencyProfiles).set({ archivedAt: new Date(), updatedAt: new Date() }).where(eq(agencyProfiles.id, id));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "agency.archive", entityType: "agency", entityId: id, reason });
  });
}

export async function unarchiveAdminAgency(db: Db, actor: Actor, id: string, reason: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ archivedAt: agencyProfiles.archivedAt }).from(agencyProfiles).where(eq(agencyProfiles.id, id)).for("update").limit(1);
    if (!row) throw new DomainError("not_found");
    if (!row.archivedAt) throw new DomainError("wrong_state");
    await tx.update(agencyProfiles).set({ archivedAt: null, updatedAt: new Date() }).where(eq(agencyProfiles.id, id));
    await audit(tx, { actorId: actor.userId, asStaff: true, action: "agency.unarchive", entityType: "agency", entityId: id, reason });
  });
}

export async function adminModelDetail(db: Db, id: string) {
  const [row] = await db.select({ profile: modelProfiles, dateOfBirth: modelPrivate.dateOfBirth, ownerName: users.name, ownerEmail: users.email })
    .from(modelProfiles).innerJoin(users, eq(users.id, modelProfiles.userId))
    .leftJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id)).where(eq(modelProfiles.id, id)).limit(1);
  if (!row) return null;
  return {
    ...row.profile, dateOfBirth: row.dateOfBirth, ownerName: row.ownerName, ownerEmail: row.ownerEmail,
    archived: row.profile.archivedAt !== null, placeholder: isUnclaimedEmail(row.ownerEmail),
  };
}

export async function adminPhotographerDetail(db: Db, userId: string) {
  const [row] = await db.select({ profile: photographerProfiles, ownerName: users.name, ownerEmail: users.email })
    .from(photographerProfiles).innerJoin(users, eq(users.id, photographerProfiles.userId))
    .where(eq(photographerProfiles.userId, userId)).limit(1);
  if (!row) return null;
  return {
    ...row.profile, ownerName: row.ownerName, ownerEmail: row.ownerEmail,
    archived: row.profile.archivedAt !== null, placeholder: isUnclaimedEmail(row.ownerEmail),
  };
}

export async function adminBrandDetail(db: Db, userId: string) {
  const [row] = await db.select({ profile: brandClientProfiles, ownerName: users.name, ownerEmail: users.email })
    .from(brandClientProfiles).innerJoin(users, eq(users.id, brandClientProfiles.userId))
    .where(eq(brandClientProfiles.userId, userId)).limit(1);
  if (!row) return null;
  return {
    ...row.profile, ownerName: row.ownerName, ownerEmail: row.ownerEmail,
    archived: row.profile.archivedAt !== null, placeholder: isUnclaimedEmail(row.ownerEmail),
  };
}

export async function adminAgencyDetail(db: Db, id: string) {
  const [row] = await db.select({ agency: agencyProfiles, details: agencyPrivate }).from(agencyProfiles)
    .leftJoin(agencyPrivate, eq(agencyPrivate.agencyId, agencyProfiles.id)).where(eq(agencyProfiles.id, id)).limit(1);
  if (!row) return null;
  const people = await db.select({ userId: users.id, name: users.name, email: users.email, position: agencyRepresentatives.position })
    .from(agencyRepresentatives).innerJoin(users, eq(users.id, agencyRepresentatives.userId))
    .where(and(eq(agencyRepresentatives.agencyId, id), isNull(agencyRepresentatives.revokedAt)));
  return { ...row.agency, archived: row.agency.archivedAt !== null, details: row.details, people };
}

export const adminModelOperations = [
  op({
    method: "POST", path: "/admin/models", tag: "Administration", summary: "Create a model profile", auth: { staff: "users" }, output: dto.createdDto,
    input: modelCreateSchema, handler: ({ db, actor, input }) => createAdminModel(db, actor, input),
  }),
  op({
    method: "PATCH", path: "/admin/models/:id", tag: "Administration", summary: "Edit a model profile", auth: { staff: "users" }, output: dto.emptyDto,
    input: modelUpdateSchema, handler: async ({ db, actor, params, input }) => { await updateAdminModel(db, actor, params.id!, input); },
  }),
  op({
    method: "POST", path: "/admin/models/:id/archive", tag: "Administration", summary: "Archive a model profile", auth: { staff: "users" }, output: dto.emptyDto,
    input: archiveInput, handler: ({ db, actor, params, input }) => archiveAdminModel(db, actor, params.id!, input.reason),
  }),
  op({
    method: "POST", path: "/admin/models/:id/unarchive", tag: "Administration", summary: "Restore an archived model profile", auth: { staff: "users" }, output: dto.emptyDto,
    input: archiveInput, handler: ({ db, actor, params, input }) => unarchiveAdminModel(db, actor, params.id!, input.reason),
  }),
];

export const adminPhotographerOperations = [
  op({
    method: "POST", path: "/admin/photographers", tag: "Administration", summary: "Create a photographer profile", auth: { staff: "users" },
    output: dto.profileCreatedDto, input: photographerCreateSchema, handler: ({ db, actor, input }) => createAdminPhotographer(db, actor, input),
  }),
  op({
    method: "PATCH", path: "/admin/photographers/:userId", tag: "Administration", summary: "Edit a photographer profile", auth: { staff: "users" },
    output: dto.emptyDto, input: photographerUpdateSchema, handler: async ({ db, actor, params, input }) => { await updateAdminPhotographer(db, actor, params.userId!, input); },
  }),
  op({
    method: "POST", path: "/admin/photographers/:userId/archive", tag: "Administration", summary: "Archive a photographer profile", auth: { staff: "users" },
    output: dto.emptyDto, input: archiveInput, handler: ({ db, actor, params, input }) => archiveAdminPhotographer(db, actor, params.userId!, input.reason),
  }),
  op({
    method: "POST", path: "/admin/photographers/:userId/unarchive", tag: "Administration", summary: "Restore an archived photographer profile", auth: { staff: "users" },
    output: dto.emptyDto, input: archiveInput, handler: ({ db, actor, params, input }) => unarchiveAdminPhotographer(db, actor, params.userId!, input.reason),
  }),
];

export const adminBrandOperations = [
  op({
    method: "POST", path: "/admin/brands", tag: "Administration", summary: "Create a brand profile", auth: { staff: "users" },
    output: dto.profileCreatedDto, input: brandCreateSchema, handler: ({ db, actor, input }) => createAdminBrand(db, actor, input),
  }),
  op({
    method: "PATCH", path: "/admin/brands/:userId", tag: "Administration", summary: "Edit a brand profile", auth: { staff: "users" },
    output: dto.emptyDto, input: brandUpdateSchema, handler: async ({ db, actor, params, input }) => { await updateAdminBrand(db, actor, params.userId!, input); },
  }),
  op({
    method: "POST", path: "/admin/brands/:userId/archive", tag: "Administration", summary: "Archive a brand profile", auth: { staff: "users" },
    output: dto.emptyDto, input: archiveInput, handler: ({ db, actor, params, input }) => archiveAdminBrand(db, actor, params.userId!, input.reason),
  }),
  op({
    method: "POST", path: "/admin/brands/:userId/unarchive", tag: "Administration", summary: "Restore an archived brand profile", auth: { staff: "users" },
    output: dto.emptyDto, input: archiveInput, handler: ({ db, actor, params, input }) => unarchiveAdminBrand(db, actor, params.userId!, input.reason),
  }),
];

export const adminAgencyOperations = [
  op({
    method: "POST", path: "/admin/agencies", tag: "Administration", summary: "Add a directory listing", auth: { staff: "claims" }, output: dto.createdDto,
    input: agencySchema, handler: ({ db, actor, input }) => createAdminAgency(db, actor, input),
  }),
  op({
    method: "PATCH", path: "/admin/agencies/:id", tag: "Administration", summary: "Correct a directory listing", auth: { staff: "claims" }, output: dto.emptyDto,
    input: agencySchema, handler: async ({ db, actor, params, input }) => { await updateAdminAgency(db, actor, params.id!, input); },
  }),
  op({
    method: "POST", path: "/admin/agencies/:id/archive", tag: "Administration", summary: "Archive a directory listing", auth: { staff: "claims" }, output: dto.emptyDto,
    input: archiveInput, handler: ({ db, actor, params, input }) => archiveAdminAgency(db, actor, params.id!, input.reason),
  }),
  op({
    method: "POST", path: "/admin/agencies/:id/unarchive", tag: "Administration", summary: "Restore an archived directory listing", auth: { staff: "claims" }, output: dto.emptyDto,
    input: archiveInput, handler: ({ db, actor, params, input }) => unarchiveAdminAgency(db, actor, params.id!, input.reason),
  }),
];
