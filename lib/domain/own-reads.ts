import "server-only";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import { membershipsOf } from "./billing";
import { applicationEventsFor, myApplications } from "./applications";
import { wardsOf } from "./guardians";
import { myRelationships, relationshipEvidence } from "./relationships";
import { myReviews, reviewExtras, reviewsAbout, speaksForTarget, targetName, amendmentRequired, type ReviewRow } from "./reviews";

export const ownReadOperations = [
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
