import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { AGENCY_DIMENSIONS, MODEL_DIMENSIONS } from "@/lib/domain/constants";
import * as e from "./enums";
import { users } from "./accounts";
import { agencyProfiles, modelProfiles } from "./profiles";
import { files } from "./platform";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();
const quoted = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(", "));

export const professionalRelationships = pgTable("professional_relationships", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id),
  role: e.memberRole("role").notNull(),
  /** Set when the member acts for an agency. */
  agencyId: uuid("agency_id").references(() => agencyProfiles.id),
  targetAgencyId: uuid("target_agency_id").references(() => agencyProfiles.id),
  targetModelId: uuid("target_model_id").references(() => modelProfiles.id),
  kind: e.relationshipKind("kind").notNull(),
  startedOn: date("started_on", { mode: "string" }).notNull(),
  endedOn: date("ended_on", { mode: "string" }),
  description: text("description").notNull(),
  status: e.decisionStatus("status").notNull().default("pending"),
  reason: text("reason"),
  decidedBy: text("decided_by").references(() => users.id),
  decidedAt: at("decided_at"),
  archivedAt: at("archived_at"),
  createdAt: createdAt(),
}, (t) => [
  check("relationship_one_target", sql`num_nonnulls(${t.targetAgencyId}, ${t.targetModelId}) = 1`),
  check("relationship_direction", sql`
    (${t.targetAgencyId} is not null and ${t.role} in ('represented_model', 'mother_agency'))
    or (${t.targetModelId} is not null and ${t.role} in ('mother_agency', 'local_agency', 'photographer', 'brand_client'))`),
  check("relationship_not_own_agency", sql`${t.agencyId} is null or ${t.targetAgencyId} is null or ${t.agencyId} <> ${t.targetAgencyId}`),
  index("relationships_user_idx").on(t.userId, t.status),
  index("relationships_status_idx").on(t.status, t.createdAt),
]);

export const agencyReviews = pgTable("agency_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewerId: text("reviewer_id").notNull().references(() => users.id),
  reviewerRole: e.memberRole("reviewer_role").notNull(),
  reviewerAgencyId: uuid("reviewer_agency_id").references(() => agencyProfiles.id),
  agencyId: uuid("agency_id").notNull().references(() => agencyProfiles.id),
  relationshipId: uuid("relationship_id").notNull().references(() => professionalRelationships.id),
  title: text("title").notNull(),
  body: text("body").notNull(),
  status: e.reviewStatus("status").notNull().default("submitted"),
  flags: text("flags").array().notNull().default([]),
  version: integer("version").notNull().default(1),
  replyDeadline: at("reply_deadline"),
  submittedAt: at("submitted_at").notNull().defaultNow(),
  publishedAt: at("published_at"),
  createdAt: createdAt(),
}, (t) => [
  check("agency_review_direction", sql`${t.reviewerRole} in ('represented_model', 'mother_agency')`),
  check("agency_review_not_own", sql`${t.reviewerAgencyId} is null or ${t.reviewerAgencyId} <> ${t.agencyId}`),
  uniqueIndex("agency_review_per_relationship").on(t.relationshipId).where(sql`status not in ('withdrawn', 'rejected')`),
  index("agency_reviews_agency_idx").on(t.agencyId, t.status),
  index("agency_reviews_status_idx").on(t.status, t.submittedAt),
  index("agency_reviews_reviewer_idx").on(t.reviewerId),
]);

export const modelReviews = pgTable("model_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewerId: text("reviewer_id").notNull().references(() => users.id),
  reviewerRole: e.memberRole("reviewer_role").notNull(),
  reviewerAgencyId: uuid("reviewer_agency_id").references(() => agencyProfiles.id),
  modelId: uuid("model_id").notNull().references(() => modelProfiles.id),
  relationshipId: uuid("relationship_id").notNull().references(() => professionalRelationships.id),
  title: text("title").notNull(),
  body: text("body").notNull(),
  status: e.reviewStatus("status").notNull().default("submitted"),
  flags: text("flags").array().notNull().default([]),
  version: integer("version").notNull().default(1),
  replyDeadline: at("reply_deadline"),
  submittedAt: at("submitted_at").notNull().defaultNow(),
  publishedAt: at("published_at"),
  createdAt: createdAt(),
}, (t) => [
  check("model_review_direction", sql`${t.reviewerRole} in ('mother_agency', 'local_agency', 'photographer', 'brand_client')`),
  uniqueIndex("model_review_per_relationship").on(t.relationshipId).where(sql`status not in ('withdrawn', 'rejected')`),
  index("model_reviews_model_idx").on(t.modelId, t.status),
  index("model_reviews_status_idx").on(t.status, t.submittedAt),
  index("model_reviews_reviewer_idx").on(t.reviewerId),
]);

export const reviewScores = pgTable("review_scores", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyReviewId: uuid("agency_review_id").references(() => agencyReviews.id, { onDelete: "cascade" }),
  modelReviewId: uuid("model_review_id").references(() => modelReviews.id, { onDelete: "cascade" }),
  dimension: e.reviewDimension("dimension").notNull(),
  score: smallint("score").notNull(),
}, (t) => [
  check("review_score_range", sql`${t.score} between 1 and 5`),
  check("review_score_dimension", sql`
    (${t.agencyReviewId} is not null and ${t.modelReviewId} is null and ${t.dimension} in (${quoted(AGENCY_DIMENSIONS)}))
    or (${t.modelReviewId} is not null and ${t.agencyReviewId} is null and ${t.dimension} in (${quoted(MODEL_DIMENSIONS)}))`),
  unique("review_scores_agency_unique").on(t.agencyReviewId, t.dimension),
  unique("review_scores_model_unique").on(t.modelReviewId, t.dimension),
]);

const oneReview = (t: { agencyReviewId: unknown; modelReviewId: unknown }) =>
  sql`num_nonnulls(${t.agencyReviewId}, ${t.modelReviewId}) = 1`;

export const reviewResponses = pgTable("review_responses", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyReviewId: uuid("agency_review_id").references(() => agencyReviews.id),
  modelReviewId: uuid("model_review_id").references(() => modelReviews.id),
  authorId: text("author_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  status: e.responseStatus("status").notNull().default("in_moderation"),
  reason: text("reason"),
  decidedBy: text("decided_by").references(() => users.id),
  decidedAt: at("decided_at"),
  createdAt: createdAt(),
}, (t) => [
  check("response_one_review", oneReview(t)),
  uniqueIndex("response_per_agency_review").on(t.agencyReviewId).where(sql`status <> 'rejected'`),
  uniqueIndex("response_per_model_review").on(t.modelReviewId).where(sql`status <> 'rejected'`),
  index("review_responses_status_idx").on(t.status),
]);

export const reviewDisputes = pgTable("review_disputes", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyReviewId: uuid("agency_review_id").references(() => agencyReviews.id),
  modelReviewId: uuid("model_review_id").references(() => modelReviews.id),
  openedBy: text("opened_by").notNull().references(() => users.id),
  reason: text("reason").notNull(),
  statement: text("statement").notNull(),
  status: e.caseStatus("status").notNull().default("open"),
  assignedTo: text("assigned_to").references(() => users.id),
  outcome: e.disputeOutcome("outcome"),
  rationale: text("rationale"),
  policyBasis: text("policy_basis"),
  decidedBy: text("decided_by").references(() => users.id),
  decidedAt: at("decided_at"),
  createdAt: createdAt(),
}, (t) => [
  check("dispute_one_review", oneReview(t)),
  check("dispute_decision_complete", sql`${t.status} <> 'decided' or num_nonnulls(${t.outcome}, ${t.rationale}, ${t.policyBasis}, ${t.decidedBy}) = 4`),
  index("review_disputes_status_idx").on(t.status, t.createdAt),
]);

export const reviewAppeals = pgTable("review_appeals", {
  id: uuid("id").primaryKey().defaultRandom(),
  disputeId: uuid("dispute_id").notNull().references(() => reviewDisputes.id),
  openedBy: text("opened_by").notNull().references(() => users.id),
  grounds: text("grounds").notNull(),
  status: e.caseStatus("status").notNull().default("open"),
  outcome: e.appealOutcome("outcome"),
  rationale: text("rationale"),
  decidedBy: text("decided_by").references(() => users.id),
  decidedAt: at("decided_at"),
  createdAt: createdAt(),
}, (t) => [
  unique("one_appeal_per_member").on(t.disputeId, t.openedBy),
  index("review_appeals_status_idx").on(t.status, t.createdAt),
]);

/** Links private files to what they support. The files themselves are encrypted. */
export const reviewEvidence = pgTable("review_evidence", {
  id: uuid("id").primaryKey().defaultRandom(),
  fileId: uuid("file_id").notNull().references(() => files.id),
  relationshipId: uuid("relationship_id").references(() => professionalRelationships.id),
  agencyReviewId: uuid("agency_review_id").references(() => agencyReviews.id),
  modelReviewId: uuid("model_review_id").references(() => modelReviews.id),
  disputeId: uuid("dispute_id").references(() => reviewDisputes.id),
  appealId: uuid("appeal_id").references(() => reviewAppeals.id),
  createdAt: createdAt(),
}, (t) => [
  check("evidence_one_subject", sql`num_nonnulls(${t.relationshipId}, ${t.agencyReviewId}, ${t.modelReviewId}, ${t.disputeId}, ${t.appealId}) = 1`),
  index("review_evidence_file_idx").on(t.fileId),
  index("review_evidence_relationship_idx").on(t.relationshipId),
]);

export const moderationEvents = pgTable("moderation_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyReviewId: uuid("agency_review_id").references(() => agencyReviews.id),
  modelReviewId: uuid("model_review_id").references(() => modelReviews.id),
  actorId: text("actor_id"),
  action: text("action").notNull(),
  fromStatus: e.reviewStatus("from_status"),
  toStatus: e.reviewStatus("to_status"),
  /** Shown to the member. */
  message: text("message"),
  internalNote: text("internal_note"),
  /** The text as it stood, kept whenever a review is amended. */
  previous: text("previous"),
  createdAt: createdAt(),
}, (t) => [
  check("moderation_one_review", oneReview(t)),
  index("moderation_events_agency_idx").on(t.agencyReviewId, t.createdAt),
  index("moderation_events_model_idx").on(t.modelReviewId, t.createdAt),
]);
