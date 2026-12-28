import "server-only";
import { and, eq } from "drizzle-orm";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import type { Db } from "@/lib/db";
import { guardianApprovals, guardianRelationships, professionalRelationships, users } from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import { managedAgencies } from "./agencies";
import { isUnder18 } from "./age";
import { membershipsOf } from "./billing";
import { ownBrandProfile } from "./brands";
import { applicationEventsFor, attachedFiles, myApplications } from "./applications";
import { DomainError } from "./errors";
import { wardsOf } from "./guardians";
import { ownProfile } from "./models";
import { ownPhotographerProfile } from "./photographers";
import { myRelationships, relationshipEvidence, reviewTarget } from "./relationships";
import { loadReport } from "./reports";
import { getReview, myReviews, REVIEW_TYPES, reviewExtras, reviewsAbout, speaksForTarget, targetName, amendmentRequired, type ReviewRow } from "./reviews";

const listing = (row: { visibility: "private" | "members"; publicListing: boolean; archivedAt: Date | null; profileImageFileId: string | null }) => ({
  visibility: row.visibility, publicListing: row.publicListing, archived: row.archivedAt !== null, imageFileId: row.profileImageFileId,
});

async function myProfile(db: Db, actor: Actor) {
  const [model, photographer, brand, agencies] = await Promise.all([ownProfile(db, actor), ownPhotographerProfile(db, actor), ownBrandProfile(db, actor), managedAgencies(db, actor)]);
  return {
    model: model && {
      ...model.profile, ...listing(model.profile),
      campaigns: model.campaigns.map(({ campaign, brand: name }) => ({ ...campaign, brand: name })),
    },
    photographer: photographer && { ...photographer, ...listing(photographer) },
    brand: brand && { ...brand, ...listing(brand) },
    agencies: agencies.map((agency) => ({ ...agency, businessVerified: agency.businessVerifiedAt !== null, archived: agency.archivedAt !== null })),
  };
}

async function guardianApproval(db: Db, actor: Actor, id: string) {
  const [row] = await db.select({ approval: guardianApprovals, minorUserId: guardianRelationships.minorUserId, wardName: users.name }).from(guardianApprovals)
    .innerJoin(guardianRelationships, eq(guardianRelationships.id, guardianApprovals.guardianRelationshipId))
    .innerJoin(users, eq(users.id, guardianRelationships.minorUserId))
    .where(and(eq(guardianApprovals.id, id), eq(guardianRelationships.guardianUserId, actor.userId), eq(guardianRelationships.status, "verified"))).limit(1);
  if (!row || !(await isUnder18(db, row.minorUserId))) throw new DomainError("not_found");
  const { subject, subjectId } = row.approval;
  const nothing = { work: null, review: null, report: null };
  const base = { id, subject, status: row.approval.status, createdAt: row.approval.createdAt, wardName: row.wardName, ...nothing };

  if (subject === "financial_report") return { ...base, report: (await loadReport(db, subjectId))?.data ?? null };
  if (subject === "relationship") {
    const [work] = await db.select().from(professionalRelationships).where(eq(professionalRelationships.id, subjectId)).limit(1);
    if (!work) return base;
    const type = work.targetAgencyId ? "agency" : work.targetModelId ? "model" : work.targetPhotographerId ? "photographer" : "brand";
    const targetId = (work.targetAgencyId ?? work.targetModelId ?? work.targetPhotographerId ?? work.targetBrandId)!;
    const [about, files] = await Promise.all([reviewTarget(db, type, targetId), relationshipEvidence(db, [work.id])]);
    return { ...base, work: { ...work, targetName: about?.name ?? "", files } };
  }
  const review = (await Promise.all(REVIEW_TYPES.map((type) => getReview(db, type, subjectId)))).find((item) => item !== null);
  if (!review) return base;
  const [extras, name, files] = await Promise.all([reviewExtras(db, review), targetName(db, review), relationshipEvidence(db, [review.relationshipId])]);
  return { ...base, review: { type: review.type, targetName: name, title: review.title, body: review.body, scores: extras.scores, answers: extras.answers, files } };
}

export const ownReadOperations = [
  op({
    method: "GET", path: "/me/profile", tag: "Profiles", summary: "Your own profiles and the agencies you represent, as you can edit them", auth: "user", output: dto.myProfileDto,
    handler: ({ db, actor }) => myProfile(db, actor),
  }),
  op({
    method: "GET", path: "/me/applications/:id", tag: "Applications", summary: "One of your applications, with the answers and files you have given so far", auth: "user", output: dto.myApplicationDto,
    handler: async ({ db, actor, params }) => {
      const row = (await myApplications(db, actor.userId)).find((item) => item.id === params.id);
      if (!row) throw new DomainError("not_found");
      return { ...row, files: await attachedFiles(db, row.id) };
    },
  }),
  op({
    method: "GET", path: "/guardian/approvals/:id", tag: "Guardians", summary: "What a young member in your care wants to send, in full", auth: "user", output: dto.guardianApprovalDto,
    handler: ({ db, actor, params }) => guardianApproval(db, actor, params.id!),
  }),
  op({
    method: "GET", path: "/me/applications", tag: "Applications", summary: "Your applications and what has happened to each", auth: "user", output: dto.myApplicationListDto,
    handler: async ({ db, actor }) => ({
      rows: await Promise.all((await myApplications(db, actor.userId)).map(async (row) => ({
        ...row,
        events: (await applicationEventsFor(db, row.id)).map((event) => ({ status: event.toStatus, message: event.message, at: event.createdAt })),
      }))),
    }),
  }),
  op({
    method: "GET", path: "/me/relationships", tag: "Reviews", summary: "The work you have added, which a review can follow", auth: "user", output: dto.myRelationshipListDto,
    handler: async ({ db, actor }) => {
      const rows = await myRelationships(db, actor.userId);
      const evidence = await relationshipEvidence(db, rows.map((row) => row.id));
      return { rows: rows.map((row) => ({ ...row, files: evidence.filter((file) => file.relationshipId === row.id) })) };
    },
  }),
  op({
    method: "GET", path: "/me/reviews", tag: "Reviews", summary: "Reviews you wrote, and those about you once they passed moderation", auth: "user", output: dto.myReviewsDto,
    handler: async ({ db, actor }) => {
      const wardModels = (await wardsOf(db, actor.userId)).filter((ward) => ward.relationship.status === "verified" && ward.profile).map((ward) => ward.profile!.id);
      const [written, about] = await Promise.all([myReviews(db, actor.userId), reviewsAbout(db, actor, wardModels)]);
      const basics = async (review: ReviewRow) => {
        const [extras, name] = await Promise.all([reviewExtras(db, review), targetName(db, review)]);
        return {
          extras,
          shared: {
            id: review.id, type: review.type, targetName: name, status: review.status, title: review.title, body: review.body,
            scores: extras.scores, answers: extras.answers, createdAt: review.createdAt, replyDeadline: review.replyDeadline,
          },
        };
      };
      return {
        written: await Promise.all(written.map(async (review) => {
          const { extras, shared } = await basics(review);
          const note = extras.events.filter((event) => event.message).at(-1)?.message ?? null;
          return {
            ...shared,
            message: ["rejected", "restricted", "removed"].includes(review.status) ? note : null,
            reply: extras.responses.find((response) => response.status === "published")?.body ?? null,
            caseId: extras.disputes[0]?.id ?? null,
            amendmentRequired: await amendmentRequired(db, review),
          };
        })),
        about: await Promise.all(about.map(async (review) => {
          const { extras, shared } = await basics(review);
          const reply = extras.responses[0];
          return {
            ...shared,
            voice: await speaksForTarget(db, actor, review),
            yourReply: reply ? { body: reply.body, status: reply.status, reason: reply.reason } : null,
            caseId: extras.disputes[0]?.id ?? null,
            openDispute: extras.disputes.some((dispute) => dispute.status !== "decided"),
          };
        })),
      };
    },
  }),
  op({
    method: "GET", path: "/me/memberships", tag: "Membership", summary: "Your memberships", auth: "user", output: dto.myMembershipListDto,
    handler: async ({ db, actor }) => ({ rows: await membershipsOf(db, actor.userId) }),
  }),
  op({
    method: "GET", path: "/guardian/wards", tag: "Guardians", summary: "The young members in your care, their consents and what waits for your approval", auth: "user", output: dto.wardListDto,
    handler: async ({ db, actor }) => ({
      rows: (await wardsOf(db, actor.userId)).map((ward) => ({
        relationshipId: ward.relationship.id, userId: ward.relationship.minorUserId, name: ward.name, status: ward.relationship.status,
        visibility: ward.profile?.visibility ?? null, consents: ward.consents,
        history: ward.history.map((item) => ({ type: item.type, granted: item.granted, at: item.createdAt })),
        approvals: ward.approvals.map((item) => ({ id: item.id, subject: item.subject, subjectId: item.subjectId, status: item.status, createdAt: item.createdAt })),
        roles: ward.roles, applications: ward.applications, memberships: ward.memberships,
      })),
    }),
  }),
];
