import { ImapFlow } from "imapflow";

/**
 * Reads the site's own Zoho mailbox (SMTP_USER) over IMAP. Mail for
 * mad+anything@ lands there too, so each test gets an address of its own.
 */
export function inboxAddress(tag: string): string {
  const [local, domain] = (process.env.SMTP_USER ?? "").split("@");
  if (!local || !domain) throw new Error("SMTP_USER must be the mailbox address, e.g. mad@modelagenciesdirectory.com.");
  return `${local}+${tag}@${domain}`;
}

const decodeQuotedPrintable = (text: string) =>
  text.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

export class Inbox {
  private readonly client = new ImapFlow({
    host: process.env.INBOX_IMAP_HOST ?? "imappro.zoho.eu", port: 993, secure: true, logger: false,
    auth: { user: process.env.SMTP_USER!, pass: process.env.SMTP_PASSWORD! },
  });
  private readonly seen: number[] = [];

  async open() {
    try {
      await this.client.connect();
    } catch (error) {
      const reason = (error as Error & { responseText?: string }).responseText ?? (error as Error).message;
      throw new Error(`IMAP sign-in to ${process.env.SMTP_USER} failed: ${reason}. In Zoho Mail turn on IMAP: Settings > Mail Accounts > IMAP Access.`);
    }
  }

  /** The first link in the newest message to `to` whose subject matches, waiting up to `seconds`. */
  async link(to: string, subject: RegExp, path: RegExp, seconds = 90): Promise<string> {
    for (let waited = 0; waited <= seconds; waited += 3) {
      const lock = await this.client.getMailboxLock("INBOX");
      try {
        const ids = (await this.client.search({ to })) || [];
        for (const id of [...ids].reverse()) {
          const message = await this.client.fetchOne(String(id), { envelope: true, source: true });
          if (!message || !subject.test(message.envelope?.subject ?? "")) continue;
          const body = decodeQuotedPrintable(message.source!.toString("utf8")).replace(/&amp;/g, "&");
          const url = body.match(/https?:\/\/[^\s"'<>]+/g)?.find((candidate) => path.test(candidate));
          if (url) {
            this.seen.push(Number(id));
            return url;
          }
        }
      } finally {
        lock.release();
      }
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
    throw new Error(`No message to ${to} matching ${subject} arrived within ${seconds}s.`);
  }

  /** Moves the messages the test read to Trash, then disconnects. */
  async close() {
    if (this.seen.length) {
      const lock = await this.client.getMailboxLock("INBOX");
      try {
        await this.client.messageMove(this.seen.join(","), "Trash");
      } finally {
        lock.release();
      }
    }
    await this.client.logout();
  }
}
