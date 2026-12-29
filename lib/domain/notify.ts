import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyRepresentatives, notifications, notificationTemplates, users } from "@/lib/db/schema";
import { siteUrl } from "@/lib/env";
import { mailText } from "@/lib/i18n/translate";
import { sendMail } from "@/lib/mail";
import { contactOf } from "./contact";
import type notificationMessages from "@/messages/en/notifications";

export type NotificationType = keyof typeof notificationMessages;

/**
 * Notices with an email of their own. Everything else gets the neutral
 * "update" email, which the team can reword in the admin settings.
 */
const OWN_MAIL: Partial<Record<NotificationType, "applicationReceived" | "applicationApproved" | "applicationApprovedFree" | "applicationRejected" | "membershipCancelled" | "membershipResumed" | "membershipEnded">> = {
  application_received: "applicationReceived",
  application_approved: "applicationApproved",
  application_approved_free: "applicationApprovedFree",
  application_rejected: "applicationRejected",
  membership_cancelled: "membershipCancelled",
  membership_resumed: "membershipResumed",
  membership_ended: "membershipEnded",
};

export interface Notice {
  userId: string;
  type: NotificationType;
  href: string;
  params?: Record<string, string>;
  /** Where a guardian should go instead, when they are the contact. */
  guardianHref?: string;
}

/**
 * Records the notice in MAD. and emails a neutral prompt to sign in. For members
 * under 18 the guardian is the contact, so the email goes to the guardian.
 * Call after the transaction that caused it has finished.
 */
export async function notify(db: Db, notice: Notice): Promise<void> {
  const recipient = await contactOf(db, notice.userId);
  if (!recipient) return;
  await db.insert(notifications).values({ userId: notice.userId, type: notice.type, href: notice.href, params: notice.params ?? {} });
  const contact = recipient.isGuardian ? recipient : null;
  if (contact) {
    await db.insert(notifications).values({ userId: contact.id, type: notice.type, href: notice.guardianHref ?? "/app/guardian", params: notice.params ?? {} });
  }
  // A guardian gets the neutral email: the specific ones speak to the member.
  const own = contact ? undefined : OWN_MAIL[notice.type];
  if (own) {
    await sendMail({
      to: recipient.email,
      name: recipient.name,
      subject: mailText(`${own}.subject`),
      body: mailText(`${own}.body`, { date: notice.params?.date ?? "" }),
      action: { label: mailText(`${own}.action`), url: `${siteUrl()}${notice.href}` },
    });
    return;
  }
  const [template] = await db.select().from(notificationTemplates).where(eq(notificationTemplates.type, "update")).limit(1);
  await sendMail({
    to: recipient.email,
    name: recipient.name,
    subject: template?.subject ?? mailText("update.subject"),
    body: template?.body ?? mailText("update.body"),
    action: { label: mailText("update.action"), url: `${siteUrl()}/app/notifications` },
  });
}

export async function notifyAgency(db: Db, agencyId: string, notice: Omit<Notice, "userId">): Promise<number> {
  const people = await db.select({ userId: agencyRepresentatives.userId }).from(agencyRepresentatives)
    .innerJoin(users, eq(users.id, agencyRepresentatives.userId))
    .where(and(eq(agencyRepresentatives.agencyId, agencyId), isNull(agencyRepresentatives.revokedAt)));
  for (const person of people) await notify(db, { ...notice, userId: person.userId });
  return people.length;
}
