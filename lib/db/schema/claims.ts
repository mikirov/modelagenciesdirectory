import { sql } from "drizzle-orm";
import { check, index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import * as e from "./enums";
import { users } from "./accounts";
import { files } from "./platform";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();

export const PROFILE_CLAIM_TARGET_TYPES = ["model", "photographer", "brand", "agency"] as const;
export type ProfileClaimTargetType = (typeof PROFILE_CLAIM_TARGET_TYPES)[number];

export const profileClaims = pgTable("profile_claims", {
  id: uuid("id").primaryKey().defaultRandom(),
  claimantId: text("claimant_id").notNull().references(() => users.id),
  targetType: text("target_type").$type<ProfileClaimTargetType>().notNull(),
  targetId: text("target_id").notNull(),
  statement: text("statement").notNull(),
  position: text("position"),
  status: e.decisionStatus("status").notNull().default("pending"),
  reason: text("reason"),
  decidedBy: text("decided_by").references(() => users.id),
  decidedAt: at("decided_at"),
  createdAt: createdAt(),
}, (t) => [
  check("profile_claim_target_type", sql`${t.targetType} in ('model', 'photographer', 'brand', 'agency')`),
  index("profile_claims_status_idx").on(t.status, t.createdAt),
  index("profile_claims_claimant_idx").on(t.claimantId),
  uniqueIndex("profile_claims_pending_claimant_target_idx").on(t.claimantId, t.targetType, t.targetId)
    .where(sql`${t.status} = 'pending'`),
  uniqueIndex("profile_claims_pending_target_idx").on(t.targetType, t.targetId)
    .where(sql`${t.status} = 'pending'`),
]);

export const profileClaimDocuments = pgTable("profile_claim_documents", {
  claimId: uuid("claim_id").notNull().references(() => profileClaims.id, { onDelete: "cascade" }),
  fileId: uuid("file_id").notNull().references(() => files.id),
}, (t) => [primaryKey({ columns: [t.claimId, t.fileId] })]);
