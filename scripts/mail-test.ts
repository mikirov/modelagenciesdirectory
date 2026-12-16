/**
 * Sends one plain test message with the SMTP_* and MAIL_FROM settings, and prints
 * why it failed if it does. Never prints the password.
 *
 * bun run mail:test you@example.com
 */
import { createTransport } from "nodemailer";
import { senderFor, setting } from "../lib/mail/sender";
import "./load-env";

const to = process.argv[2];
if (!to) {
  console.error("Usage: bun run mail:test <to>");
  process.exit(1);
}
const host = setting("SMTP_HOST");
const port = Number(setting("SMTP_PORT") ?? 587);
const user = setting("SMTP_USER");
const pass = setting("SMTP_PASSWORD");
const from = user ? senderFor(user, setting("MAIL_FROM")) : undefined;
console.log(`mail-test: host=${host}:${port} secure=${port === 465} user=${user ?? "(none)"} from=${from ? `"${from.name}" <${from.address}>` : "(none)"} password=${pass ? "set" : "missing"}`);
if (!host || !user || !pass) {
  console.error("SMTP_HOST, SMTP_USER and SMTP_PASSWORD must all be set.");
  process.exit(1);
}

type SmtpError = Error & { code?: string; responseCode?: number; response?: string; command?: string };
const explain = (error: unknown) => {
  const detail = error as SmtpError;
  return { name: detail.name, message: detail.message, code: detail.code, responseCode: detail.responseCode, response: detail.response, command: detail.command };
};

const transport = createTransport({ host, port, secure: port === 465, requireTLS: port !== 465, auth: { user, pass } });
try {
  await transport.verify();
  console.log("verify: OK (connected and logged in)");
} catch (error) {
  console.error("verify: FAILED", explain(error));
  process.exit(1);
}
try {
  const info = await transport.sendMail({ from, to, subject: "MAD. mail test", text: `Test message sent by scripts/mail-test.ts at ${new Date().toISOString()}.` });
  console.log("send: OK", { accepted: info.accepted, rejected: info.rejected, response: info.response, messageId: info.messageId });
} catch (error) {
  console.error("send: FAILED", explain(error));
  process.exitCode = 1;
}
