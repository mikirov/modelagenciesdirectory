import "server-only";
import { asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db } from "@/lib/db";
import { users, withdrawalRequests } from "@/lib/db/schema";
import { mailText, labelText } from "@/lib/i18n/translate";
import { sendMail } from "@/lib/mail";
import type { Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { PRODUCTS, type Product } from "./constants";
import { DomainError } from "./errors";
import { limitRate } from "./rate-limit";

/**
 * The online withdrawal function (Article 11a of Directive 2011/83/EU, in force since 19 June 2026).
 * Anyone can use it without signing in, so it works for a person who lost access to their account.
 * It records the statement and its time, and sends the acknowledgment by email at once.
 * Refunding and ending the membership is then done by billing staff, within 14 days.
 */

export type Withdrawal = typeof withdrawalRequests.$inferSelect;

/** Date and time in UTC, written out so it means the same in every inbox. */
export const receivedAt = (date: Date) => `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)} UTC`;

/** The statement in the person's own details, repeated in the acknowledgment. */
export function statementOf(row: Pick<Withdrawal, "name" | "accountEmail" | "product" | "subscribedOn">): string {
  return mailText("withdrawal.statement", {
    membership: row.product ? labelText(`product.${row.product}`) : mailText("withdrawal.anyMembership"),
    subscribedOn: row.subscribedOn ?? mailText("withdrawal.notGiven"),
    name: row.name,
    email: row.accountEmail,
  });
}

export async function acknowledge(db: Db, row: Withdrawal): Promise<boolean> {
  const sent = await sendMail({
    to: row.confirmationEmail, name: row.name, subject: mailText("withdrawal.subject"),
    body: mailText("withdrawal.body", { statement: statementOf(row), receivedAt: receivedAt(row.createdAt) }),
  });
  if (sent) await db.update(withdrawalRequests).set({ acknowledgedAt: new Date() }).where(eq(withdrawalRequests.id, row.id));
  return sent;
}

/** Acknowledgments to one address per day. A real person needs one; a few allow for a typo or a second try. */
const MAIL_PER_ADDRESS = 3;
/**
 * Acknowledgments from the whole page per day. Above this a withdrawal is still recorded,
 * because the right cannot be refused, but billing staff send the email from Admin > Billing.
 */
const MAIL_PER_DAY = 200;
const DAY = 24 * 60 * 60;

/** The name is repeated in an email we send, so it must not carry a link to someone else's site. */
const hasLink = (value: string) =>
  /:\/\/|www\.|[<>@]|[a-z0-9-]\.[a-z]{2,}[/:?#]|[a-z0-9-]\.(?:com|net|org|info|biz|io|co|me|ly|app|site|online|xyz|top|link|click|ru|bg|eu|de|uk)\b/i.test(value);

async function withinDailyMailLimit(db: Db): Promise<boolean> {
  try {
    await limitRate(db, "withdrawal-mail all", MAIL_PER_DAY, DAY);
    return true;
  } catch (error) {
    if (error instanceof DomainError && error.code === "rate_limited") return false;
    throw error;
  }
}

const withdrawalInput = z.object({
  name: f.text(200).refine((value) => !hasLink(value), f.code("no_links")),
  accountEmail: f.email,
  product: f.choice(PRODUCTS).optional().transform((value): Product | null => value ?? null),
  subscribedOn: f.optionalDate.refine((value) => !value || value <= new Date().toISOString().slice(0, 10), f.code("date_in_future")),
  /** Leave out to use the account's address. */
  confirmationEmail: f.email.optional(),
});

async function submit(db: Database, actor: Actor | null, input: z.output<typeof withdrawalInput>) {
  // Anyone can use this page, so one address cannot be sent many messages, whatever network they come from.
  await limitRate(db, `withdrawal-mail ${input.confirmationEmail ?? input.accountEmail}`, MAIL_PER_ADDRESS, DAY);
  // A signed-in member is linked to their own account. Otherwise the address may name one.
  const [match] = actor ? [{ id: actor.userId }] : await db.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, input.accountEmail)).limit(1);
  const row = await db.transaction(async (tx) => {
    const [created] = await tx.insert(withdrawalRequests).values({
      userId: match?.id ?? null, name: input.name, accountEmail: input.accountEmail, product: input.product, subscribedOn: input.subscribedOn,
      confirmationEmail: input.confirmationEmail ?? input.accountEmail,
    }).returning();
    // The details stay in the record itself. The log only says that it exists.
    await audit(tx, { actorId: actor?.userId ?? null, action: "withdrawal.received", entityType: "withdrawal", entityId: created!.id, details: { linked: Boolean(match) } });
    return created!;
  });
  const acknowledged = (await withinDailyMailLimit(db)) && (await acknowledge(db, row));
  return { id: row.id, receivedAt: row.createdAt, acknowledged };
}

export const WITHDRAWAL_PAGE_SIZE = 50;
export async function withdrawalList(db: Db, filter: { open: boolean; page: number }) {
  return db.select().from(withdrawalRequests).where(filter.open ? isNull(withdrawalRequests.handledAt) : isNotNull(withdrawalRequests.handledAt))
    .orderBy(filter.open ? asc(withdrawalRequests.createdAt) : desc(withdrawalRequests.handledAt)).limit(WITHDRAWAL_PAGE_SIZE).offset((filter.page - 1) * WITHDRAWAL_PAGE_SIZE);
}

export const withdrawalOperations = [
  op({
    method: "POST", path: "/withdrawals", tag: "Membership", summary: "Withdraw from a membership agreement (EU right of withdrawal). No sign-in needed", auth: "public",
    output: dto.withdrawalReceiptDto, input: withdrawalInput, limit: { max: 5, windowSeconds: 3600 },
    // Public operations receive no actor when nobody is signed in.
    handler: ({ db, actor, input }) => submit(db, (actor as Actor | null) ?? null, input),
  }),
  op({
    method: "POST", path: "/admin/withdrawals/:id/handled", tag: "Administration", summary: "Mark a withdrawal as handled after the refund", auth: { staff: "billing" },
    output: dto.emptyDto, input: z.object({ reason: f.reason }),
    handler: async ({ db, actor, params, input }) => {
      const id = f.uuid.safeParse(params.id);
      if (!id.success) throw new DomainError("not_found");
      await db.transaction(async (tx) => {
        const [row] = await tx.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, id.data)).for("update").limit(1);
        if (!row) throw new DomainError("not_found");
        if (row.userId === actor.userId) throw new DomainError("conflict_of_interest");
        if (row.handledAt) throw new DomainError("wrong_state");
        await tx.update(withdrawalRequests).set({ handledAt: new Date(), handledBy: actor.userId }).where(eq(withdrawalRequests.id, row.id));
        await audit(tx, { actorId: actor.userId, asStaff: true, action: "withdrawal.handled", entityType: "withdrawal", entityId: row.id, reason: input.reason });
      });
    },
  }),
  op({
    method: "POST", path: "/admin/withdrawals/:id/acknowledge", tag: "Administration", summary: "Send the acknowledgment again", auth: { staff: "billing" }, output: dto.emptyDto, input: z.object({}),
    handler: async ({ db, actor, params }) => {
      const id = f.uuid.safeParse(params.id);
      const [row] = id.success ? await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, id.data)).limit(1) : [];
      if (!row) throw new DomainError("not_found");
      if (!(await acknowledge(db, row))) throw new DomainError("mail_failed");
      await audit(db, { actorId: actor.userId, asStaff: true, action: "withdrawal.acknowledged", entityType: "withdrawal", entityId: row.id });
    },
  }),
];
