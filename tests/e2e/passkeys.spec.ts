import { expect, test } from "@playwright/test";
import { grantStaff, sql } from "./fixtures";
import { newEmail, newVirtualAuthenticator, newVisitor, register } from "./helpers";

test("a member can add and remove a passkey from an older session", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const authenticator = await newVirtualAuthenticator(page);
  test.skip(!authenticator, "Chromium virtual authenticator is not available");

  const email = newEmail("passkey");
  await register(page, email, "Synthetic Passkey");
  await sql`update sessions set created_at = now() - interval '1 hour' where user_id = (select id from users where email = ${email})`;

  await page.goto("/app/settings/security");
  await expect(page.getByRole("heading", { name: "Passkeys" })).toBeVisible();
  await expect(page.getByText("No passkeys yet.")).toBeVisible();

  await page.getByLabel(/Passkey name/).fill("Test laptop");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Passkey added.")).toBeVisible();
  await expect(page.getByText("Test laptop")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Test laptop" })).toBeVisible();

  await page.getByRole("button", { name: "Remove Test laptop" }).click();
  await expect(page.getByText("Remove this passkey? You will not be able to sign in with it on this device.")).toBeVisible();
  await page.getByRole("button", { name: "Remove passkey" }).click();
  await expect(page.getByText("Passkey removed.")).toBeVisible();
  await expect(page.getByText("No passkeys yet.")).toBeVisible();

  await authenticator!.dispose();
});

test("a network failure while adding a passkey clears busy and shows an error", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("passkey-offline");
  await register(page, email, "Synthetic Offline");

  await page.goto("/app/settings/security");
  await expect(page.getByRole("heading", { name: "Passkeys" })).toBeVisible();
  const pattern = "**/api/auth/passkey/generate-register-options*";
  await page.route(pattern, (route) => route.abort());
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The connection dropped" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a passkey" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Add a passkey" })).not.toHaveAttribute("aria-busy", "true");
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
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Staff key")).toBeVisible();
  await expect(page.getByText("Turn on TOTP first to remove your last passkey.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Staff key" })).toBeDisabled();

  await authenticator!.dispose();
});
