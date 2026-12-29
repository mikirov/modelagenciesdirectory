import { expect, test } from "@playwright/test";
import { mailLink, newEmail, newVisitor, PASSWORD, register, signIn, totp, turnOnTwoFactor } from "./helpers";
import { onStaging } from "../staging/target";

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
  await expect(other).toHaveURL(/\/auth\?mode=sign-in/);

  await signIn(other, email);
  await other.getByLabel("6-digit code").fill("000000");
  await other.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(other.getByRole("alert").filter({ hasText: "That code is not right" })).toBeVisible();
  await other.getByLabel("6-digit code").fill(totp(secret));
  await other.getByRole("button", { name: "Continue", exact: true }).click();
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
  await page.getByLabel(/I accept the terms of use/).check();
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
  await expect(first).toHaveURL(/\/auth\?mode=sign-in/);
  await page.goto(link);
  await expect(page.getByText("This link no longer works")).toBeVisible();
});

test("sign-in never sends people to another site", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("redirect");
  await register(page, email);
  for (const path of [
    "/sign-in?next=https://evil.example",
    "/sign-in?next=//evil.example",
    "/auth?mode=sign-in&next=https://evil.example",
    "/auth?mode=sign-in&next=//evil.example",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL((url) => url.pathname === "/app/apply" && !url.hostname.includes("evil"));
  }
});

test("the combined auth page defaults to sign-in and switches modes with the same next", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();

  await page.goto("/auth");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Create an account to apply" })).toHaveAttribute("href", "/auth?mode=sign-up");

  await page.getByLabel("Email address").fill("nobody@example.test");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toHaveCount(0);
  await page.getByRole("button", { name: "Use a different email" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveCount(0);

  await page.getByRole("link", { name: "Create an account to apply" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/auth" && url.searchParams.get("mode") === "sign-up" && !url.searchParams.has("next"));
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/auth?mode=sign-in");

  const next = "/app/apply/photographer";
  await page.goto(`/auth?mode=sign-up&next=${encodeURIComponent(next)}`);
  await expect(page.getByRole("heading", { level: 1, name: "Create your account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toHaveCount(0);
  await expect(page.getByLabel("Full name")).toBeVisible();
  await expect(page.getByLabel(/I accept the terms of use/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute(
    "href",
    `/auth?mode=sign-in&next=${encodeURIComponent(next)}`,
  );

  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/auth" && url.searchParams.get("mode") === "sign-in" && url.searchParams.get("next") === next);
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByRole("link", { name: "Create an account to apply" })).toHaveAttribute(
    "href",
    `/auth?mode=sign-up&next=${encodeURIComponent(next)}`,
  );
});

test("the old sign-in and sign-up addresses redirect to the combined page with their query", async ({ request, baseURL }) => {
  const signIn = await request.get("/sign-in?next=%2Fapp%2Fapply%2Fphotographer&error=access_denied&verified=1&ignored=1", { maxRedirects: 0 });
  expect(signIn.status()).toBeGreaterThanOrEqual(300);
  expect(signIn.status()).toBeLessThan(400);
  const signInUrl = new URL(signIn.headers().location!, baseURL);
  expect(signInUrl.pathname).toBe("/auth");
  expect(Object.fromEntries(signInUrl.searchParams)).toEqual({
    mode: "sign-in",
    next: "/app/apply/photographer",
    error: "access_denied",
    verified: "1",
  });

  const signUp = await request.get("/sign-up?next=%2Fapp%2Fapply%2Fphotographer&ignored=1", { maxRedirects: 0 });
  expect(signUp.status()).toBeGreaterThanOrEqual(300);
  expect(signUp.status()).toBeLessThan(400);
  const signUpUrl = new URL(signUp.headers().location!, baseURL);
  expect(signUpUrl.pathname).toBe("/auth");
  expect(Object.fromEntries(signUpUrl.searchParams)).toEqual({
    mode: "sign-up",
    next: "/app/apply/photographer",
  });
});

test("the combined auth page shows verified and error notices", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/auth?mode=sign-in&verified=1");
  await expect(page.getByText("Your email address is confirmed.")).toBeVisible();
  await page.goto("/auth?mode=sign-in&error=access_denied");
  await expect(page.getByText("Sign-in was cancelled.")).toBeVisible();
  await page.goto("/auth?mode=sign-in&error=suspended");
  await expect(page.getByText("This account is suspended. Contact support for details.")).toBeVisible();
});

test("signing up through the combined page lands on the chosen role form", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("combined-role");
  await page.goto(`/auth?mode=sign-up&next=${encodeURIComponent("/app/apply/photographer")}`);
  await page.getByLabel("Full name").fill("Synthetic Photographer");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel(/I accept the terms of use/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  await page.goto(await mailLink(email, /Confirm your email/));
  await expect(page).toHaveURL(/\/app\/apply\/photographer$/);
  await expect(page.getByRole("button", { name: "Submit application" })).toBeVisible();
});

test("the password can be shown and hidden while signing up, signing in and choosing a new one", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  async function checkToggle(label: string) {
    const field = page.getByLabel(label);
    await field.fill(PASSWORD);
    await expect(field).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(field).toHaveAttribute("type", "text");
    await expect(field).toHaveValue(PASSWORD);
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(field).toHaveAttribute("type", "password");
    await expect(field).toHaveValue(PASSWORD);
  }
  await page.goto("/auth?mode=sign-up");
  await checkToggle("Password");
  await page.goto("/auth?mode=sign-in");
  await page.getByLabel("Email address").fill(newEmail("toggle"));
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await checkToggle("Password");
  await page.goto("/reset-password?token=synthetic");
  await checkToggle("New password");
});

test("password managers get the email address along with the password", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("keychain");
  await page.goto("/auth?mode=sign-up");
  await expect(page.getByLabel("Email address")).toHaveAttribute("autocomplete", "username");
  await page.goto("/auth?mode=sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.locator('form:has(input[type="password"]) input[autocomplete="username"]')).toHaveValue(email);
});

test("signing in through the combined page returns to the chosen destination", async ({ browser }) => {
  const email = newEmail("combined-sign-in");
  await register(await (await newVisitor(browser)).newPage(), email, "Synthetic Returning");
  const page = await (await newVisitor(browser)).newPage();
  await page.goto(`/auth?mode=sign-in&next=${encodeURIComponent("/app/apply/photographer")}`);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/apply\/photographer$/);
  await expect(page.getByRole("button", { name: "Submit application" })).toBeVisible();
});

test("the confirmation email can be sent again from the page that asks for it", async ({ browser }) => {
  test.skip(onStaging, "Reads the local mail folder.");
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("resend");
  await page.clock.install();
  await page.goto("/sign-up?next=%2Fapp%2Fapply%2Fphotographer");
  await page.getByLabel("Full name").fill("Synthetic Resend");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel(/I accept the terms of use/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  const first = await mailLink(email, /Confirm your email/);
  await expect(page.getByRole("button", { name: /^Send the email again in 0:\d\d$/ })).toBeDisabled();
  await page.waitForTimeout(1100);
  await page.clock.fastForward(60_000);
  await page.getByRole("button", { name: "Send the email again", exact: true }).click();
  await expect(page.getByText("Sent again.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Send the email again in \d:\d\d$/ })).toBeDisabled();
  const second = await mailLink(email, /Confirm your email/);
  expect(second).not.toBe(first);
  await page.goto(second);
  await expect(page).toHaveURL(/\/app\/apply\/photographer$/);
});

test("a mistyped address can be corrected, and the link sent to it stops working", async ({ browser }) => {
  test.skip(onStaging, "Reads the local mail folder.");
  const page = await (await newVisitor(browser)).newPage();
  const mistyped = newEmail("mistyped");
  const correct = newEmail("corrected");
  await page.goto("/sign-up");
  await page.getByLabel("Full name").fill("Synthetic Correction");
  await page.getByLabel("Email address").fill(mistyped);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel(/I accept the terms of use/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(mistyped)).toBeVisible();
  const oldLink = await mailLink(mistyped, /Confirm your email/);

  await page.getByRole("button", { name: "Wrong address? Change it" }).click();
  await expect(page.getByLabel("Email address")).toBeFocused();
  await expect(page.getByLabel("Full name")).toHaveValue("Synthetic Correction");
  await page.getByLabel("Email address").fill(correct);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(correct)).toBeVisible();

  const stranger = await (await newVisitor(browser)).newPage();
  await stranger.goto(oldLink);
  await stranger.goto("/app");
  await expect(stranger).toHaveURL(/\/auth\?mode=sign-in/);

  await page.goto(await mailLink(correct, /Confirm your email/));
  await expect(page).toHaveURL(/\/app\/apply$/);
});
