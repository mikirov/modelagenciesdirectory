import { afterEach, beforeEach, expect, mock, test } from "bun:test";

const host = "staging.modelagenciesdirectory.com";
const token = "SyntheticShareToken0000000000000";
const access = `_vercel_jwt=x.${Buffer.from(JSON.stringify({ bypass: token, aud: host })).toString("base64url")}.x`;
let current: Headers | null = null;
const sent: Array<{ text: string; html: string }> = [];

mock.module("next/headers", () => ({
  headers: async () => {
    if (!current) throw new Error("headers was called outside a request scope");
    return current;
  },
}));
mock.module("nodemailer", () => ({ createTransport: () => ({ sendMail: async (message: { text: string; html: string }) => void sent.push(message) }) }));
const { sendMail } = await import("@/lib/mail");
const { shareTokenOf, withShareToken } = await import("@/lib/auth/vercel-share");

const NAMES = ["SITE_URL", "SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "VERCEL_ENV"] as const;
const saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
beforeEach(() => {
  Object.assign(process.env, { SITE_URL: `https://${host}`, SMTP_HOST: "smtp.example.org", SMTP_USER: "mad@example.org", SMTP_PASSWORD: "synthetic", VERCEL_ENV: "preview" });
  sent.length = 0;
});
afterEach(() => {
  current = null;
  for (const name of NAMES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

const deliver = async (url: string) => {
  expect(await sendMail({ to: "someone@gmail.com", subject: "s", body: "b", action: { label: "Open", url } })).toBe(true);
  return sent.at(-1)!;
};

test("an email link opens on staging for someone without access of their own", async () => {
  current = new Headers({ cookie: access });
  const message = await deliver(`https://${host}/app/membership`);
  expect(message.text).toContain(`https://${host}/app/membership?_vercel_share=${token}`);
  expect(message.html).toContain(`/app/membership?_vercel_share=${token}`);
});

test("the live site, other addresses and jobs without a request send plain links", async () => {
  expect((await deliver(`https://${host}/app/membership`)).text).not.toContain(token);
  current = new Headers({ cookie: access });
  expect((await deliver("https://elsewhere.example.org/app")).text).not.toContain(token);
  process.env.VERCEL_ENV = "production";
  expect((await deliver(`https://${host}/app/membership`)).text).not.toContain(token);
});

test("a payment webhook uses the token the buyer had at checkout, also for links in the text", async () => {
  const bought = shareTokenOf({ headers: new Headers({ cookie: access }) });
  expect(bought).toBe(token);
  await withShareToken(bought, () => sendMail({ to: "someone@gmail.com", subject: "s", body: `Use https://${host}/withdraw, or https://elsewhere.example.org/a.`, action: { label: "Open", url: `https://${host}/app/membership` } }));
  const { text } = sent.at(-1)!;
  expect(text).toContain(`Use https://${host}/withdraw?_vercel_share=${token}, or https://elsewhere.example.org/a.`);
  expect(text).toContain(`/app/membership?_vercel_share=${token}`);
});

test("the live site neither keeps nor sends a token", async () => {
  process.env.VERCEL_ENV = "production";
  expect(shareTokenOf({ headers: new Headers({ cookie: access }) })).toBeUndefined();
  expect((await withShareToken(token, () => deliver(`https://${host}/withdraw`))).text).not.toContain(token);
});
