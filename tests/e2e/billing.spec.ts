import { expect, test } from "@playwright/test";
import { DEFAULT_PRICES, lookupKey, PRODUCTS } from "../../lib/domain/constants";
import { FakeStripe } from "../fake-stripe";
import { sql } from "./fixtures";
import { newEmail, newVisitor, register } from "./helpers";

const stripe = new FakeStripe({ port: 12998, secret: "whsec_synthetic", webhookUrl: "http://localhost:3200/api/stripe/webhook" });
test.beforeAll(async () => {
  for (const product of PRODUCTS) if (DEFAULT_PRICES[product]) stripe.addPrice(lookupKey(product), DEFAULT_PRICES[product]!);
  await stripe.listen();
});
test.afterAll(() => stripe.close());

test("pay after approval, get access, lose it when the subscription ends", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("payer");
  await register(page, email);
  await page.goto("/app/agencies");
  await expect(page).toHaveURL(/\/app\/application/);
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'freelance_model', 'browser test' from users where email = ${email}`;

  // Approved but unpaid: every member page leads back to activation.
  await page.goto("/app/agencies");
  await expect(page).toHaveURL(/\/app\/membership/);
  await expect(page.getByText("€5.99 a month")).toBeVisible();
  await page.goto("/app/membership?checkout=done");
  await expect(page.getByText("Your payment is being confirmed")).toBeVisible();
  await page.goto("/app/agencies");
  await expect(page).toHaveURL(/\/app\/membership/);

  await page.getByLabel(/Start my membership now/).check();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByText("nothing was charged")).toBeVisible();
  await page.getByLabel(/Start my membership now/).check();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page).toHaveURL(/\/app\/agencies$/);
  await expect(page.getByRole("heading", { name: "Agency directory" })).toBeVisible();
  await page.goto("/app/membership");
  await expect(page.getByText("Membership active")).toBeVisible();

  const [subscription] = [...stripe.subscriptions.values()].slice(-1);
  Object.assign(subscription!, { status: "canceled", cancellation_details: { reason: "cancellation_requested" } });
  await stripe.send("customer.subscription.deleted", subscription!);
  await page.goto("/app/agencies");
  await expect(page).toHaveURL(/\/app\/membership/);
  await expect(page.getByText("Subscription cancelled")).toBeVisible();
});
