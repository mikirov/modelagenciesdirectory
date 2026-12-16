import { expect, test } from "@playwright/test";
import { mailLink, newEmail, newVisitor, PASSWORD, register, signIn, totp, turnOnTwoFactor } from "./helpers";

test("register, confirm email, turn on two-factor, sign in with it", async ({ browser }) => {
  const context = await newVisitor(browser);
  const page = await context.newPage();
  const email = newEmail("auth");
  await register(page, email);
  const secret = await turnOnTwoFactor(page);

  const other = await (await newVisitor(browser)).newPage();
  await signIn(other, email);
  await expect(other).toHaveURL(/\/two-factor/);
  // The password alone must not open anything.
  await other.goto("/app");
  await expect(other).toHaveURL(/\/sign-in/);

  await signIn(other, email);
  await other.getByLabel("6-digit code").fill("000000");
  await other.getByRole("button", { name: "Continue" }).click();
  await expect(other.getByRole("alert").filter({ hasText: "That code is not right" })).toBeVisible();
  await other.getByLabel("6-digit code").fill(totp(secret));
  await other.getByRole("button", { name: "Continue" }).click();
  await expect(other).toHaveURL(/\/app\/apply$/);
});

test("an unconfirmed address cannot sign in, and a wrong password says so", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("unconfirmed");
  await page.goto("/sign-up");
  await page.getByLabel("Full name").fill("Synthetic Person");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Accept the terms and the privacy notice")).toBeVisible();
  await page.getByLabel(/I have read and accept/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  await signIn(page, email);
  await expect(page.getByText("Confirm your email address first")).toBeVisible();
  await signIn(page, email, "not-the-right-password");
  await expect(page.getByText("The email address or password is not right.")).toBeVisible();
});

test("password reset works once and signs out other devices", async ({ browser }) => {
  const email = newEmail("reset");
  const first = await (await newVisitor(browser)).newPage();
  await register(first, email);
  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send the link" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  const link = await mailLink(email, /Choose a new password/);
  await page.goto(link);
  await page.getByLabel("New password").fill("another-synthetic-password");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByText("Your password is changed")).toBeVisible();
  await first.goto("/app");
  await expect(first).toHaveURL(/\/sign-in/);
  await page.goto(link);
  await expect(page.getByText("This link no longer works")).toBeVisible();
});

test("sign-in never sends people to another site", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("redirect");
  await register(page, email);
  await page.goto("/sign-in?next=https://evil.example");
  await expect(page).toHaveURL((url) => url.pathname === "/app/apply" && !url.hostname.includes("evil"));
  await page.goto("/sign-in?next=//evil.example");
  await expect(page).toHaveURL((url) => url.pathname === "/app/apply" && !url.hostname.includes("evil"));
});
