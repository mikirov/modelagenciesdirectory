/** A setting without the spaces, line breaks and one pair of surrounding quotes that pasting into a dashboard tends to add. */
export const setting = (name: string): string | undefined =>
  process.env[name]?.trim().replace(/^(["'])([\s\S]*)\1$/, "$2").trim() || undefined;

/**
 * The From of every message: the address in MAIL_FROM when it has one, otherwise the
 * SMTP_USER login, under MAIL_FROM's display name or "MAD.". The provider decides which
 * addresses it will send for: Zoho only its own mailbox, Brevo only verified senders.
 */
export function senderFor(user: string, mailFrom?: string): { name: string; address: string } {
  const value = mailFrom?.trim();
  const bracketed = value?.match(/^(.*?)\s*<([^>]*)>$/);
  const name = (bracketed ? bracketed[1] : value?.includes("@") ? "" : value)?.replace(/^"|"$/g, "").trim();
  const address = (bracketed ? bracketed[2] : value?.includes("@") ? value : undefined)?.trim();
  return { name: name || "MAD.", address: address || user };
}
