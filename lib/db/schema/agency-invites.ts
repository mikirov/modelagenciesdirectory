import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { applications, users } from "./accounts";
import { agencyProfiles } from "./profiles";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const agencyInvites = pgTable("agency_invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  applicationId: uuid("application_id").notNull().unique().references(() => applications.id),
  agencyId: uuid("agency_id").notNull().references(() => agencyProfiles.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: at("expires_at").notNull(),
  usedAt: at("used_at"),
  usedBy: text("used_by").references(() => users.id),
  createdAt: at("created_at").notNull().defaultNow(),
}, (t) => [index("agency_invites_agency_idx").on(t.agencyId)]);
