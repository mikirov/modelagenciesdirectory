import "server-only";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Db } from "@/lib/db";
import { brandClientProfiles, notifications, photographerProfiles, users } from "@/lib/db/schema";
import messages from "@/messages/en/notifications";
import { audit } from "./audit";
import { DomainError } from "./errors";
import { ownFiles } from "./files";
import type { NotificationType } from "./notify";

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Every zone the runtime knows. The member's own is added in case it is an older name. */
export const timeZones = (current: string): string[] =>
  [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone"), current])].sort((a, b) => a.localeCompare(b));

// --- Notifications ----------------------------------------------------------

export const NOTIFICATIONS_PER_PAGE = 20;

/** Types can be retired while old notices stay, so unknown ones are named neutrally by the page. */
export const isNotificationType = (type: string): type is NotificationType => type in messages;

export async function notificationsOf(db: Db, userId: string, page = 1, size = NOTIFICATIONS_PER_PAGE) {
  const mine = eq(notifications.userId, userId);
  const [rows, [total], [unread]] = await Promise.all([
    db.select({ id: notifications.id, type: notifications.type, href: notifications.href, readAt: notifications.readAt, createdAt: notifications.createdAt })
      .from(notifications).where(mine).orderBy(desc(notifications.createdAt), desc(notifications.id)).limit(size).offset((page - 1) * size),
    db.select({ n: count() }).from(notifications).where(mine),
    db.select({ n: count() }).from(notifications).where(and(mine, isNull(notifications.readAt))),
  ]);
  return { rows, total: total?.n ?? 0, unread: unread?.n ?? 0 };
}

export async function myPhoto(db: Db, userId: string): Promise<{ fileId: string | null; archived: boolean } | null> {
  const [photographer] = await db.select({ fileId: photographerProfiles.profileImageFileId, archivedAt: photographerProfiles.archivedAt }).from(photographerProfiles).where(eq(photographerProfiles.userId, userId)).limit(1);
  const [brand] = await db.select({ fileId: brandClientProfiles.profileImageFileId, archivedAt: brandClientProfiles.archivedAt }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, userId)).limit(1);
  if (!photographer && !brand) return null;
  return { fileId: photographer?.fileId ?? brand?.fileId ?? null, archived: Boolean(photographer?.archivedAt || brand?.archivedAt) };
}

export const accountOperations = [
  op({
    method: "PATCH", path: "/account/photo", tag: "Account", summary: "Change your profile picture", auth: "user", output: dto.emptyDto,
    input: z.object({ image: f.singleFile }),
    handler: async ({ db, actor, input }) => {
      const image = input.image[0] ?? null;
      if (image) await ownFiles(db, actor.userId, [image], "profile_image", "image");
      const [photographer] = await db.select({ id: photographerProfiles.userId, archivedAt: photographerProfiles.archivedAt }).from(photographerProfiles).where(eq(photographerProfiles.userId, actor.userId)).limit(1);
      const [brand] = await db.select({ id: brandClientProfiles.userId, archivedAt: brandClientProfiles.archivedAt }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, actor.userId)).limit(1);
      if (!photographer && !brand) throw new DomainError("not_found");
      if (photographer?.archivedAt || brand?.archivedAt) throw new DomainError("wrong_state");
      await db.transaction(async (tx) => {
        if (photographer) await tx.update(photographerProfiles).set({ profileImageFileId: image }).where(eq(photographerProfiles.userId, actor.userId));
        if (brand) await tx.update(brandClientProfiles).set({ profileImageFileId: image }).where(eq(brandClientProfiles.userId, actor.userId));
        await audit(tx, { actorId: actor.userId, action: "profile.photo", entityType: "user", entityId: actor.userId, details: { cleared: image === null } });
      });
    },
  }),
  op({
    method: "PATCH", path: "/account", tag: "Account", summary: "Change your name or time zone", auth: "user", output: dto.emptyDto,
    input: z.object({ name: f.text(120, 2), timeZone: z.string({ error: f.code("bad_choice") }).max(64, f.code("bad_choice")).refine(isTimeZone, f.code("bad_choice")) }),
    handler: async ({ db, actor, input }) => {
      const changed = [...(input.name !== actor.name ? ["name"] : []), ...(input.timeZone !== actor.timeZone ? ["timeZone"] : [])];
      if (changed.length === 0) return;
      await db.transaction(async (tx) => {
        await tx.update(users).set({ ...input, updatedAt: new Date() }).where(eq(users.id, actor.userId));
        // Which fields changed, never the values.
        await audit(tx, { actorId: actor.userId, action: "account.update", entityType: "user", entityId: actor.userId, details: { changed } });
      });
    },
  }),
  op({
    method: "POST", path: "/notifications/:id/read", tag: "Account", summary: "Mark one notification as read", auth: "user", output: dto.emptyDto, input: z.object({}), limit: { max: 240, windowSeconds: 60 },
    handler: async ({ db, actor, params }) => {
      const [row] = await db.select({ id: notifications.id, readAt: notifications.readAt }).from(notifications).where(and(eq(notifications.id, params.id!), eq(notifications.userId, actor.userId))).limit(1);
      if (!row) throw new DomainError("not_found");
      if (!row.readAt) await db.update(notifications).set({ readAt: new Date() }).where(eq(notifications.id, row.id));
    },
  }),
  op({
    method: "POST", path: "/notifications/read-all", tag: "Account", summary: "Mark every notification as read", auth: "user", output: dto.emptyDto, input: z.object({}),
    handler: async ({ db, actor }) => void (await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, actor.userId), isNull(notifications.readAt)))),
  }),
];
