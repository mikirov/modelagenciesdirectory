import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./accounts";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const freePasses = pgTable("free_passes", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  recipient: text("recipient"),
  /** How long the membership is free, counted from the day it starts. Empty means no end. */
  months: integer("months"),
  /** Only for accepting the invitation. An accepted one keeps waiting for the approval. */
  expiresAt: at("expires_at").notNull(),
  claimedBy: text("claimed_by").references(() => users.id),
  claimedAt: at("claimed_at"),
  activatedAt: at("activated_at"),
  revokedAt: at("revoked_at"),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [index("free_passes_claimed_by_idx").on(t.claimedBy)]);
