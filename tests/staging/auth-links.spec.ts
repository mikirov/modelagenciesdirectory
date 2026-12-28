import { SignJWT } from "jose";
import { expect, test, type Page } from "@playwright/test";
import { sql } from "../e2e/fixtures";
import { mailLink, newEmail, newVisitor, PASSWORD, register, signIn, totp } from "../e2e/helpers";
import { STAGING_URL, stagingDatabaseUrl } from "./target";

const NEW_PASSWORD = "another-synthetic-staging-password";

/**
 * Better Auth does not store email confirmation links: each is a token signed with
 * BETTER_AUTH_SECRET. Staging shares that secret with .env.local, so the test signs the
 * same token the email would carry and opens the real confirmation address.
 */
async function confirmationLink(email: string): Promise<string> {
  stagingDatabaseUrl();
  const [user] = await sql<{ id: string }[]>`select id from users where email = ${email}`;
  const token = await new SignJWT({ email, userId: user!.id }).setProtectedHeader({ alg: "HS256" }).setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + 3600).sign(new TextEncoder().encode(process.env.BETTER_AUTH_SECRET));
  return `${STAGING_URL}/api/auth/verify-email?token=${token}&callbackURL=${encodeURIComponent("/app")}`;
}

/** A code is accepted once per 30-second step, so the next sign-in waits for a fresh one. */
async function freshCode(page: Page, secret: string): Promise<string> {
  const used = totp(secret);
  while (totp(secret) === used) await page.waitForTimeout(1_000);
  return totp(secret);
}

async function turnOnTwoFactorWithBackupCodes(page: Page): Promise<{ secret: string; backupCodes: string[] }> {
  await page.goto("/app/settings/security");
  await page.getByLabel("Current password").first().fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Turn on" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  const backupCodes = (await page.getByRole("heading", { name: "Save your backup codes" }).locator("xpath=..").getByRole("listitem").allTextContents()).map((code) => code.trim());
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Confirm and turn on" }).click();
  await expect(page.getByText("Two-factor sign-in is on.")).toBeVisible();
  return { secret, backupCodes };
}

test("registration: the emailed confirmation link confirms the account and signs it in", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("register");
  await page.goto("/sign-up");
  await page.getByLabel("Full name").fill("Synthetic Registration");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel(/I accept the terms of use/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  await page.screenshot({ path: "test-results/staging/auth-1-check-inbox.png", fullPage: true });

  await signIn(page, email);
  await expect(page.getByText("Confirm your email address first")).toBeVisible();

  await page.goto(await confirmationLink(email));
  await expect(page).toHaveURL(/\/app/);
  const [user] = await sql<{ email_verified: boolean }[]>`select email_verified from users where email = ${email}`;
  expect(user!.email_verified).toBe(true);
  await page.screenshot({ path: "test-results/staging/auth-2-confirmed.png", fullPage: true });

  await page.context().clearCookies({ name: /session|two_factor/ });
  await signIn(page, email);
  await expect(page).toHaveURL(/\/app/);
});

test("forgot password, then two-factor with app codes and single-use backup codes", async ({ browser }) => {
  const email = newEmail("reset-2fa");
  const first = await (await newVisitor(browser)).newPage();
  await register(first, email, "Synthetic Reset");

  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send the link" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  await page.goto(await mailLink(email, /Choose a new password/));
  await page.getByLabel("New password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByText("Your password is changed")).toBeVisible();
  await page.screenshot({ path: "test-results/staging/auth-3-password-changed.png", fullPage: true });

  await signIn(page, email, PASSWORD);
  await expect(page.getByText("The email address or password is not right.")).toBeVisible();
  await signIn(page, email, NEW_PASSWORD);
  await expect(page).toHaveURL(/\/app/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const { secret, backupCodes } = await turnOnTwoFactorWithBackupCodes(page);
  expect(backupCodes.length).toBeGreaterThanOrEqual(5);
  await page.screenshot({ path: "test-results/staging/auth-4-two-factor-on.png", fullPage: true });

  const phone = await (await newVisitor(browser)).newPage();
  await signIn(phone, email, NEW_PASSWORD);
  await expect(phone).toHaveURL(/\/two-factor/);
  await phone.getByLabel("6-digit code").fill(totp(secret) === "000000" ? "111111" : "000000");
  await phone.getByRole("button", { name: "Continue" }).click();
  await expect(phone.getByRole("alert").filter({ hasText: "That code is not right" })).toBeVisible();
  await phone.getByLabel("6-digit code").fill(await freshCode(phone, secret));
  await phone.getByRole("button", { name: "Continue" }).click();
  await expect(phone).toHaveURL(/\/app\/apply$/);

  const lostPhone = async () => {
    const other = await (await newVisitor(browser)).newPage();
    await signIn(other, email, NEW_PASSWORD);
    await expect(other).toHaveURL(/\/two-factor/);
    await other.getByRole("link", { name: "Use a backup code instead" }).click();
    await other.getByLabel("Backup code").fill(backupCodes[0]!);
    await other.getByRole("button", { name: "Continue" }).click();
    return other;
  };
  const withBackup = await lostPhone();
  await expect(withBackup).toHaveURL(/\/app\/apply$/);
  const reused = await lostPhone();
  await expect(reused.getByText("That backup code is not right or has been used.")).toBeVisible();
  await reused.screenshot({ path: "test-results/staging/auth-5-backup-code-reused.png", fullPage: true });
});
