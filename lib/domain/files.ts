import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, not, or, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import { choice, uuid } from "@/lib/api/fields";
import type { Db } from "@/lib/db";
import {
  agencyProfiles, brandClientProfiles, campaignRecords, fileAccessLog, files, financialEvidence, guardianRelationships, modelPrivate, modelProfiles,
  photographerProfiles, reviewEvidence, userRoles, users,
} from "@/lib/db/schema";
import { decryptFile, encryptFile, fileLink } from "@/lib/files/crypto";
import { cleanUpload, MAX_FILE_BYTES } from "@/lib/files/inspect";
import { getStorage } from "@/lib/files/storage";
import { can, canStaff, type Actor, type StaffArea } from "@/lib/permissions/check";
import { isUnder18, knownMinor } from "./age";
import { audit } from "./audit";
import { ADULT_AGE, FILE_PURPOSES, IMAGE_PURPOSES, type FilePurpose } from "./constants";
import { ageOn, today } from "./dates";
import { DomainError, invalidField } from "./errors";
import type { Settings } from "./settings";

type FileRow = typeof files.$inferSelect;

/** Which staff areas may open each kind of file. Nobody else on staff can. */
const STAFF_ACCESS: Record<FilePurpose, StaffArea[]> = {
  identity: ["applications", "verification"],
  business: ["applications", "verification"],
  professional_proof: ["applications", "verification"],
  guardian: ["verification"],
  claim: ["claims"],
  relationship: ["relationships", "moderation", "cases"],
  review: ["moderation"],
  dispute: ["cases"],
  financial: ["reports"],
  campaign: ["relationships"],
  agency_logo: ["claims", "applications"],
  profile_image: ["applications", "moderation", "users"],
};

export async function storeFile(db: Db, ownerId: string, purpose: FilePurpose, name: string, raw: Buffer) {
  const { data, kind } = await cleanUpload(raw, IMAGE_PURPOSES.includes(purpose));
  const storageKey = `${purpose}/${randomUUID()}`;
  const { sealed, wrappedKey, keyId } = encryptFile(data, storageKey);
  await getStorage().put(storageKey, sealed);
  const safeName = name.replace(/[\p{C}/\\:*?"<>|]/gu, "_").replace(/\.[^.]*$/, "").slice(0, 100) || "file";
  const [row] = await db.insert(files).values({
    ownerId, purpose, originalName: `${safeName}.${kind.extension}`, contentType: kind.type, size: data.length,
    sha256: createHash("sha256").update(data).digest("hex"), storageKey, keyId, wrappedKey,
  }).returning();
  return row!;
}

/** Confirms files belong to the member and were uploaded for this purpose. */
export async function ownFiles(db: Db, ownerId: string, ids: string[], purpose: FilePurpose, field = "files"): Promise<FileRow[]> {
  if (ids.length === 0) return [];
  const rows = await db.select().from(files)
    .where(and(inArray(files.id, ids), eq(files.ownerId, ownerId), eq(files.purpose, purpose), isNull(files.deletedAt)));
  if (rows.length !== new Set(ids).size) throw invalidField(field, "bad_file");
  return rows;
}

/** Why this person may open the file, or null. */
async function accessBasis(db: Db, actor: Actor, file: FileRow): Promise<string | null> {
  if (file.ownerId === actor.userId) return "owner";
  const [guardian] = await db.select({ id: guardianRelationships.id }).from(guardianRelationships).where(and(
    eq(guardianRelationships.guardianUserId, actor.userId), eq(guardianRelationships.minorUserId, file.ownerId),
    inArray(guardianRelationships.status, ["consented", "verified"]),
  )).limit(1);
  if (guardian && (await isUnder18(db, file.ownerId))) return "guardian";
  const area = STAFF_ACCESS[file.purpose].find((name) => canStaff(actor, name));
  return area && !(await isStaffConflict(db, actor, file.id)) ? `staff:${area}` : null;
}

/**
 * Staff who also represent an agency, or are a model, must not open evidence in
 * a case about themselves: it would show them who reviewed them.
 */
async function isStaffConflict(db: Db, actor: Actor, fileId: string): Promise<boolean> {
  if (actor.agencyIds.length === 0 && !actor.modelProfileId) return false;
  const rows = await db.execute<{ agencies: Array<string | null>; model: string | null; people: Array<string | null> }>(sql`
    select array[r.agency_id, r.target_agency_id, ar.agency_id, ar.reviewer_agency_id, mr.reviewer_agency_id, pr.reviewer_agency_id, br.reviewer_agency_id]::text[] as agencies,
      coalesce(r.target_model_id, mr.model_id)::text as model, array[r.target_photographer_id, r.target_brand_id]::text[] as people
    from review_evidence e
    left join review_appeals a on a.id = e.appeal_id
    left join review_disputes d on d.id = coalesce(e.dispute_id, a.dispute_id)
    left join agency_reviews ar on ar.id = coalesce(e.agency_review_id, d.agency_review_id)
    left join model_reviews mr on mr.id = coalesce(e.model_review_id, d.model_review_id)
    left join photographer_reviews pr on pr.id = coalesce(e.photographer_review_id, d.photographer_review_id)
    left join brand_reviews br on br.id = coalesce(e.brand_review_id, d.brand_review_id)
    left join professional_relationships r on r.id = e.relationship_id
    where e.file_id = ${fileId}
    union all
    select array[b.agency_id]::text[], null, array[]::text[] from financial_evidence f join financial_reports p on p.id = f.report_id join booking_records b on b.id = p.booking_id where f.file_id = ${fileId}`);
  return rows.some((row) => (actor.modelProfileId !== null && row.model === actor.modelProfileId) || row.agencies.some((id) => id !== null && actor.agencyIds.includes(id)) || row.people.some((id) => id === actor.userId));
}

export async function readFile(db: Db, file: FileRow): Promise<Buffer> {
  return decryptFile(await getStorage().get(file.storageKey), file);
}

/** Every attempt is logged, including refused ones. */
export async function openFile(db: Db, actor: Actor, fileId: string): Promise<{ file: FileRow; data: Buffer }> {
  const [file] = await db.select().from(files).where(and(eq(files.id, fileId), isNull(files.deletedAt))).limit(1);
  if (!file) throw new DomainError("not_found");
  const basis = await accessBasis(db, actor, file);
  await db.insert(fileAccessLog).values({ fileId, userId: actor.userId, allowed: basis !== null, basis: basis ?? "refused" });
  // "Not found" rather than "forbidden": the answer must not confirm that a file exists.
  if (!basis) throw new DomainError("not_found");
  return { file, data: await readFile(db, file) };
}

/** Logos and profile images are public when their profile is in the public directory. Minors and members who opted out stay member-only. */
export async function openImage(db: Db, actor: Actor | null, settings: Settings, fileId: string): Promise<{ file: FileRow; data: Buffer; isPublic: boolean } | null> {
  const [file] = await db.select().from(files).where(and(eq(files.id, fileId), inArray(files.purpose, [...IMAGE_PURPOSES]), isNull(files.deletedAt))).limit(1);
  if (!file) return null;
  if (file.purpose === "agency_logo") {
    const [agency] = await db.select({ id: agencyProfiles.id }).from(agencyProfiles).where(and(eq(agencyProfiles.logoFileId, fileId), eq(agencyProfiles.listed, true))).limit(1);
    if (agency) return { file, data: await readFile(db, file), isPublic: true };
  } else {
    const [model] = await db.select({ id: modelProfiles.id, dateOfBirth: modelPrivate.dateOfBirth, publicListing: modelProfiles.publicListing }).from(modelProfiles)
      .innerJoin(users, eq(users.id, modelProfiles.userId))
      .leftJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id))
      .where(and(eq(modelProfiles.profileImageFileId, fileId), eq(modelProfiles.visibility, "members"), isNull(users.suspendedAt))).limit(1);
    if (model) {
      const adult = model.dateOfBirth !== null && ageOn(model.dateOfBirth, today()) >= ADULT_AGE;
      // Public only for adults who stay in the public directory. Everyone else is for members who can browse models.
      if (adult && model.publicListing) return { file, data: await readFile(db, file), isPublic: true };
      if (can(actor, "browse_models", settings)) return { file, data: await readFile(db, file), isPublic: false };
    } else {
      const [photographer] = await db.select({ publicListing: photographerProfiles.publicListing }).from(photographerProfiles)
        .innerJoin(users, eq(users.id, photographerProfiles.userId))
        .where(and(
          eq(photographerProfiles.profileImageFileId, fileId), eq(photographerProfiles.visibility, "members"), isNull(users.suspendedAt),
          sql`exists (select 1 from ${userRoles} ur where ur.user_id = ${photographerProfiles.userId} and ur.role = 'photographer' and ur.revoked_at is null)`,
          not(knownMinor(photographerProfiles.userId)),
        )).limit(1);
      if (photographer?.publicListing) return { file, data: await readFile(db, file), isPublic: true };
      if (photographer && can(actor, "browse_photographers", settings)) return { file, data: await readFile(db, file), isPublic: false };
      const [brand] = await db.select({ publicListing: brandClientProfiles.publicListing }).from(brandClientProfiles)
        .innerJoin(users, eq(users.id, brandClientProfiles.userId))
        .where(and(
          eq(brandClientProfiles.profileImageFileId, fileId), eq(brandClientProfiles.visibility, "members"), isNull(users.suspendedAt),
          sql`exists (select 1 from ${userRoles} ur where ur.user_id = ${brandClientProfiles.userId} and ur.role = 'brand_client' and ur.revoked_at is null)`,
          not(knownMinor(brandClientProfiles.userId)),
        )).limit(1);
      if (brand?.publicListing) return { file, data: await readFile(db, file), isPublic: true };
      if (brand && can(actor, "browse_brands", settings)) return { file, data: await readFile(db, file), isPublic: false };
    }
  }
  if (actor && (await accessBasis(db, actor, file))) return { file, data: await readFile(db, file), isPublic: false };
  return null;
}

async function isLinked(db: Db, fileId: string): Promise<boolean> {
  const [review] = await db.select({ id: reviewEvidence.id }).from(reviewEvidence).where(eq(reviewEvidence.fileId, fileId)).limit(1);
  const [finance] = await db.select({ id: financialEvidence.id }).from(financialEvidence).where(eq(financialEvidence.fileId, fileId)).limit(1);
  const [campaign] = await db.select({ id: campaignRecords.id }).from(campaignRecords).where(or(eq(campaignRecords.evidenceFileId, fileId))).limit(1);
  return Boolean(review ?? finance ?? campaign);
}

export async function deleteFile(db: Db, file: FileRow, by: string, reason: string): Promise<void> {
  await db.update(files).set({ deletedAt: new Date(), originalName: "deleted" }).where(eq(files.id, file.id));
  await audit(db, { actorId: by, action: "file.delete", entityType: "file", entityId: file.id, reason });
  await getStorage().remove(file.storageKey);
}

export const fileOperations = [
  op({
    method: "POST", path: "/files", tag: "Files", summary: "Upload one private file (multipart: file, purpose)", auth: "user", output: dto.fileDto, multipart: true,
    limit: { max: 60, windowSeconds: 3600 },
    handler: async ({ db, actor, request }) => {
      const form = await request.formData().catch(() => null);
      const upload = form?.get("file");
      const purpose = choice(FILE_PURPOSES).safeParse(form?.get("purpose"));
      if (!(upload instanceof File) || !purpose.success) throw new DomainError("invalid");
      if (upload.size > MAX_FILE_BYTES) throw new DomainError("file_size");
      const row = await storeFile(db, actor.userId, purpose.data, upload.name, Buffer.from(await upload.arrayBuffer()));
      return { id: row.id, name: row.originalName, size: row.size };
    },
  }),
  op({
    method: "POST", path: "/files/:id/link", tag: "Files", summary: "Create a link to a private file that works for 60 seconds", auth: "user", output: dto.fileLinkDto,
    input: z.object({}),
    handler: async ({ db, actor, params }) => {
      const id = uuid.parse(params.id);
      const [file] = await db.select().from(files).where(and(eq(files.id, id), isNull(files.deletedAt))).limit(1);
      if (!file || !(await accessBasis(db, actor, file))) throw new DomainError("not_found");
      return { url: fileLink(id, actor.userId) };
    },
  }),
  op({
    method: "DELETE", path: "/files/:id", tag: "Files", summary: "Delete an upload that is not attached to anything yet", auth: "user", output: dto.emptyDto,
    input: z.object({}),
    handler: async ({ db, actor, params }) => {
      const [file] = await db.select().from(files).where(and(eq(files.id, params.id!), eq(files.ownerId, actor.userId), isNull(files.deletedAt))).limit(1);
      if (!file) throw new DomainError("not_found");
      if (await isLinked(db, file.id)) throw new DomainError("wrong_state");
      await deleteFile(db, file, actor.userId, "removed by owner before use");
    },
  }),
];
