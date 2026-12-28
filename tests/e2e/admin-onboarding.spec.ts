import { expect, test, type Page } from "@playwright/test";
import { grantStaff, sql } from "./fixtures";
import { newEmail, newVirtualAuthenticator, newVisitor, PASSWORD, register, totp } from "./helpers";

async function verifiedSessions(email: string): Promise<number> {
  const [row] = await sql<{ count: number }[]>`select count(*)::int as count from sessions s join users u on u.id = s.user_id
    where u.email = ${email} and s.second_factor_verified_at is not null`;
  return row!.count;
}

async function openAdminAsNewStaff(page: Page, email: string) {
  await register(page, email, "Synthetic New Admin");
  await grantStaff(email, "super_admin");
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/app\/settings\/security\?required=1&next=%2Fadmin%2Fusers$/);
  await expect(page.getByText("Administration needs a second sign-in step.")).toBeVisible();
}

test("a new admin sets up an authenticator app and continues to the page they wanted", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("admin-onboarding-code");
  await openAdminAsNewStaff(page, email);

  await page.getByLabel("Current password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Turn on" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  expect(await verifiedSessions(email)).toBe(0);

  await page.getByLabel("6-digit code").fill(totp(secret) === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Confirm and turn on" }).click();
  await expect(page.locator("form").getByRole("alert")).toBeVisible();
  expect(await verifiedSessions(email)).toBe(0);
  const locked = await page.context().newPage();
  await locked.goto("/admin/users");
  await expect(locked).toHaveURL(/\/app\/settings\/security\?required=1/);
  await locked.close();

  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Confirm and turn on" }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await verifiedSessions(email)).toBe(1);
});

test("a new admin sets up a passkey, confirms it once and continues without signing out", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const authenticator = await newVirtualAuthenticator(page);
  test.skip(!authenticator, "Chromium virtual authenticator is not available");
  const email = newEmail("admin-onboarding-passkey");
  await openAdminAsNewStaff(page, email);

  await page.getByRole("button", { name: "Set up a passkey" }).click();
  await expect(page).toHaveURL(/\/two-factor\?next=%2Fadmin%2Fusers$/);
  expect(await verifiedSessions(email)).toBe(0);
  await expect(page.getByRole("link", { name: "Set up an authenticator app instead" })).toBeVisible();

  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await verifiedSessions(email)).toBe(1);
  await authenticator!.dispose();
});

test("the setup page continues only within this site, and only for staff", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("admin-onboarding-member");
  await register(page, email, "Synthetic Member");
  await page.goto("/app/settings/security?required=1&next=/admin");
  await expect(page.getByRole("heading", { name: "Two-factor sign-in" })).toBeVisible();
  await expect(page.getByText("Administration needs a second sign-in step.")).toHaveCount(0);

  await grantStaff(email, "super_admin");
  await page.goto(`/app/settings/security?required=1&next=${encodeURIComponent("https://example.com/")}`);
  await page.getByLabel("Current password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Turn on" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Confirm and turn on" }).click();
  await expect(page).toHaveURL(/\/admin$/);
});
