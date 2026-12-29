import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, isNull, like, ne, notExists, or, sql, type SQL } from "drizzle-orm";
import type { Database, Db, Transaction } from "@/lib/db";
import {
  accounts, agencyClaims, agencyPrivate, agencyProfiles, agencyRepresentatives, agencyReviews, agencyViews, applicationEvents, applications, bookingRecords, brandClientProfiles, campaignRecords,
  blocks, dataRequests, files, freePasses, financialReportItems, financialReports, financialReportVersions, guardianApprovals, guardianRelationships, memberships, modelPrivate, modelProfiles, modelReviews,
  notifications, passkeys, photographerProfiles, photographerReviews, brandReviews, professionalRelationships, pushDevices, reviewAppeals, reviewDisputes, reviewResponses, savedAgencies, sessions, staffRoles, subscriptionRecords, supportCases, twoFactors,
  userRoles, users, verificationDocuments, verificationRecords, verifications,
} from "@/lib/db/schema";
import { getStorage } from "@/lib/files/storage";
import { memberText } from "@/lib/i18n/translate";
import { sendMail } from "@/lib/mail";
import type { Actor } from "@/lib/permissions/check";
import { loadActor } from "@/lib/permissions/load-actor";
import { cleanupUnclaimedCreatedAgency } from "./application-agencies";
import { moveApplication } from "./application-state";
import { audit } from "./audit";
import { ERASED_DOMAIN, isErased } from "./constants";
import { DomainError, type ErrorCode } from "./errors";
import { notify } from "./notify";
import { getReview, moveReview, REVIEW_TYPES } from "./reviews";
import { defaultSettings } from "./settings";

/*
 * Deleting an account on request.
 *
 * REMOVED: sessions, passwords, passkeys, two-factor records and open email links; the
 * private profile tables (date of birth, legal name); photographer and brand
 * profiles nobody else's records point to; answers, dates of birth and messages of applications; campaigns;
 * the contact details of the guardian; saved and viewed agencies;
 * notifications; support conversations; unfinished financial reports; and every
 * file, unless it is evidence in a case that is still open.
 *
 * REPLACED: name, email address, and the public fields of the model profile,
 * which is also hidden. The same for a photographer or brand profile that
 * others documented work with or reviewed. Free text the person wrote in records that stay
 * (relationships, claims, booking references, notes on deductions).
 *
 * KEPT, linked only to an account without a name:
 * - Reviews, replies, scores, decided disputes and the moderation history.
 *   Removing them would change the published reputation of others, and would
 *   let criticism, or a reply to it, disappear without a decision.
 * - Reviews by others about this person. They belong to their writers, and
 *   nobody can open them once the profile is hidden.
 * - Verified relationships, because each review depends on one.
 * - Submitted financial reports, their payments and their versions. Group
 *   figures were calculated from them, and the versions are append-only.
 * - Memberships, subscription records and the payment provider's customer
 *   number: tax and accounting law asks for invoices to stay traceable. Name
 *   and email at the payment provider itself have to be handled there.
 * - Sale documents, with the buyer's name on them, and the monthly files for
 *   НАП: accounting law asks for 10 years, and the database refuses changes.
 * - The audit log, file access log, guardian consents and accepted policies.
 *   They show that MAD. was allowed to do what it did. All are append-only or
 *   hold no contact details.
 * - The logo of an agency, which belongs to the agency.
 * - Data requests themselves, without what the person wrote in them.
 *
 * Which of these may be kept, and for how long, STILL NEEDS LEGAL REVIEW. No
 * retention period is set here, because none has been confirmed.
 */

const DAY = 86_400_000;

/** Everything that has to be settled before an account can be deleted. */
export async function erasureBlockers(db: Db, userId: string): Promise<ErrorCode[]> {
  const found: ErrorCode[] = [];
  const [staff] = await db.select({ role: staffRoles.role }).from(staffRoles).where(eq(staffRoles.userId, userId)).limit(1);
  if (staff) found.push("erase_staff");

  const wards = await db.select({ id: guardianRelationships.minorUserId }).from(guardianRelationships).where(and(eq(guardianRelationships.guardianUserId, userId), inArray(guardianRelationships.status, ["consented", "verified"])));
  for (const ward of wards) {
    if ((await loadActor(db, ward.id, defaultSettings()))?.isMinor) {
      found.push("erase_guardian");
      break;
    }
  }

  // A hosted checkout page stays open for up to a day, and could still start a subscription.
  const [running] = await db.select({ id: memberships.id }).from(memberships).leftJoin(subscriptionRecords, eq(subscriptionRecords.membershipId, memberships.id)).where(and(
    eq(memberships.userId, userId),
    or(
      and(inArray(memberships.status, ["active", "past_due"]), isNull(memberships.freePassId)),
      and(eq(memberships.status, "pending"), gt(memberships.updatedAt, new Date(Date.now() - DAY))),
      inArray(subscriptionRecords.stripeStatus, ["active", "trialing", "past_due", "unpaid", "paused"]),
    ),
  )).limit(1);
  if (running) found.push("erase_subscription");

  const reviewIds = await reviewsInvolving(db, userId);
  const involved = or(
    eq(reviewDisputes.openedBy, userId),
    reviewIds.agency.length ? inArray(reviewDisputes.agencyReviewId, reviewIds.agency) : undefined,
    reviewIds.model.length ? inArray(reviewDisputes.modelReviewId, reviewIds.model) : undefined,
    reviewIds.photographer.length ? inArray(reviewDisputes.photographerReviewId, reviewIds.photographer) : undefined,
    reviewIds.brand.length ? inArray(reviewDisputes.brandReviewId, reviewIds.brand) : undefined,
  );
  const [dispute] = await db.select({ id: reviewDisputes.id }).from(reviewDisputes).where(and(ne(reviewDisputes.status, "decided"), involved)).limit(1);
  const [appeal] = await db.select({ id: reviewAppeals.id }).from(reviewAppeals).innerJoin(reviewDisputes, eq(reviewDisputes.id, reviewAppeals.disputeId)).where(and(ne(reviewAppeals.status, "decided"), or(eq(reviewAppeals.openedBy, userId), involved))).limit(1);
  const [report] = await db.select({ id: financialReports.id }).from(financialReports).where(and(eq(financialReports.userId, userId), eq(financialReports.status, "disputed"))).limit(1);
  if (dispute ?? appeal ?? report) found.push("erase_case");
  return found;
}

/** Reviews the person wrote, and those about their own model profile. */
async function reviewsInvolving(db: Db, userId: string, lock = false): Promise<Record<"agency" | "model" | "photographer" | "brand", string[]>> {
  const agency = db.select({ id: agencyReviews.id }).from(agencyReviews).where(eq(agencyReviews.reviewerId, userId));
  const model = db.select({ id: modelReviews.id }).from(modelReviews)
    .where(or(eq(modelReviews.reviewerId, userId), inArray(modelReviews.modelId, db.select({ id: modelProfiles.id }).from(modelProfiles).where(eq(modelProfiles.userId, userId)))));
  const photographer = db.select({ id: photographerReviews.id }).from(photographerReviews).where(or(eq(photographerReviews.reviewerId, userId), eq(photographerReviews.photographerId, userId)));
  const brand = db.select({ id: brandReviews.id }).from(brandReviews).where(or(eq(brandReviews.reviewerId, userId), eq(brandReviews.brandId, userId)));
  if (lock) {
    const [a, m, p, b] = await Promise.all([agency.for("update"), model.for("update"), photographer.for("update"), brand.for("update")]);
    return { agency: a.map((row) => row.id), model: m.map((row) => row.id), photographer: p.map((row) => row.id), brand: b.map((row) => row.id) };
  }
  const [a, m, p, b] = await Promise.all([agency, model, photographer, brand]);
  return { agency: a.map((row) => row.id), model: m.map((row) => row.id), photographer: p.map((row) => row.id), brand: b.map((row) => row.id) };
}

export async function eraseAccount(db: Database, staff: Actor, request: { requesterId: string; resolution: string; lock: (tx: Transaction) => Promise<typeof dataRequests.$inferSelect> }) {
  const now = new Date();
  const removed = memberText("erased.text");
  const closed = memberText("erased.closed");
  const done = await db.transaction(async (tx) => {
    const row = await request.lock(tx);
    if (row.kind !== "deletion") throw new DomainError("wrong_state");
    const { userId } = row;
    // Locking the account and its reviews stops a new dispute or membership from slipping in meanwhile.
    const [person] = await tx.select().from(users).where(eq(users.id, userId)).for("update").limit(1);
    if (!person || isErased(person.email)) throw new DomainError("wrong_state");
    const involved = await reviewsInvolving(tx, userId, true);
    const [blocker] = await erasureBlockers(tx, userId);
    if (blocker) throw new DomainError(blocker);
    const by = { actorId: staff.userId, asStaff: true };

    // Sign-in comes first, so nobody can act in the account any more.
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(accounts).where(eq(accounts.userId, userId));
    await tx.delete(twoFactors).where(eq(twoFactors.userId, userId));
    await tx.delete(passkeys).where(eq(passkeys.userId, userId));
    await tx.delete(verifications).where(or(eq(verifications.identifier, person.email), eq(verifications.value, userId), sql`position(${person.email} in ${verifications.value}) > 0`, sql`position(${userId} in ${verifications.value}) > 0`));

    // Unfinished work cannot be finished without its author. Finished work stays.
    for (const type of REVIEW_TYPES) {
      for (const id of involved[type]) {
        const review = await getReview(tx, type, id);
        if (review && review.reviewerId === userId && ["awaiting_guardian", "submitted"].includes(review.status)) await moveReview(tx, review, "withdrawn", { ...by, action: "withdraw", message: closed });
      }
    }
    await tx.update(reviewResponses).set({ status: "rejected", reason: closed, decidedBy: staff.userId, decidedAt: now }).where(and(eq(reviewResponses.authorId, userId), eq(reviewResponses.status, "in_moderation")));
    await tx.update(professionalRelationships).set({ description: removed, reason: null }).where(eq(professionalRelationships.userId, userId));
    await tx.update(professionalRelationships).set({ status: "rejected", reason: closed, decidedBy: staff.userId, decidedAt: now })
      .where(and(eq(professionalRelationships.userId, userId), inArray(professionalRelationships.status, ["awaiting_guardian", "pending", "info_requested"])));
    await closeReports(tx, userId, staff.userId, { removed, closed, now });

    // Applications keep their role, dates and outcome; answers are cleared later. Clean up created agencies before files are chosen.
    for (const application of await tx.select().from(applications).where(and(eq(applications.userId, userId), inArray(applications.status, ["draft", "awaiting_guardian", "submitted", "under_review", "info_requested"])))) {
      await moveApplication(tx, application, "withdrawn", by);
      await cleanupUnclaimedCreatedAgency(tx, { id: application.id, userId: application.userId, answers: application.answers }, {
        actorId: staff.userId, asStaff: true, reason: "account erased",
      });
    }

    // Which files can go has to be known before the records that point to them change.
    const held = await filesInOpenCases(tx, userId);
    const guardianLinks = await tx.select({ id: guardianRelationships.id }).from(guardianRelationships).where(eq(guardianRelationships.minorUserId, userId));
    const deleted = await tombstone(tx, [...(await filesOf(tx, userId)), ...(await guardianDocuments(tx, guardianLinks.map((link) => link.id)))].filter((id) => !held.includes(id)), now);

    // Profiles.
    const [profile] = await tx.select({ id: modelProfiles.id }).from(modelProfiles).where(eq(modelProfiles.userId, userId)).limit(1);
    if (profile) {
      await tx.delete(modelPrivate).where(eq(modelPrivate.modelProfileId, profile.id));
      await tx.delete(campaignRecords).where(eq(campaignRecords.modelId, profile.id));
      await tx.update(modelProfiles).set({
        slug: `former-${randomUUID()}`, professionalName: memberText("erased.name"), country: "ZZ", city: null, showCity: false, bio: "", experience: "", portfolioUrl: null, instagramUrl: null,
        motherAgencyId: null, profileImageFileId: null, visibility: "private", claimable: false, updatedAt: now,
      }).where(eq(modelProfiles.id, profile.id));
    }
    await removeWorkProfiles(tx, userId, removed);
    await leaveAgencies(tx, userId, { removed, closed, now, staffId: staff.userId });

    const mine = await tx.update(applications).set({ answers: {}, dateOfBirth: null, profileImageFileId: null, decisionReason: null, updatedAt: now }).where(eq(applications.userId, userId)).returning({ id: applications.id });
    if (mine.length) await tx.update(applicationEvents).set({ message: null, internalNote: null }).where(inArray(applicationEvents.applicationId, mine.map((item) => item.id)));
    await tx.update(verificationRecords).set({ reason: null }).where(eq(verificationRecords.userId, userId));
    await tx.update(freePasses).set({ recipient: null }).where(eq(freePasses.claimedBy, userId));

    // As a young member: the guardian's details are no longer needed. As a guardian of someone now grown up: neither are these.
    await tx.update(guardianApprovals).set({ note: null }).where(inArray(guardianApprovals.guardianRelationshipId, sql`(select id from guardian_relationships where minor_user_id = ${userId} or guardian_user_id = ${userId})`));
    await tx.update(guardianApprovals).set({ status: "declined", decidedAt: now }).where(and(eq(guardianApprovals.status, "pending"), inArray(guardianApprovals.guardianRelationshipId, sql`(select id from guardian_relationships where minor_user_id = ${userId})`)));
    const links = or(eq(guardianRelationships.minorUserId, userId), eq(guardianRelationships.guardianUserId, userId));
    await tx.update(guardianRelationships).set({ guardianName: removed, guardianEmail: neutralAddress(), relationship: removed, inviteTokenHash: null }).where(links);
    await tx.update(guardianRelationships).set({ status: "withdrawn", withdrawnAt: now }).where(and(links, inArray(guardianRelationships.status, ["invited", "consented", "verified"])));

    // Private lists and conversations.
    await tx.delete(blocks).where(or(eq(blocks.userId, userId), eq(blocks.subjectId, userId)));
    await tx.delete(pushDevices).where(eq(pushDevices.userId, userId));
    await tx.delete(savedAgencies).where(eq(savedAgencies.userId, userId));
    await tx.delete(agencyViews).where(eq(agencyViews.userId, userId));
    await tx.delete(notifications).where(eq(notifications.userId, userId));
    await tx.delete(supportCases).where(eq(supportCases.userId, userId));

    // The account itself stays as an empty shell, because kept records point to it.
    await tx.update(userRoles).set({ revokedAt: now }).where(and(eq(userRoles.userId, userId), isNull(userRoles.revokedAt)));
    await tx.update(users).set({ name: memberText("erased.name"), email: neutralAddress(), emailVerified: false, image: null, twoFactorEnabled: false, timeZone: "UTC", suspendedAt: now, updatedAt: now }).where(eq(users.id, userId));

    await tx.update(dataRequests).set({ details: null }).where(eq(dataRequests.userId, userId));
    await tx.update(dataRequests).set({ status: "closed", resolution: closed, handledBy: staff.userId, closedAt: now }).where(and(eq(dataRequests.userId, userId), ne(dataRequests.status, "closed"), ne(dataRequests.id, row.id)));
    await tx.update(dataRequests).set({ status: "closed", resolution: request.resolution, handledBy: staff.userId, closedAt: now }).where(eq(dataRequests.id, row.id));
    await audit(tx, { ...by, action: "account.erase", entityType: "user", entityId: userId, details: { request: row.id, filesDeleted: deleted.length, filesHeld: held.length } });
    return { userId, email: person.email, name: person.name, storageKeys: deleted, held: held.length };
  });

  await removeFromStorage(done.storageKeys);
  if (request.requesterId !== done.userId) await notify(db, { userId: request.requesterId, type: "data_request_closed", href: "/app/settings/privacy" });
  else await sendMail({ to: done.email, name: done.name, subject: memberText("erased.mailSubject"), body: memberText("erased.mailBody") });
  return { filesDeleted: done.storageKeys.length, filesHeld: done.held };
}

const neutralAddress = () => `former-${randomUUID()}@${ERASED_DOMAIN}`;

/** Reviews and relationships of others point to these profiles. Where there are any, an empty hidden profile stays. */
async function removeWorkProfiles(tx: Transaction, userId: string, removed: string) {
  const name = memberText("erased.name");
  const hidden = { country: "ZZ", profileImageFileId: null, visibility: "private" as const, publicListing: false, claimable: false };
  const kept = async (relationship: SQL, review: SQL) => Boolean((await tx.execute<{ kept: boolean }>(sql`select exists (${relationship}) or exists (${review}) as kept`))[0]?.kept);

  if (await kept(sql`select 1 from professional_relationships where target_photographer_id = ${userId}`, sql`select 1 from photographer_reviews where photographer_id = ${userId}`)) {
    await tx.update(photographerProfiles).set({ ...hidden, professionalName: name, city: null, portfolioUrl: "" }).where(eq(photographerProfiles.userId, userId));
  } else await tx.delete(photographerProfiles).where(eq(photographerProfiles.userId, userId));

  if (await kept(sql`select 1 from professional_relationships where target_brand_id = ${userId}`, sql`select 1 from brand_reviews where brand_id = ${userId}`)) {
    await tx.update(brandClientProfiles).set({ ...hidden, companyName: name, website: null, representativeName: removed, position: removed }).where(eq(brandClientProfiles.userId, userId));
  } else await tx.delete(brandClientProfiles).where(eq(brandClientProfiles.userId, userId));
}

async function closeReports(tx: Transaction, userId: string, staffId: string, text: { removed: string; closed: string; now: Date }) {
  // Drafts nobody else has seen. One that was sent before has a version, which cannot be removed.
  await tx.delete(financialReports).where(and(eq(financialReports.userId, userId), eq(financialReports.status, "draft"), notExists(tx.select({ id: financialReportVersions.id }).from(financialReportVersions).where(eq(financialReportVersions.reportId, financialReports.id)))));
  await tx.update(financialReports).set({ status: "rejected", reason: text.closed, decidedBy: staffId, decidedAt: text.now, updatedAt: text.now })
    .where(and(eq(financialReports.userId, userId), inArray(financialReports.status, ["draft", "awaiting_guardian", "submitted", "under_review", "amended"])));
  await tx.update(financialReports).set({ disputeStatement: null }).where(eq(financialReports.userId, userId));
  await tx.update(financialReportItems).set({ note: null }).where(inArray(financialReportItems.reportId, tx.select({ id: financialReports.id }).from(financialReports).where(eq(financialReports.userId, userId))));
  await tx.delete(bookingRecords).where(and(eq(bookingRecords.userId, userId), notExists(tx.select({ id: financialReports.id }).from(financialReports).where(eq(financialReports.bookingId, bookingRecords.id)))));
  await tx.update(bookingRecords).set({ reference: text.removed }).where(eq(bookingRecords.userId, userId));
}

async function leaveAgencies(tx: Transaction, userId: string, text: { removed: string; closed: string; now: Date; staffId: string }) {
  await tx.update(agencyClaims).set({ position: text.removed, statement: text.removed }).where(eq(agencyClaims.userId, userId));
  await tx.update(agencyClaims).set({ status: "rejected", reason: text.closed, decidedBy: text.staffId, decidedAt: text.now }).where(and(eq(agencyClaims.userId, userId), eq(agencyClaims.status, "pending")));
  const left = await tx.update(agencyRepresentatives).set({ revokedAt: text.now, position: null }).where(and(eq(agencyRepresentatives.userId, userId), isNull(agencyRepresentatives.revokedAt))).returning({ agencyId: agencyRepresentatives.agencyId });
  for (const { agencyId } of left) {
    const [other] = await tx.select({ id: agencyRepresentatives.userId }).from(agencyRepresentatives).where(and(eq(agencyRepresentatives.agencyId, agencyId), isNull(agencyRepresentatives.revokedAt))).limit(1);
    if (other) continue;
    // Nobody speaks for the agency now. The listing stays, shown as unclaimed, so that it can be claimed again.
    await tx.update(agencyProfiles).set({ claimedAt: null, businessVerifiedAt: null, updatedAt: text.now }).where(eq(agencyProfiles.id, agencyId));
    await tx.update(agencyPrivate).set({ contactEmail: null, contactPhone: null }).where(eq(agencyPrivate.agencyId, agencyId));
    await audit(tx, { actorId: text.staffId, asStaff: true, action: "agency.unclaim", entityType: "agency", entityId: agencyId });
  }
}

// --- Files ------------------------------------------------------------------

/** The person's uploads, without logos an agency still uses. */
async function filesOf(db: Db, userId: string): Promise<string[]> {
  const rows = await db.select({ id: files.id }).from(files).where(and(
    eq(files.ownerId, userId), isNull(files.deletedAt),
    notExists(db.select({ id: agencyProfiles.id }).from(agencyProfiles).where(and(eq(agencyProfiles.logoFileId, files.id), isNull(agencyProfiles.archivedAt)))),
  ));
  return rows.map((row) => row.id);
}

async function guardianDocuments(db: Db, relationshipIds: string[]): Promise<string[]> {
  if (relationshipIds.length === 0) return [];
  const rows = await db.select({ id: files.id }).from(verificationDocuments).innerJoin(files, eq(files.id, verificationDocuments.fileId)).where(and(inArray(verificationDocuments.guardianRelationshipId, relationshipIds), isNull(files.deletedAt)));
  return rows.map((row) => row.id);
}

/** Evidence stays while a dispute, an appeal or an abuse report about the same review is undecided. */
async function filesInOpenCases(db: Db, userId: string): Promise<string[]> {
  const rows = await db.execute<{ id: string }>(sql`
    select distinct f.id from files f
    join review_evidence e on e.file_id = f.id
    left join review_disputes own_dispute on own_dispute.id = e.dispute_id
    left join review_appeals own_appeal on own_appeal.id = e.appeal_id
    left join review_disputes appealed on appealed.id = own_appeal.dispute_id
    left join agency_reviews ar on ar.relationship_id = e.relationship_id or ar.id in (e.agency_review_id, own_dispute.agency_review_id, appealed.agency_review_id)
    left join model_reviews mr on mr.relationship_id = e.relationship_id or mr.id in (e.model_review_id, own_dispute.model_review_id, appealed.model_review_id)
    left join photographer_reviews pr on pr.relationship_id = e.relationship_id or pr.id in (e.photographer_review_id, own_dispute.photographer_review_id, appealed.photographer_review_id)
    left join brand_reviews br on br.relationship_id = e.relationship_id or br.id in (e.brand_review_id, own_dispute.brand_review_id, appealed.brand_review_id)
    where f.owner_id = ${userId} and f.deleted_at is null and (
      exists (select 1 from review_disputes d left join review_appeals a on a.dispute_id = d.id
        where (d.agency_review_id = ar.id or d.model_review_id = mr.id or d.photographer_review_id = pr.id or d.brand_review_id = br.id) and (d.status <> 'decided' or a.status <> 'decided'))
      or exists (select 1 from abuse_reports r where r.status <> 'closed'
        and ((r.subject_type = 'agency_review' and r.subject_id = ar.id::text) or (r.subject_type = 'model_review' and r.subject_id = mr.id::text)
          or (r.subject_type = 'photographer_review' and r.subject_id = pr.id::text) or (r.subject_type = 'brand_review' and r.subject_id = br.id::text)))
    )`);
  return rows.map((row) => row.id);
}

/** Destroys each file's own key with the record, so its contents are unreadable even before storage is cleared. */
async function tombstone(tx: Transaction, ids: string[], now: Date): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx.update(files).set({ deletedAt: now, originalName: "deleted", sha256: "", wrappedKey: "" }).where(and(inArray(files.id, ids), isNull(files.deletedAt))).returning({ storageKey: files.storageKey });
  return rows.map((row) => row.storageKey);
}

async function removeFromStorage(storageKeys: string[]): Promise<void> {
  const results = await Promise.allSettled(storageKeys.map((key) => getStorage().remove(key)));
  const failed = results.filter((result) => result.status === "rejected").length;
  if (failed) console.error(`[erasure] ${failed} files could not be removed from storage. Their keys are destroyed.`);
}

/** Run daily: evidence that had to wait for an open case goes once that case is decided. */
export async function cleanErasedFiles(db: Database): Promise<number> {
  const owners = await db.selectDistinct({ id: users.id }).from(users).innerJoin(files, eq(files.ownerId, users.id)).where(and(like(users.email, `%@${ERASED_DOMAIN}`), isNull(files.deletedAt)));
  let total = 0;
  for (const { id } of owners) {
    const keys = await db.transaction(async (tx) => {
      const held = await filesInOpenCases(tx, id);
      const gone = await tombstone(tx, (await filesOf(tx, id)).filter((file) => !held.includes(file)), new Date());
      if (gone.length) await audit(tx, { actorId: null, action: "account.erase_files", entityType: "user", entityId: id, details: { filesDeleted: gone.length } });
      return gone;
    });
    await removeFromStorage(keys);
    total += keys.length;
  }
  return total;
}
