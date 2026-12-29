import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import { headers } from "next/headers";
import { createTransport, type Transporter } from "nodemailer";
import { withVercelShare } from "@/lib/auth/vercel-share";
import { siteUrl } from "@/lib/env";
import { mailText as t } from "@/lib/i18n/translate";
import { senderFor, setting } from "./sender";

export { senderFor, setting } from "./sender";

export interface Mail {
  to: string;
  name?: string;
  subject: string;
  body: string;
  action?: { label: string; url: string };
  attachments?: Array<{ filename: string; content: Buffer; contentType: string }>;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

function render(mail: Mail): { text: string; html: string } {
  const greeting = mail.name ? t("greeting", { name: mail.name }) : "";
  const text = [greeting, mail.body, mail.action ? `${mail.action.label}:\n${mail.action.url}` : "", t("signature"), t("footer")]
    .filter(Boolean).join("\n\n");
  const p = 'style="margin:0 0 18px;font:16px/1.6 Inter,Helvetica,Arial,sans-serif;color:#0b0b0b"';
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f6f3ed;padding:40px 20px">
<div style="max-width:520px;margin:0 auto">
<img src="${siteUrl()}/brand/mark-ink.png" alt="MAD." width="103" height="32" style="display:block;margin:0 0 32px">
${greeting ? `<p ${p}>${escapeHtml(greeting)}</p>` : ""}${mail.body.split("\n\n").map((part) => `<p ${p}>${escapeHtml(part).replaceAll("\n", "<br>")}</p>`).join("")}
${mail.action ? `<p style="margin:28px 0"><a href="${escapeHtml(mail.action.url)}" style="display:inline-block;background:#0b0b0b;color:#f6f3ed;text-decoration:none;border-radius:7px;padding:13px 22px;font:500 15px Inter,Helvetica,Arial,sans-serif">${escapeHtml(mail.action.label)}</a></p>` : ""}
<p style="margin:36px 0 0;border-top:1px solid #b69a6a;padding-top:18px;font:13px/1.6 Inter,Helvetica,Arial,sans-serif;color:#6b6257">${escapeHtml(t("signature"))}<br>${escapeHtml(t("footer"))}</p>
</div></body></html>`;
  return { text, html };
}

let transport: Transporter | null = null;

/** Scheduled jobs and scripts send mail without a visitor's request. */
export async function currentRequest(): Promise<{ headers: Pick<Headers, "get"> } | undefined> {
  try {
    return { headers: await headers() };
  } catch {
    return undefined;
  }
}

async function openOnStaging(mail: Mail): Promise<Mail> {
  const request = await currentRequest();
  return {
    ...mail,
    body: mail.body.replace(/https?:\/\/\S*[^\s.,;:!?)]/g, (url) => withVercelShare(url, request)),
    ...(mail.action ? { action: { ...mail.action, url: withVercelShare(mail.action.url, request) } } : {}),
  };
}

/** Names reserved for testing and examples (RFC 2606 and 6761). No mail server accepts them, so sending only bounces. */
const RESERVED = /@(?:[^@]+\.)?(?:test|example|invalid|localhost|example\.(?:com|net|org))$/i;
export const isUndeliverable = (address: string): boolean => RESERVED.test(address.trim());

/**
 * Never throws: a mail problem must not undo the action that caused it.
 * Without SMTP settings, local builds write messages to ./.mail.
 */
export async function sendMail(message: Mail): Promise<boolean> {
  const mail = await openOnStaging(message);
  const { text, html } = render(mail);
  const host = setting("SMTP_HOST");
  const user = setting("SMTP_USER");
  const pass = setting("SMTP_PASSWORD");
  if (host && (!user || !pass)) {
    console.error("[mail] SMTP_HOST is set but SMTP_USER or SMTP_PASSWORD is missing, so no message was sent.");
    return false;
  }
  if (!host) {
    if (process.env.VERCEL) {
      console.error("[mail] SMTP is not configured, so a message was not sent.");
      return false;
    }
    if (process.env.NODE_ENV === "test") return true;
    await mkdir(".mail", { recursive: true });
    await writeFile(`.mail/${Date.now()}-${mail.to.replace(/[^\w.@-]/g, "_")}.json`, JSON.stringify({ ...mail, text, attachments: mail.attachments?.map(({ filename }) => filename) }, null, 2));
    return true;
  }
  // Test accounts on a real server: nothing to deliver, and a bounce would land in the team's inbox.
  if (isUndeliverable(mail.to)) {
    console.info("[mail] Skipped a message to a reserved test domain.");
    return true;
  }
  try {
    const port = Number(setting("SMTP_PORT") ?? 587);
    transport ??= createTransport({ host, port, secure: port === 465, requireTLS: port !== 465, auth: { user, pass } });
    await transport.sendMail({ from: senderFor(user as string, setting("MAIL_FROM")), to: mail.to, subject: mail.subject, text, html, attachments: mail.attachments });
    return true;
  } catch (error) {
    // The address, credentials and content stay out of the logs.
    console.error("[mail] Sending failed:", smtpDiagnostics(error, host, setting("SMTP_PORT") ?? "587"));
    return false;
  }
}

/** Nodemailer's fields and the server's reply with addresses masked: enough to tell a login, connection or sender problem apart. */
export function smtpDiagnostics(error: unknown, host: string, port: string): string {
  const detail = (error ?? {}) as { name?: string; code?: string; responseCode?: number; command?: string; response?: string };
  const reply = detail.response?.replace(/[^\s<>"'@]+@[^\s<>"']+/g, "<address>").slice(0, 200);
  return [
    detail.name ?? "unknown error",
    detail.code && `code=${detail.code}`,
    detail.responseCode && `responseCode=${detail.responseCode}`,
    detail.command && `command=${detail.command}`,
    `host=${host}:${port}`,
    reply && `reply="${reply}"`,
  ].filter(Boolean).join(" ");
}
