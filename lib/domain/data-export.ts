import "server-only";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "@/lib/db";
import {
  abuseReports, accounts, agencyClaims, agencyProfiles, agencyReviewAnswers, agencyRepresentatives, agencyReviews, agencyViews, applicationEvents, applications, bookingRecords, brandAssociations, brandClientProfiles, brandReviews,
  campaignRecords, consentRecords, dataRequests, files, freePasses, financialReportItems, financialReports, financialTransactions, guardianConsents, guardianRelationships, memberships, modelPrivate,
  modelProfiles, modelReviews, moderationEvents, notifications, photographerProfiles, photographerReviews, professionalRelationships, pushDevices, storePurchases, relationshipContracts, reviewAppeals, reviewDisputes, reviewResponses, reviewScores, sales, savedAgencies,
  sessions, supportCases, supportMessages, userRoles, users,
} from "@/lib/db/schema";
import { memberText, notificationText } from "@/lib/i18n/translate";
import { blocksOf } from "./blocks";
import { isNotificationType } from "./account";
import type { ReviewStatus } from "./constants";

/**
 * Everything MAD. holds about one person, for them to keep.
 *
 * Every column is named here on purpose. Whole rows are never copied, so a new
 * column stays out until someone decides that it belongs. Left out:
 * - internal notes, automatic moderation signals, and who on staff decided;
 * - who wrote a review about the person, and anything else about other people,
 *   including the guardian's contact details and the names of models reviewed;
 * - storage details of files, payment provider ids, and sign-in secrets.
 */
export async function buildExport(db: Db, userId: string, options: { forGuardian: boolean }) {
  const [person] = await db.select({
    name: users.name, email: users.email, emailConfirmed: users.emailVerified, timeZone: users.timeZone, twoFactorSignIn: users.twoFactorEnabled, createdAt: users.createdAt,
  }).from(users).where(eq(users.id, userId)).limit(1);
  const [profile] = await db.select({
    id: modelProfiles.id, professionalName: modelProfiles.professionalName, dateOfBirth: modelPrivate.dateOfBirth, legalName: modelPrivate.legalName, country: modelProfiles.country, city: modelProfiles.city,
    showCity: modelProfiles.showCity, bio: modelProfiles.bio, experience: modelProfiles.experience, portfolioUrl: modelProfiles.portfolioUrl, instagramUrl: modelProfiles.instagramUrl,
    visibility: modelProfiles.visibility, profileImageFileId: modelProfiles.profileImageFileId, createdAt: modelProfiles.createdAt, updatedAt: modelProfiles.updatedAt,
  }).from(modelProfiles).leftJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id)).where(eq(modelProfiles.userId, userId)).limit(1);

  const [roles, paid, forms, photographer, brand, agencies, claims, relationships, saved, viewed, policies, guardianship, notices, cases, requests, abuse, uploads, devices] = await Promise.all([
    db.select({ role: userRoles.role, grantedAt: userRoles.grantedAt, endedAt: userRoles.revokedAt }).from(userRoles).where(eq(userRoles.userId, userId)),
    db.select({ product: memberships.product, status: memberships.status, periodEnds: memberships.currentPeriodEnd, endsAtPeriodEnd: memberships.cancelAtPeriodEnd, createdAt: memberships.createdAt }).from(memberships).where(eq(memberships.userId, userId)),
    db.select({ id: applications.id, role: applications.role, status: applications.status, dateOfBirth: applications.dateOfBirth, answers: applications.answers, profileImageFileId: applications.profileImageFileId, submittedAt: applications.submittedAt, decidedAt: applications.decidedAt, decisionReason: applications.decisionReason, createdAt: applications.createdAt }).from(applications).where(eq(applications.userId, userId)),
    db.select({ professionalName: photographerProfiles.professionalName, country: photographerProfiles.country, city: photographerProfiles.city, portfolioUrl: photographerProfiles.portfolioUrl, profileImageFileId: photographerProfiles.profileImageFileId, createdAt: photographerProfiles.createdAt }).from(photographerProfiles).where(eq(photographerProfiles.userId, userId)),
    db.select({ companyName: brandClientProfiles.companyName, country: brandClientProfiles.country, website: brandClientProfiles.website, representativeName: brandClientProfiles.representativeName, position: brandClientProfiles.position, profileImageFileId: brandClientProfiles.profileImageFileId, createdAt: brandClientProfiles.createdAt }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, userId)),
    db.select({ agency: agencyProfiles.name, position: agencyRepresentatives.position, verifiedAt: agencyRepresentatives.verifiedAt, endedAt: agencyRepresentatives.revokedAt }).from(agencyRepresentatives).innerJoin(agencyProfiles, eq(agencyProfiles.id, agencyRepresentatives.agencyId)).where(eq(agencyRepresentatives.userId, userId)),
    db.select({ agency: agencyProfiles.name, position: agencyClaims.position, statement: agencyClaims.statement, status: agencyClaims.status, reason: agencyClaims.reason, decidedAt: agencyClaims.decidedAt, createdAt: agencyClaims.createdAt }).from(agencyClaims).innerJoin(agencyProfiles, eq(agencyProfiles.id, agencyClaims.agencyId)).where(eq(agencyClaims.userId, userId)),
    db.select({ as: professionalRelationships.role, agency: agencyProfiles.name, model: modelProfiles.professionalName, photographer: photographerProfiles.professionalName, brand: brandClientProfiles.companyName, kind: professionalRelationships.kind, startedOn: professionalRelationships.startedOn, endedOn: professionalRelationships.endedOn, description: professionalRelationships.description, status: professionalRelationships.status, reason: professionalRelationships.reason, earningsAmount: relationshipContracts.earningsAmount, earningsCurrency: relationshipContracts.earningsCurrency, agencyPercent: relationshipContracts.agencyPercent, modelPercent: relationshipContracts.modelPercent, expenseFairness: relationshipContracts.expenseFairness, websiteCharged: relationshipContracts.websiteCharged, createdAt: professionalRelationships.createdAt })
      .from(professionalRelationships).leftJoin(agencyProfiles, eq(agencyProfiles.id, professionalRelationships.targetAgencyId))
      .leftJoin(modelProfiles, eq(modelProfiles.id, professionalRelationships.targetModelId)).leftJoin(photographerProfiles, eq(photographerProfiles.userId, professionalRelationships.targetPhotographerId))
      .leftJoin(brandClientProfiles, eq(brandClientProfiles.userId, professionalRelationships.targetBrandId))
      .leftJoin(relationshipContracts, eq(relationshipContracts.relationshipId, professionalRelationships.id)).where(eq(professionalRelationships.userId, userId)),
    db.select({ agency: agencyProfiles.name, savedAt: savedAgencies.createdAt }).from(savedAgencies).innerJoin(agencyProfiles, eq(agencyProfiles.id, savedAgencies.agencyId)).where(eq(savedAgencies.userId, userId)),
    db.select({ agency: agencyProfiles.name, viewedAt: agencyViews.viewedAt }).from(agencyViews).innerJoin(agencyProfiles, eq(agencyProfiles.id, agencyViews.agencyId)).where(eq(agencyViews.userId, userId)).orderBy(desc(agencyViews.viewedAt)),
    db.select({ policy: consentRecords.policySlug, version: consentRecords.policyVersion, accepted: consentRecords.granted, at: consentRecords.createdAt }).from(consentRecords).where(eq(consentRecords.userId, userId)).orderBy(asc(consentRecords.createdAt)),
    db.select({ id: guardianRelationships.id, minorUserId: guardianRelationships.minorUserId, relationship: guardianRelationships.relationship, status: guardianRelationships.status, consentedAt: guardianRelationships.consentedAt, verifiedAt: guardianRelationships.verifiedAt, withdrawnAt: guardianRelationships.withdrawnAt })
      .from(guardianRelationships).where(or(eq(guardianRelationships.minorUserId, userId), eq(guardianRelationships.guardianUserId, userId))),
    db.select({ type: notifications.type, createdAt: notifications.createdAt, readAt: notifications.readAt }).from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)),
    db.select({ id: supportCases.id, topic: supportCases.topic, subject: supportCases.subject, status: supportCases.status, createdAt: supportCases.createdAt }).from(supportCases).where(eq(supportCases.userId, userId)),
    db.select({ kind: dataRequests.kind, details: dataRequests.details, status: dataRequests.status, answer: dataRequests.resolution, createdAt: dataRequests.createdAt, closedAt: dataRequests.closedAt }).from(dataRequests).where(eq(dataRequests.userId, userId)),
    db.select({ about: abuseReports.subjectType, category: abuseReports.category, text: abuseReports.body, status: abuseReports.status, createdAt: abuseReports.createdAt }).from(abuseReports).where(eq(abuseReports.reporterId, userId)),
    db.select({ name: files.originalName, purpose: files.purpose, type: files.contentType, bytes: files.size, uploadedAt: files.createdAt }).from(files).where(and(eq(files.ownerId, userId), isNull(files.deletedAt))),
    // Where a young member signs in from is theirs, so it is left out of the guardian's copy.
    options.forGuardian ? [] : db.select({ device: sessions.userAgent, address: sessions.ipAddress, signedInAt: sessions.createdAt }).from(sessions).where(eq(sessions.userId, userId)),
  ]);

  const events = forms.length
    ? await db.select({ applicationId: applicationEvents.applicationId, status: applicationEvents.toStatus, message: applicationEvents.message, at: applicationEvents.createdAt }).from(applicationEvents).where(inArray(applicationEvents.applicationId, forms.map((row) => row.id))).orderBy(asc(applicationEvents.createdAt))
    : [];
  const consents = guardianship.length
    ? await db.select({ relationshipId: guardianConsents.guardianRelationshipId, consent: guardianConsents.type, granted: guardianConsents.granted, at: guardianConsents.createdAt }).from(guardianConsents).where(inArray(guardianConsents.guardianRelationshipId, guardianship.map((row) => row.id))).orderBy(asc(guardianConsents.createdAt))
    : [];
  const messages = cases.length
    ? await db.select({ caseId: supportMessages.caseId, fromStaff: supportMessages.fromStaff, text: supportMessages.body, at: supportMessages.createdAt }).from(supportMessages).where(inArray(supportMessages.caseId, cases.map((row) => row.id))).orderBy(asc(supportMessages.createdAt))
    : [];

  return {
    about: memberText("export.about"),
    createdAt: new Date(),
    // Only the kind of sign-in, such as "credential" or "google". Never tokens or the password hash.
    account: { ...person, signInWith: (await db.select({ provider: accounts.providerId }).from(accounts).where(eq(accounts.userId, userId))).map((row) => row.provider), roles },
    memberships: paid,
    saleDocuments: await db.select({ number: sales.documentNumber, name: sales.buyerName, amountInCents: sales.amount, paidAt: sales.paidAt }).from(sales).where(eq(sales.userId, userId)).orderBy(asc(sales.paidAt)),
    freeInvitations: await db.select({ madeOutTo: freePasses.recipient, months: freePasses.months, acceptedAt: freePasses.claimedAt, startedAt: freePasses.activatedAt, withdrawnAt: freePasses.revokedAt }).from(freePasses).where(eq(freePasses.claimedBy, userId)),
    applications: forms.map(({ id, answers, ...row }) => ({ ...row, answers: withoutGuardian(answers), history: events.filter((event) => event.applicationId === id).map(({ applicationId: _, ...event }) => event) })),
    profile: {
      model: profile ? { ...without(profile, "id"), campaigns: await campaignsOf(db, profile.id) } : null,
      photographer: photographer[0] ?? null, brandOrClient: brand[0] ?? null, agenciesRepresented: agencies, agencyClaims: claims,
    },
    professionalRelationships: relationships,
    reviewsWritten: await reviewsWritten(db, userId),
    repliesWritten: await db.select({ text: reviewResponses.body, status: reviewResponses.status, reason: reviewResponses.reason, createdAt: reviewResponses.createdAt }).from(reviewResponses).where(eq(reviewResponses.authorId, userId)),
    reviewsAboutYou: await reviewsAboutYou(db, userId, profile?.id ?? null),
    disputesOpened: await db.select({ reason: reviewDisputes.reason, statement: reviewDisputes.statement, status: reviewDisputes.status, outcome: reviewDisputes.outcome, rationale: reviewDisputes.rationale, createdAt: reviewDisputes.createdAt, decidedAt: reviewDisputes.decidedAt }).from(reviewDisputes).where(eq(reviewDisputes.openedBy, userId)),
    appealsOpened: await db.select({ grounds: reviewAppeals.grounds, status: reviewAppeals.status, outcome: reviewAppeals.outcome, rationale: reviewAppeals.rationale, createdAt: reviewAppeals.createdAt, decidedAt: reviewAppeals.decidedAt }).from(reviewAppeals).where(eq(reviewAppeals.openedBy, userId)),
    financialReports: await reportsOf(db, userId),
    consents: {
      policies,
      guardian: guardianship.map(({ id, minorUserId, ...row }) => ({ as: minorUserId === userId ? ("young member" as const) : ("guardian" as const), ...row, history: consents.filter((item) => item.relationshipId === id).map(({ relationshipId: _, ...item }) => item) })),
    },
    savedAgencies: saved,
    blockedAccounts: (await blocksOf(db, userId)).filter((row) => !row.forWard).map((row) => ({ name: row.name, type: row.type, blockedAt: row.blockedAt })),
    phonesForNotifications: await db.select({ platform: pushDevices.platform, addedAt: pushDevices.createdAt }).from(pushDevices).where(eq(pushDevices.userId, userId)),
    appStorePurchases: await db.select({ store: storePurchases.store, product: storePurchases.product, status: storePurchases.status, expires: storePurchases.expiresAt, createdAt: storePurchases.createdAt }).from(storePurchases).where(eq(storePurchases.userId, userId)),
    recentlyViewedAgencies: viewed,
    notifications: notices.map(({ type, ...row }) => ({ text: isNotificationType(type) ? notificationText(type) : memberText("notifications.unknown"), ...row })),
    supportCases: cases.map(({ id, ...row }) => ({ ...row, messages: messages.filter((item) => item.caseId === id).map((item) => ({ from: item.fromStaff ? ("support" as const) : ("you" as const), text: item.text, at: item.at })) })),
    dataRequests: requests,
    contentReported: abuse,
    files: uploads,
    signIns: devices,
  };
}
export type DataExport = Awaited<ReturnType<typeof buildExport>>;

function without<T extends object, K extends keyof T>(row: T, key: K): Omit<T, K> {
  const { [key]: _, ...rest } = row;
  return rest;
}

/** Drafts can still hold what a young applicant typed about their guardian. */
const withoutGuardian = (answers: Record<string, unknown>) => Object.fromEntries(Object.entries(answers).filter(([key]) => key !== "guardianName" && key !== "guardianEmail"));

const campaignsOf = (db: Db, modelId: string) =>
  db.select({ title: campaignRecords.title, brand: brandAssociations.brandName, category: campaignRecords.category, year: campaignRecords.year, status: campaignRecords.status, reason: campaignRecords.reason, createdAt: campaignRecords.createdAt })
    .from(campaignRecords).leftJoin(brandAssociations, eq(brandAssociations.campaignId, campaignRecords.id)).where(eq(campaignRecords.modelId, modelId));

async function reviewsWritten(db: Db, userId: string) {
  const columns = { title: "", text: "", status: "", version: "", submittedAt: "", publishedAt: "" } as const;
  void columns;
  const agency = await db.select({ id: agencyReviews.id, agency: agencyProfiles.name, title: agencyReviews.title, text: agencyReviews.body, status: agencyReviews.status, version: agencyReviews.version, submittedAt: agencyReviews.submittedAt, publishedAt: agencyReviews.publishedAt })
    .from(agencyReviews).innerJoin(agencyProfiles, eq(agencyProfiles.id, agencyReviews.agencyId)).where(eq(agencyReviews.reviewerId, userId));
  const model = await db.select({ id: modelReviews.id, title: modelReviews.title, text: modelReviews.body, status: modelReviews.status, version: modelReviews.version, submittedAt: modelReviews.submittedAt, publishedAt: modelReviews.publishedAt }).from(modelReviews).where(eq(modelReviews.reviewerId, userId));
  const photographer = await db.select({ id: photographerReviews.id, photographer: photographerProfiles.professionalName, title: photographerReviews.title, text: photographerReviews.body, status: photographerReviews.status, version: photographerReviews.version, submittedAt: photographerReviews.submittedAt, publishedAt: photographerReviews.publishedAt })
    .from(photographerReviews).innerJoin(photographerProfiles, eq(photographerProfiles.userId, photographerReviews.photographerId)).where(eq(photographerReviews.reviewerId, userId));
  const brand = await db.select({ id: brandReviews.id, brand: brandClientProfiles.companyName, title: brandReviews.title, text: brandReviews.body, status: brandReviews.status, version: brandReviews.version, submittedAt: brandReviews.submittedAt, publishedAt: brandReviews.publishedAt })
    .from(brandReviews).innerJoin(brandClientProfiles, eq(brandClientProfiles.userId, brandReviews.brandId)).where(eq(brandReviews.reviewerId, userId));
  const ids = [...agency, ...model, ...photographer, ...brand].map((row) => row.id);
  if (ids.length === 0) return [];
  const [scores, answers, events] = await Promise.all([
    scoresOf(db, ids),
    agency.length ? db.select({ reviewId: agencyReviewAnswers.agencyReviewId, question: agencyReviewAnswers.question, answer: agencyReviewAnswers.answer }).from(agencyReviewAnswers).where(inArray(agencyReviewAnswers.agencyReviewId, agency.map((row) => row.id))) : Promise.resolve([]),
    db.select({
      agencyReviewId: moderationEvents.agencyReviewId, modelReviewId: moderationEvents.modelReviewId,
      photographerReviewId: moderationEvents.photographerReviewId, brandReviewId: moderationEvents.brandReviewId,
      status: moderationEvents.toStatus, message: moderationEvents.message, previous: moderationEvents.previous, at: moderationEvents.createdAt,
    }).from(moderationEvents).where(or(
      inArray(moderationEvents.agencyReviewId, ids), inArray(moderationEvents.modelReviewId, ids),
      inArray(moderationEvents.photographerReviewId, ids), inArray(moderationEvents.brandReviewId, ids),
    )).orderBy(asc(moderationEvents.createdAt)),
  ]);
  const complete = <T extends { id: string }>(about: "agency" | "model" | "photographer" | "brand", row: T) => ({
    about, ...without(row, "id"), scores: scores.get(row.id) ?? {},
    answers: (answers as Array<{ reviewId: string; question: string; answer: boolean }>).filter((item) => item.reviewId === row.id).map(({ question, answer }) => ({ question, answer })),
    history: events.filter((event) => (event.agencyReviewId ?? event.modelReviewId ?? event.photographerReviewId ?? event.brandReviewId) === row.id).map(({ status, message, previous, at }) => ({ status, message, earlierText: previous, at })),
  });
  return [...agency.map((row) => complete("agency", row)), ...model.map((row) => complete("model", row)), ...photographer.map((row) => complete("photographer", row)), ...brand.map((row) => complete("brand", row))];
}

async function scoresOf(db: Db, ids: string[]): Promise<Map<string, Record<string, number>>> {
  const rows = await db.select({
    agencyReviewId: reviewScores.agencyReviewId, modelReviewId: reviewScores.modelReviewId,
    photographerReviewId: reviewScores.photographerReviewId, brandReviewId: reviewScores.brandReviewId,
    dimension: reviewScores.dimension, score: reviewScores.score,
  }).from(reviewScores).where(or(
    inArray(reviewScores.agencyReviewId, ids), inArray(reviewScores.modelReviewId, ids),
    inArray(reviewScores.photographerReviewId, ids), inArray(reviewScores.brandReviewId, ids),
  ));
  const result = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const id = (row.agencyReviewId ?? row.modelReviewId ?? row.photographerReviewId ?? row.brandReviewId)!;
    result.set(id, { ...result.get(id), [row.dimension]: row.score });
  }
  return result;
}

/** From the moment a review has passed moderation, as on the reviews page. The writer is described by account type only. */
const SHOWN_TO_SUBJECT: ReviewStatus[] = ["right_of_reply", "published", "disputed", "restricted", "removed"];
async function reviewsAboutYou(db: Db, userId: string, modelId: string | null) {
  const [model, photographer, brand] = await Promise.all([
    modelId ? db.select({ id: modelReviews.id, writtenBy: modelReviews.reviewerRole, title: modelReviews.title, text: modelReviews.body, status: modelReviews.status, publishedAt: modelReviews.publishedAt })
      .from(modelReviews).where(and(eq(modelReviews.modelId, modelId), inArray(modelReviews.status, SHOWN_TO_SUBJECT))) : [],
    db.select({ id: photographerReviews.id, writtenBy: photographerReviews.reviewerRole, title: photographerReviews.title, text: photographerReviews.body, status: photographerReviews.status, publishedAt: photographerReviews.publishedAt })
      .from(photographerReviews).where(and(eq(photographerReviews.photographerId, userId), inArray(photographerReviews.status, SHOWN_TO_SUBJECT))),
    db.select({ id: brandReviews.id, writtenBy: brandReviews.reviewerRole, title: brandReviews.title, text: brandReviews.body, status: brandReviews.status, publishedAt: brandReviews.publishedAt })
      .from(brandReviews).where(and(eq(brandReviews.brandId, userId), inArray(brandReviews.status, SHOWN_TO_SUBJECT))),
  ]);
  const all = [...model, ...photographer, ...brand];
  if (all.length === 0) return [];
  const scores = await scoresOf(db, all.map((row) => row.id));
  return all.map((row) => ({ ...without(row, "id"), scores: scores.get(row.id) ?? {} }));
}

async function reportsOf(db: Db, userId: string) {
  const rows = await db.select({
    id: financialReports.id, agency: agencyProfiles.name, reference: bookingRecords.reference, category: bookingRecords.category, country: bookingRecords.country, city: bookingRecords.city, startsOn: bookingRecords.startsOn, endsOn: bookingRecords.endsOn,
    currency: financialReports.currency, gross: financialReports.grossAmount, invoiceStatus: financialReports.invoiceStatus, invoiced: financialReports.invoicedAmount, invoicedOn: financialReports.invoicedOn, received: financialReports.receivedAmount, receivedOn: financialReports.receivedOn,
    outstanding: financialReports.outstandingAmount, dueOn: financialReports.dueOn, deductions: financialReports.deductionsAmount, net: financialReports.netAmount, status: financialReports.status, version: financialReports.version, reason: financialReports.reason,
    disputeStatement: financialReports.disputeStatement, submittedAt: financialReports.submittedAt, decidedAt: financialReports.decidedAt, createdAt: financialReports.createdAt,
  }).from(financialReports).innerJoin(bookingRecords, eq(bookingRecords.id, financialReports.bookingId)).leftJoin(agencyProfiles, eq(agencyProfiles.id, bookingRecords.agencyId)).where(eq(financialReports.userId, userId));
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [items, payments] = await Promise.all([
    db.select({ reportId: financialReportItems.reportId, category: financialReportItems.category, amount: financialReportItems.amount, responsible: financialReportItems.responsibleParty, note: financialReportItems.note }).from(financialReportItems).where(inArray(financialReportItems.reportId, ids)),
    db.select({ reportId: financialTransactions.reportId, amount: financialTransactions.amount, receivedOn: financialTransactions.receivedOn }).from(financialTransactions).where(inArray(financialTransactions.reportId, ids)),
  ]);
  const of = <T extends { reportId: string }>(list: T[], id: string) => list.filter((item) => item.reportId === id).map((item) => without(item, "reportId"));
  return rows.map((row) => ({ ...without(row, "id"), deductionItems: of(items, row.id), payments: of(payments, row.id) }));
}
