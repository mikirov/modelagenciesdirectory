import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import postgres from "postgres";
import { expect, test, type Locator } from "@playwright/test";
import { newVisitor, register } from "../e2e/helpers";
import { sandboxPrice } from "../sandbox-price";

config({ path: ".env.local", quiet: true });
const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
const shots = "test-results/stripe-sandbox";
const email = `stripe-e2e-${randomUUID().slice(0, 8)}@example.test`;

test.afterAll(() => sql.end());

async function fillIfVisible(field: Locator, value: string) {
  if (await field.isVisible().catch(() => false) && await field.isEditable().catch(() => false)) await field.fill(value);
}

test("real Stripe sandbox checkout activates the membership", async ({ browser }) => {
  console.log(`Synthetic account: ${email}`);
  const price = await sandboxPrice("represented_model");
  const page = await (await newVisitor(browser)).newPage();
  await register(page, email, "Synthetic Checkout");

  await sql`insert into user_roles (user_id, role, granted_by) select id, 'represented_model', 'stripe sandbox test' from users where email = ${email}`;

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
  await page.waitForURL(/localhost:3000\/app\/(?:agencies|membership)/, { timeout: 90_000 });

  const deadline = Date.now() + 60_000;
  while (!(await page.getByRole("heading", { name: "Agency directory" }).isVisible().catch(() => false))) {
    if (Date.now() > deadline) break;
    if (await page.getByText("Membership active").isVisible().catch(() => false)) await page.goto("/app/agencies");
    else { await page.waitForTimeout(3_000); await page.reload(); }
  }
  await expect(page.getByRole("heading", { name: "Agency directory" })).toBeVisible();
  await page.goto("/app/membership");
  await expect(page.getByText("Membership active")).toBeVisible();
  await expect(page.getByText(/Renews on /)).toBeVisible();
  await page.screenshot({ path: `${shots}/3-active.png`, fullPage: true });

  const rows = await sql`select m.status, m.product, m.current_period_end from memberships m join users u on u.id = m.user_id where u.email = ${email}`;
  console.log("memberships rows:", JSON.stringify(rows));
  expect(rows).toHaveLength(1);
  expect(rows[0]!.status).toBe("active");
  expect(rows[0]!.product).toBe("represented_model");

  await page.context().setExtraHTTPHeaders({});
  await page.getByRole("button", { name: "Manage or cancel" }).click();
  await page.waitForURL(/billing\.stripe\.com/, { timeout: 60_000 });
  await expect(page.getByText("MAD. Represented Model membership")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(price).first()).toBeVisible();
  await page.screenshot({ path: `${shots}/4-billing-portal.png`, fullPage: true });
});
