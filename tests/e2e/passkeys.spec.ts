import { expect, test, type Page } from "@playwright/test";
import { grantStaff, sql } from "./fixtures";
import { newEmail, newVirtualAuthenticator, newVisitor, PASSWORD, register, turnOnTwoFactor } from "./helpers";

async function addPasskey(page: Page, name: string) {
  await page.goto("/app/settings/security");
  await expect(page.getByRole("heading", { name: /Passkeys/ })).toBeVisible();
  await page.getByLabel(/Passkey name/).fill(name);
  await page.getByRole("button", { name: "Set up a passkey" }).click();
  await expect(page.getByText(name)).toBeVisible();
}

test("a member can add and remove a passkey from an older session", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const authenticator = await newVirtualAuthenticator(page);
  test.skip(!authenticator, "Chromium virtual authenticator is not available");

  const email = newEmail("passkey");
  await register(page, email, "Synthetic Passkey");
  await sql`update sessions set created_at = now() - interval '1 hour' where user_id = (select id from users where email = ${email})`;

  await page.goto("/app/settings/security");
  await expect(page.getByRole("heading", { name: /Passkeys/ })).toBeVisible();
  await expect(page.getByText("Recommended", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up a passkey" })).toBeVisible();
  const passkeyBox = await page.getByRole("heading", { name: /Passkeys/ }).boundingBox();
  const twoFactorBox = await page.getByRole("heading", { name: "Two-factor sign-in" }).boundingBox();
  expect(passkeyBox!.y).toBeLessThan(twoFactorBox!.y);

  await page.getByLabel(/Passkey name/).fill("Test laptop");
  await page.getByRole("button", { name: "Set up a passkey" }).click();
  await expect(page.getByText("Passkey added.")).toBeVisible();
  await expect(page.getByText("Test laptop")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Test laptop" })).toBeVisible();

  await page.getByRole("button", { name: "Remove Test laptop" }).click();
  await expect(page.getByText("Remove this passkey? You will not be able to sign in with it on this device.")).toBeVisible();
  await page.getByRole("button", { name: "Remove passkey" }).click();
  await expect(page.getByText("Passkey removed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up a passkey" })).toBeVisible();

  await authenticator!.dispose();
});

test("a member with two-factor on can sign in with a passkey and returns to the chosen destination", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const authenticator = await newVirtualAuthenticator(page);
  test.skip(!authenticator, "Chromium virtual authenticator is not available");

  const email = newEmail("passkey-signin");
  await register(page, email, "Synthetic Passkey");
  await turnOnTwoFactor(page);
  await addPasskey(page, "Sign-in key");

  await page.context().clearCookies({ name: /^(?!_vercel)/ });
  await page.goto(`/auth?mode=sign-in&next=${encodeURIComponent("/app/application")}`);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/application$/);
  await expect(page.getByRole("heading", { level: 1, name: "Your application" })).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await expect(page.getByLabel("6-digit code")).toHaveCount(0);

  await authenticator!.dispose();
});

test("a cancelled passkey sign-in shows a friendly error and falls back to password", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const authenticator = await newVirtualAuthenticator(page);
  test.skip(!authenticator, "Chromium virtual authenticator is not available");
  const email = newEmail("passkey-cancelled");
  await register(page, email, "Synthetic Passkey");
  await addPasskey(page, "Cancelled key");
  await page.context().clearCookies({ name: /^(?!_vercel)/ });
  await page.goto(`/auth?mode=sign-in&next=${encodeURIComponent("/app/application")}`);
  await page.evaluate(() => {
    navigator.credentials.get = () => Promise.reject(new DOMException("The operation either timed out or was not allowed.", "NotAllowedError"));
  });

  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Passkey sign-in was cancelled." })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/auth" && url.searchParams.get("next") === "/app/application");
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).not.toHaveAttribute("aria-busy", "true");
  await expect(page.getByLabel("Password")).toHaveCount(0);

  await page.getByRole("button", { name: "Use a password instead" }).click();
  await expect(page.getByLabel("Password")).toBeVisible();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/application$/);

  await authenticator!.dispose();
});

test("staff passkey sign-in opens admin while a password-only session stays locked", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const authenticator = await newVirtualAuthenticator(page);
  test.skip(!authenticator, "Chromium virtual authenticator is not available");

  const email = newEmail("staff-passkey-signin");
  await register(page, email, "Synthetic Staff");
  await grantStaff(email, "super_admin");
  await addPasskey(page, "Staff sign-in key");

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/two-factor\?next=%2Fadmin$/);

  await page.context().clearCookies({ name: /^(?!_vercel)/ });
  await page.goto(`/auth?mode=sign-in&next=${encodeURIComponent("/admin")}`);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();

  const [counts] = await sql<{ strong: number }[]>`
    select count(*) filter (where s.second_factor_verified_at is not null)::int as strong
    from sessions s join users u on u.id = s.user_id where u.email = ${email}
  `;
  expect(counts?.strong).toBe(1);

  await authenticator!.dispose();
});

test("a network failure while adding a passkey clears busy and shows an error", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("passkey-offline");
  await register(page, email, "Synthetic Offline");

  await page.goto("/app/settings/security");
  await expect(page.getByRole("heading", { name: /Passkeys/ })).toBeVisible();
  const pattern = "**/api/auth/passkey/generate-register-options*";
  await page.route(pattern, (route) => route.abort());
  await page.getByRole("button", { name: "Set up a passkey" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The connection dropped" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up a passkey" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Set up a passkey" })).not.toHaveAttribute("aria-busy", "true");
  await page.unroute(pattern);
});

test("staff without TOTP are told to turn it on before removing their last passkey", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const authenticator = await newVirtualAuthenticator(page);
  test.skip(!authenticator, "Chromium virtual authenticator is not available");

  const email = newEmail("staff-passkey");
  await register(page, email, "Synthetic Staff");
  await grantStaff(email, "super_admin");

  await page.goto("/app/settings/security");
  await page.getByLabel(/Passkey name/).fill("Staff key");
  await page.getByRole("button", { name: "Set up a passkey" }).click();
  await expect(page.getByText("Staff key")).toBeVisible();
  await expect(page.getByText("Turn on TOTP first to remove your last passkey.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Staff key" })).toBeDisabled();

  await authenticator!.dispose();
});
