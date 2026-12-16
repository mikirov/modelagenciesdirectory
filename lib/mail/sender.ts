/** A setting without the spaces, line breaks and one pair of surrounding quotes that pasting into a dashboard tends to add. */
export const setting = (name: string): string | undefined =>
  process.env[name]?.trim().replace(/^(["'])([\s\S]*)\1$/, "$2").trim() || undefined;

let warnedAboutSender = false;

/**
 * Zoho, like most providers, only sends From the mailbox that signed in, so the address
 * always comes from SMTP_USER and MAIL_FROM only gives the display name.
 */
export function senderFor(user: string, mailFrom?: string): { name: string; address: string } {
  const value = mailFrom?.trim();
  const bracketed = value?.match(/^(.*?)\s*<([^>]*)>$/);
  const name = (bracketed ? bracketed[1] : value?.includes("@") ? "" : value)?.replace(/^"|"$/g, "").trim();
  const address = (bracketed ? bracketed[2] : value?.includes("@") ? value : undefined)?.trim();
  if (address && address.toLowerCase() !== user.toLowerCase() && !warnedAboutSender) {
    warnedAboutSender = true;
    console.warn("[mail] MAIL_FROM uses a different address than SMTP_USER, so mail is sent from SMTP_USER.");
  }
  return { name: name || "MAD.", address: user };
}
