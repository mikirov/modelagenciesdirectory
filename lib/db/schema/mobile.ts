import { index, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { sessions, users } from "./accounts";

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => at("created_at").notNull().defaultNow();

export const blocks = pgTable("blocks", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  createdAt: createdAt(),
}, (t) => [unique("blocks_unique").on(t.userId, t.subjectType, t.subjectId)]);

export const pushDevices = pgTable("push_devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Signing out, a suspension or a password reset removes the session, and the device goes with it. */
  sessionId: text("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  platform: text("platform", { enum: ["ios", "android"] }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: createdAt(),
}, (t) => [index("push_devices_user_idx").on(t.userId)]);

/** The random id a store attaches to a purchase, so it can be matched to the member without sending who they are. */
export const storeAccounts = pgTable("store_accounts", {
  userId: text("user_id").primaryKey().references(() => users.id),
  token: uuid("token").notNull().unique().defaultRandom(),
  createdAt: createdAt(),
});

export const storePurchases = pgTable("store_purchases", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id),
  store: text("store", { enum: ["app_store", "play_store"] }).notNull(),
  product: text("product").notNull(),
  /** Apple's original transaction id, or Google's purchase token. */
  externalId: text("external_id").notNull(),
  status: text("status").notNull(),
  expiresAt: at("expires_at"),
  createdAt: createdAt(),
  updatedAt: at("updated_at").notNull().defaultNow(),
}, (t) => [unique("store_purchases_unique").on(t.store, t.externalId), index("store_purchases_user_idx").on(t.userId)]);
