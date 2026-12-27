import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { sql } from "../e2e/fixtures";
import { PASSWORD, signIn } from "../e2e/helpers";
import { Inbox, inboxAddress } from "./inbox";

/**
 * Real email, end to end: staging sends through Zoho and the test reads the site's own
 * mailbox over IMAP. Opt in with INBOX_E2E=1; it needs IMAP turned on for that mailbox.
 */
const NEW_PASSWORD = "inbox-test-new-password-0001";

test("the confirmation and password-reset emails arrive and their links work", async ({ page }) => {
  test.skip(process.env.INBOX_E2E !== "1", "Opt in with INBOX_E2E=1 (reads the real mailbox over IMAP).");
  test.setTimeout(300_000);
  const email = inboxAddress(`e2e-${randomUUID().slice(0, 8)}`);
  const inbox = new Inbox();
  await inbox.open();
  try {
    await page.goto("/sign-up");
    await page.getByLabel("Full name").fill("Synthetic Inbox Test");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByLabel(/I accept the terms of use/).check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Check your inbox")).toBeVisible();

    await page.goto(await inbox.link(email, /confirm/i, /verify-email\?token=/));
    await expect(page).toHaveURL(/\/app/);
    const [user] = await sql<{ email_verified: boolean }[]>`select email_verified from users where email = ${email}`;
    expect(user?.email_verified).toBe(true);
    await page.screenshot({ path: "test-results/staging/inbox-1-confirmed.png", fullPage: true });

    await page.context().clearCookies({ name: /session|two_factor/ });
    await page.goto("/forgot-password");
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Send the link" }).click();
    await expect(page.getByText("Check your inbox")).toBeVisible();
    await page.goto(await inbox.link(email, /password/i, /reset-password/));
    await page.getByLabel("New password").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.getByText("Your password is changed")).toBeVisible();
    await signIn(page, email, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/app/);
    await page.screenshot({ path: "test-results/staging/inbox-2-reset.png", fullPage: true });
  } finally {
    await inbox.close();
    await sql`delete from users where email = ${email}`.catch((error: Error) => console.log(`Could not delete ${email}: ${error.message}`));
  }
});
