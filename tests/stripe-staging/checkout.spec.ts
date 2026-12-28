import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import postgres from "postgres";
import { expect, test, type BrowserContext, type Locator } from "@playwright/test";
import { PASSWORD, signIn } from "../e2e/helpers";
import { sandboxPrice } from "../sandbox-price";

config({ path: ".env.local", quiet: true });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const shots = "test-results/stripe-staging";
const email = `stripe-staging-${randomUUID().slice(0, 8)}@example.test`;
const bypass = process.env.VERCEL_BYPASS;

test.afterAll(() => sql.end());

async function fillIfVisible(field: Locator, value: string) {
  if (await field.isVisible().catch(() => false) && await field.isEditable().catch(() => false)) await field.fill(value);
}

async function bypassProtection(context: BrowserContext, origin: string) {
  await context.route(`${origin}/**`, (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-vercel-protection-bypass": bypass!, "x-vercel-set-bypass-cookie": "true" } }));
}

async function waitForUser() {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const [user] = await sql`select id from users where email = ${email}`;
    if (user) return user.id as string;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error("The account registered on staging is not in the DATABASE_URL database: staging uses a different database.");
}

test("staging: Stripe sandbox checkout activates the membership", async ({ browser, baseURL }) => {
  expect(bypass, "VERCEL_BYPASS must be set").toBeTruthy();
  console.log(`Synthetic account: ${email}`);
  const price = await sandboxPrice("represented_model");
  const context = await browser.newContext();
  await bypassProtection(context, new URL(baseURL!).origin);
  const page = await context.newPage();

  await page.goto("/sign-up");
  await page.getByLabel("Full name").fill("Synthetic Checkout");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel(/I accept the terms of use/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();

  const userId = await waitForUser();
  await sql`update users set email_verified = true where id = ${userId}`;
  await sql`insert into user_roles (user_id, role, granted_by) values (${userId}, 'represented_model', 'stripe staging test')`;
  await signIn(page, email);
  await expect(page).toHaveURL(/\/app/);

  await page.goto("/app/membership");
  await expect(page.getByText(`${price} a month`)).toBeVisible();
  await page.screenshot({ path: `${shots}/1-price.png`, fullPage: true });

  await page.getByLabel(/Start my membership now/).check();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
  const form = page.frameLocator("iframe[src*='componentName=paymentForm']");
  await expect(page.getByText(price).first()).toBeVisible({ timeout: 60_000 });
  await form.getByRole("button", { name: "Card", exact: true }).click();
  await fillIfVisible(form.locator("#linkAuthentication-emailInput"), email);
  await form.locator("#payment-numberInput").fill("4242 4242 4242 4242");
  await form.locator("#payment-expiryInput").fill("12 / 34");
  await form.locator("#payment-cvcInput").fill("123");
  await fillIfVisible(form.locator("#payment-nameInput"), "Synthetic Checkout");
  const country = form.locator("#payment-countryInput");
  if (await country.isVisible().catch(() => false)) await country.selectOption("DE");
  await fillIfVisible(form.locator("#payment-postalCodeInput"), "10115");
  await page.screenshot({ path: `${shots}/2-stripe-checkout.png`, fullPage: true });

  await form.getByRole("button", { name: /^(Pay and subscribe|Subscribe)$/ }).click();
  await page.waitForURL(/\/app\/(?:agencies|membership)/, { timeout: 90_000 });
  await page.screenshot({ path: `${shots}/3-returned.png`, fullPage: true });

  const deadline = Date.now() + 90_000;
  while (!(await page.getByRole("heading", { name: "Agency directory" }).isVisible().catch(() => false))) {
    if (Date.now() > deadline) break;
    if (await page.getByText("Membership active").isVisible().catch(() => false)) await page.goto("/app/agencies");
    else { await page.waitForTimeout(4_000); await page.reload(); }
  }
  const rows = await sql`select status, product, current_period_end from memberships where user_id = ${userId}`;
  console.log("memberships rows:", JSON.stringify(rows));
  await expect(page.getByRole("heading", { name: "Agency directory" })).toBeVisible();
  await page.goto("/app/membership");
  await expect(page.getByText("Membership active")).toBeVisible();
  await expect(page.getByText(/Renews on /)).toBeVisible();
  await page.screenshot({ path: `${shots}/4-active.png`, fullPage: true });
  expect(rows).toHaveLength(1);
  expect(rows[0]!.status).toBe("active");

  await page.getByRole("button", { name: "Manage or cancel" }).click();
  await page.waitForURL(/billing\.stripe\.com/, { timeout: 60_000 });
  await expect(page.getByText("MAD. Represented Model membership")).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: `${shots}/5-billing-portal.png`, fullPage: true });

  await page.goto("/withdraw");
  await expect(page.getByLabel(/email/i).first()).toBeVisible();
  await page.screenshot({ path: `${shots}/6-withdraw.png`, fullPage: true });
});
