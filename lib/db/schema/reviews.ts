import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { AGENCY_DIMENSIONS, AGENCY_YES_NO_QUESTIONS, BRAND_DIMENSIONS, DIMENSIONS_BY_TARGET, MODEL_DIMENSIONS, PHOTOGRAPHER_DIMENSIONS } from "@/lib/domain/constants";
import * as e from "./enums";
import { users } from "./accounts";
import { agencyProfiles, brandClientProfiles, modelProfiles, photographerProfiles } from "./profiles";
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
  targetPhotographerId: text("target_photographer_id").references(() => photographerProfiles.userId),
  targetBrandId: text("target_brand_id").references(() => brandClientProfiles.userId),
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
  check("relationship_one_target", sql`num_nonnulls(${t.targetAgencyId}, ${t.targetModelId}, ${t.targetPhotographerId}, ${t.targetBrandId}) = 1`),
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
  check("agency_review_direction", sql`${t.reviewerRole} in ('freelance_model', 'represented_model', 'mother_agency', 'local_agency', 'photographer', 'brand_client')`),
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
  check("model_review_direction", sql`${t.reviewerRole} in ('freelance_model', 'represented_model', 'mother_agency', 'local_agency', 'photographer', 'brand_client')`),
  uniqueIndex("model_review_per_relationship").on(t.relationshipId).where(sql`status not in ('withdrawn', 'rejected')`),
  index("model_reviews_model_idx").on(t.modelId, t.status),
  index("model_reviews_status_idx").on(t.status, t.submittedAt),
  index("model_reviews_reviewer_idx").on(t.reviewerId),
]);

export const photographerReviews = pgTable("photographer_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewerId: text("reviewer_id").notNull().references(() => users.id),
  reviewerRole: e.memberRole("reviewer_role").notNull(),
  reviewerAgencyId: uuid("reviewer_agency_id").references(() => agencyProfiles.id),
  photographerId: text("photographer_id").notNull().references(() => photographerProfiles.userId),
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
  uniqueIndex("photographer_review_per_relationship").on(t.relationshipId).where(sql`status not in ('withdrawn', 'rejected')`),
  index("photographer_reviews_photographer_idx").on(t.photographerId, t.status),
  index("photographer_reviews_status_idx").on(t.status, t.submittedAt),
  index("photographer_reviews_reviewer_idx").on(t.reviewerId),
]);

export const brandReviews = pgTable("brand_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewerId: text("reviewer_id").notNull().references(() => users.id),
  reviewerRole: e.memberRole("reviewer_role").notNull(),
  reviewerAgencyId: uuid("reviewer_agency_id").references(() => agencyProfiles.id),
  brandId: text("brand_id").notNull().references(() => brandClientProfiles.userId),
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
  uniqueIndex("brand_review_per_relationship").on(t.relationshipId).where(sql`status not in ('withdrawn', 'rejected')`),
  index("brand_reviews_brand_idx").on(t.brandId, t.status),
  index("brand_reviews_status_idx").on(t.status, t.submittedAt),
  index("brand_reviews_reviewer_idx").on(t.reviewerId),
]);

export const agencyReviewAnswers = pgTable("agency_review_answers", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyReviewId: uuid("agency_review_id").notNull().references(() => agencyReviews.id, { onDelete: "cascade" }),
  question: text("question").notNull(),
  answer: boolean("answer").notNull(),
}, (t) => [
  check("agency_review_answer_question", sql`${t.question} in (${quoted(AGENCY_YES_NO_QUESTIONS)})`),
  unique("agency_review_answer_unique").on(t.agencyReviewId, t.question),
]);

export const relationshipContracts = pgTable("relationship_contracts", {
  relationshipId: uuid("relationship_id").primaryKey().references(() => professionalRelationships.id, { onDelete: "cascade" }),
  earningsAmount: integer("earnings_amount"),
  earningsCurrency: text("earnings_currency").notNull().default("EUR"),
  agencyPercent: smallint("agency_percent"),
  modelPercent: smallint("model_percent"),
  expenseFairness: smallint("expense_fairness"),
  websiteCharged: boolean("website_charged"),
}, (t) => [
  check("contract_earnings_nonnegative", sql`${t.earningsAmount} is null or ${t.earningsAmount} >= 0`),
  check("contract_agency_percent_range", sql`${t.agencyPercent} is null or ${t.agencyPercent} between 0 and 100`),
  check("contract_model_percent_range", sql`${t.modelPercent} is null or ${t.modelPercent} between 0 and 100`),
  check("contract_expense_fairness_range", sql`${t.expenseFairness} is null or ${t.expenseFairness} between 1 and 5`),
]);

export const reviewScores = pgTable("review_scores", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyReviewId: uuid("agency_review_id").references(() => agencyReviews.id, { onDelete: "cascade" }),
  modelReviewId: uuid("model_review_id").references(() => modelReviews.id, { onDelete: "cascade" }),
  photographerReviewId: uuid("photographer_review_id").references(() => photographerReviews.id, { onDelete: "cascade" }),
  brandReviewId: uuid("brand_review_id").references(() => brandReviews.id, { onDelete: "cascade" }),
  dimension: e.reviewDimension("dimension").notNull(),
  score: smallint("score").notNull(),
}, (t) => [
  check("review_score_range", sql`${t.score} between 1 and 5`),
  check("review_score_dimension", sql`
    (num_nonnulls(${t.agencyReviewId}, ${t.modelReviewId}, ${t.photographerReviewId}, ${t.brandReviewId}) = 1)
    and (
      (${t.agencyReviewId} is not null and ${t.dimension} in (${quoted(DIMENSIONS_BY_TARGET.agency)}))
      or (${t.modelReviewId} is not null and ${t.dimension} in (${quoted(DIMENSIONS_BY_TARGET.model)}))
      or (${t.photographerReviewId} is not null and ${t.dimension} in (${quoted(DIMENSIONS_BY_TARGET.photographer)}))
      or (${t.brandReviewId} is not null and ${t.dimension} in (${quoted(DIMENSIONS_BY_TARGET.brand)}))
    )`),
  unique("review_scores_agency_unique").on(t.agencyReviewId, t.dimension),
  unique("review_scores_model_unique").on(t.modelReviewId, t.dimension),
  unique("review_scores_photographer_unique").on(t.photographerReviewId, t.dimension),
  unique("review_scores_brand_unique").on(t.brandReviewId, t.dimension),
]);

const oneReview = (t: { agencyReviewId: unknown; modelReviewId: unknown; photographerReviewId: unknown; brandReviewId: unknown }) =>
  sql`num_nonnulls(${t.agencyReviewId}, ${t.modelReviewId}, ${t.photographerReviewId}, ${t.brandReviewId}) = 1`;

export const reviewResponses = pgTable("review_responses", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyReviewId: uuid("agency_review_id").references(() => agencyReviews.id),
  modelReviewId: uuid("model_review_id").references(() => modelReviews.id),
  photographerReviewId: uuid("photographer_review_id").references(() => photographerReviews.id),
  brandReviewId: uuid("brand_review_id").references(() => brandReviews.id),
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
  uniqueIndex("response_per_photographer_review").on(t.photographerReviewId).where(sql`status <> 'rejected'`),
  uniqueIndex("response_per_brand_review").on(t.brandReviewId).where(sql`status <> 'rejected'`),
  index("review_responses_status_idx").on(t.status),
]);

export const reviewDisputes = pgTable("review_disputes", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyReviewId: uuid("agency_review_id").references(() => agencyReviews.id),
  modelReviewId: uuid("model_review_id").references(() => modelReviews.id),
  photographerReviewId: uuid("photographer_review_id").references(() => photographerReviews.id),
  brandReviewId: uuid("brand_review_id").references(() => brandReviews.id),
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
  photographerReviewId: uuid("photographer_review_id").references(() => photographerReviews.id),
  brandReviewId: uuid("brand_review_id").references(() => brandReviews.id),
  disputeId: uuid("dispute_id").references(() => reviewDisputes.id),
  appealId: uuid("appeal_id").references(() => reviewAppeals.id),
  createdAt: createdAt(),
}, (t) => [
  check("evidence_one_subject", sql`num_nonnulls(${t.relationshipId}, ${t.agencyReviewId}, ${t.modelReviewId}, ${t.photographerReviewId}, ${t.brandReviewId}, ${t.disputeId}, ${t.appealId}) = 1`),
  index("review_evidence_file_idx").on(t.fileId),
  index("review_evidence_relationship_idx").on(t.relationshipId),
]);

export const moderationEvents = pgTable("moderation_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyReviewId: uuid("agency_review_id").references(() => agencyReviews.id),
  modelReviewId: uuid("model_review_id").references(() => modelReviews.id),
  photographerReviewId: uuid("photographer_review_id").references(() => photographerReviews.id),
  brandReviewId: uuid("brand_review_id").references(() => brandReviews.id),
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
  index("moderation_events_photographer_idx").on(t.photographerReviewId, t.createdAt),
  index("moderation_events_brand_idx").on(t.brandReviewId, t.createdAt),
]);
