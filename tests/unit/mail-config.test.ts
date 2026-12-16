import { afterEach, expect, spyOn, test } from "bun:test";
import { sendMail } from "@/lib/mail";

const saved = { host: process.env.SMTP_HOST, user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD };
afterEach(() => {
  process.env.SMTP_HOST = saved.host;
  process.env.SMTP_USER = saved.user;
  process.env.SMTP_PASSWORD = saved.pass;
});

test("a server without a user or password sends nothing and says why", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  for (const [user, pass] of [["", "secret"], ["mad@example.org", ""]]) {
    process.env.SMTP_HOST = "smtp.example.org";
    process.env.SMTP_USER = user;
    process.env.SMTP_PASSWORD = pass;
    expect(await sendMail({ to: "someone@example.org", subject: "s", body: "b" })).toBe(false);
  }
  expect(log).toHaveBeenCalledWith("[mail] SMTP_HOST is set but SMTP_USER or SMTP_PASSWORD is missing, so no message was sent.");
  log.mockRestore();
});
