import { createHmac, randomInt, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import type { CDPSession } from "playwright-core";
import { sql } from "./fixtures";
import { onStaging, runPrefix, STAGING_URL } from "../staging/target";

export const PASSWORD = "synthetic-long-password";
export const newEmail = (label: string) => `${onStaging ? runPrefix() : ""}${label}-${randomUUID().slice(0, 8)}@example.test`;

/** Each visitor gets their own address, so rate limits do not leak between tests. */
export function newVisitor(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}): Promise<BrowserContext> {
  // Vercel replaces the header, and on other hosts such as Stripe's it makes the browser refuse their scripts.
  if (onStaging) return browser.newContext(options);
  return browser.newContext({ ...options, extraHTTPHeaders: { "x-forwarded-for": `10.${randomInt(255)}.${randomInt(255)}.${randomInt(255)}` } });
}

/** Local builds write email to ./.mail. Returns the newest link sent to an address. */
export async function mailLink(to: string, matching: RegExp = /./): Promise<string> {
  if (onStaging) return stagingMailLink(to, matching);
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
  await page.getByLabel(/I accept the terms of use/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  if (onStaging) {
    await confirmOnStaging(email);
    await signIn(page, email);
    // Seen once on staging: a generic "That did not work" straight after the address was confirmed.
    if (!(await page.waitForURL(/\/app/, { timeout: 15_000 }).then(() => true, () => false))) await signIn(page, email);
    await expect(page).toHaveURL(/\/app/);
    if (next) await page.goto(next);
  } else {
    await page.goto(await mailLink(email, /Confirm your email/));
  }
  await expect(page).toHaveURL((url) => url.pathname.startsWith(next ?? "/app"));
}

/**
 * Staging sends real mail, but example.test has no inbox. The address is confirmed
 * in the database, and a password-reset link is rebuilt from its stored token.
 */
async function confirmOnStaging(email: string) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const [user] = await sql`update users set email_verified = true where email = ${email} returning id`;
    if (user) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${email} registered on staging but is not in the DATABASE_URL database: staging uses another database.`);
}

async function stagingMailLink(to: string, matching: RegExp): Promise<string> {
  if (!/password/i.test(matching.source)) throw new Error(`On staging only password-reset links can be rebuilt, not ${matching}.`);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const [row] = await sql<{ identifier: string }[]>`select v.identifier from verifications v join users u on u.id = v.value
      where u.email = ${to} and v.identifier like 'reset-password:%' order by v.created_at desc limit 1`;
    if (row) return `${STAGING_URL}/api/auth/reset-password/${row.identifier.slice("reset-password:".length)}?callbackURL=${encodeURIComponent("/reset-password")}`;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No password-reset token for ${to}`);
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/sign-in");
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(async () => {
    if (await next.isVisible()) {
      await page.getByLabel("Email address").fill(email);
      await next.click();
    }
    await expect(page.getByLabel("Password")).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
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

export interface VirtualAuthenticator {
  id: string;
  dispose: () => Promise<void>;
}

/** Chromium's built-in virtual authenticator, so WebAuthn can run in tests. Returns null when unavailable. */
export async function newVirtualAuthenticator(page: Page): Promise<VirtualAuthenticator | null> {
  let client: CDPSession | undefined;
  try {
    const session = await page.context().newCDPSession(page);
    client = session;
    await session.send("WebAuthn.enable");
    const { authenticatorId } = await session.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    return {
      id: authenticatorId,
      dispose: async () => {
        await session.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId }).catch(() => {});
        await session.detach().catch(() => {});
      },
    };
  } catch {
    await client?.detach().catch(() => {});
    return null;
  }
}
