/**
 * Sends one plain test message with the SMTP_* and MAIL_FROM settings, and prints
 * why it failed if it does. Never prints the password.
 *
 * bun run mail:test you@example.com
 */
import { createTransport } from "nodemailer";
import "./load-env";

const to = process.argv[2];
if (!to) {
  console.error("Usage: bun run mail:test <to>");
  process.exit(1);
}
const host = process.env.SMTP_HOST;
const port = Number(process.env.SMTP_PORT ?? 587);
const user = process.env.SMTP_USER;
const from = process.env.MAIL_FROM ?? user;
console.log(`mail-test: host=${host}:${port} secure=${port === 465} user=${user ?? "(none)"} from=${from ?? "(none)"} password=${process.env.SMTP_PASSWORD ? "set" : "missing"}`);
if (!host || !process.env.SMTP_PASSWORD) {
  console.error("SMTP_HOST and SMTP_PASSWORD must both be set.");
  process.exit(1);
}

type SmtpError = Error & { code?: string; responseCode?: number; response?: string; command?: string };
const explain = (error: unknown) => {
  const detail = error as SmtpError;
  return { name: detail.name, message: detail.message, code: detail.code, responseCode: detail.responseCode, response: detail.response, command: detail.command };
};

const transport = createTransport({ host, port, secure: port === 465, requireTLS: port !== 465, auth: { user, pass: process.env.SMTP_PASSWORD } });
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
