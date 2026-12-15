import { createHmac, randomInt, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const PASSWORD = "synthetic-long-password";
export const newEmail = (label: string) => `${label}-${randomUUID().slice(0, 8)}@example.test`;

/** Each visitor gets their own address, so rate limits do not leak between tests. */
export function newVisitor(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}): Promise<BrowserContext> {
  return browser.newContext({ ...options, extraHTTPHeaders: { "x-forwarded-for": `10.${randomInt(255)}.${randomInt(255)}.${randomInt(255)}` } });
}

/** Local builds write email to ./.mail. Returns the newest link sent to an address. */
export async function mailLink(to: string, matching: RegExp = /./): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const names = (await readdir(".mail").catch(() => [])).filter((name) => name.includes(to)).sort().reverse();
    for (const name of names) {
      const mail = JSON.parse(await readFile(`.mail/${name}`, "utf8")) as { subject: string; action?: { url: string } };
      if (mail.action && matching.test(mail.subject)) return mail.action.url;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No message to ${to}`);
}

export async function register(page: Page, email: string, name = "Synthetic Person", next?: string) {
  await page.goto(next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel(/I have read and accept/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  await page.goto(await mailLink(email, /Confirm your email/));
  await expect(page).toHaveURL((url) => url.pathname.startsWith(next ?? "/app"));
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Standard time-based code (RFC 6238), as an authenticator app would show it. */
export function totp(secret: string, now = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.replace(/=+$/, "")].map((char) => alphabet.indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[19]! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export async function turnOnTwoFactor(page: Page): Promise<string> {
  await page.goto("/app/settings/security");
  await page.getByLabel("Current password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Turn on" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Confirm and turn on" }).click();
  await expect(page.getByText("Two-factor sign-in is on.")).toBeVisible();
  return secret;
}
