import { expect, test } from "@playwright/test";
import { E2E_URL } from "../../playwright.config";
import { DEFAULT_PRICES, lookupKey, PRODUCTS } from "../../lib/domain/constants";
import { FakeStripe } from "../fake-stripe";
import { grantStaff, setSetting, sql } from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

const stripe = new FakeStripe({ port: 12998, secret: "whsec_synthetic", webhookUrl: `${E2E_URL}/api/stripe/webhook` });
test.beforeAll(async () => {
  for (const product of PRODUCTS) if (DEFAULT_PRICES[product]) stripe.addPrice(lookupKey(product), DEFAULT_PRICES[product]!);
  await stripe.listen();
});
test.afterAll(() => stripe.close());

test("pay after approval, get access, lose it when the subscription ends", async ({ browser }) => {
  let page = await (await newVisitor(browser)).newPage();
  const email = newEmail("payer");
  await register(page, email);
  await page.goto("/app/agencies");
  await expect(page).toHaveURL(/\/app\/application/);
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'freelance_model', 'browser test' from users where email = ${email}`;

  // Approved but unpaid: every member page leads back to activation.
  await page.goto("/app/agencies");
  await expect(page).toHaveURL(/\/app\/membership/);
  await expect(page.getByText("€12.00 a month")).toBeVisible();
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
  const otherTab = await page.context().newPage();
  await otherTab.goto("/app/membership");
  await otherTab.getByLabel(/Start my membership now/).check();
  await otherTab.getByRole("button", { name: "Continue to payment" }).click();
  await expect(otherTab.getByRole("button", { name: "Pay" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("This payment page has expired")).toBeVisible();
  await page.close();
  page = otherTab;
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page).toHaveURL(/\/app\/agencies$/);
  await expect(page.getByRole("heading", { name: "Agency directory" })).toBeVisible();
  await page.goto("/app/membership");
  await expect(page.getByText("Membership active")).toBeVisible();

  const [subscription] = [...stripe.subscriptions.values()].slice(-1);
  await expect(page.getByRole("button", { name: "Manage or cancel" })).toBeVisible();
  const [item] = (subscription!.items as { data: Array<{ price: Record<string, unknown> }> }).data;
  item!.price = { ...item!.price, unit_amount: 599 };
  await stripe.send("customer.subscription.updated", subscription!);
  await page.reload();
  await expect(page.getByText("€5.99 a month")).toBeVisible();
  subscription!.cancel_at_period_end = true;
  await stripe.send("customer.subscription.updated", subscription!);
  await page.reload();
  await expect(page.getByText("Changed your mind?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep my membership" })).toBeVisible();
  await page.goto("/app/notifications");
  await expect(page.getByText(/Your membership is cancelled\. You keep access until/)).toBeVisible();
  Object.assign(subscription!, { status: "canceled", cancellation_details: { reason: "cancellation_requested" } });
  await stripe.send("customer.subscription.deleted", subscription!);
  await page.goto("/app/agencies");
  await expect(page).toHaveURL(/\/app\/membership/);
  await expect(page.getByText("Subscription cancelled")).toBeVisible();
});

test("a card payment gives the member a sale document that billing staff can open too", async ({ browser }) => {
  await setSetting("sales.shop_number", "RF0000001");
  try {
    const member = await (await newVisitor(browser)).newPage();
    const email = newEmail("sale");
    await register(member, email);
    await sql`insert into user_roles (user_id, role, granted_by) select id, 'represented_model', 'browser test' from users where email = ${email}`;
    await member.goto("/app/membership");
    await member.getByLabel(/Start my membership now/).check();
    await member.getByRole("button", { name: "Continue to payment" }).click();
    await member.getByRole("button", { name: "Pay" }).click();
    await expect(member).toHaveURL(/\/app\/agencies$/);
    await stripe.send("invoice.paid", stripe.invoices[0]!);

    await member.goto("/app/membership");
    const link = member.getByRole("link", { name: /Sale document \(PDF\)/ });
    const address = (await link.getAttribute("href"))!;
    const document = await member.request.get(address);
    expect([document.status(), document.headers()["content-type"], (await document.body()).subarray(0, 5).toString()]).toEqual([200, "application/pdf", "%PDF-"]);

    const visitor = await newVisitor(browser);
    expect((await visitor.request.get(address)).status()).toBe(404);

    const staff = await (await newVisitor(browser)).newPage();
    const staffEmail = newEmail("sales-staff");
    await register(staff, staffEmail);
    await grantStaff(staffEmail, "billing_admin");
    await turnOnTwoFactor(staff);
    await staff.goto("/admin/sales");
    await expect(staff.getByRole("heading", { name: "Sale documents", level: 1 })).toBeVisible();
    await expect(staff.locator(`a[href="${address}"]`).first()).toBeVisible();
    expect((await staff.request.get(address)).status()).toBe(200);
    expect((await staff.request.get("/api/sales/audit/2026-01")).status()).toBe(404);
  } finally {
    await sql`delete from platform_settings where key = 'sales.shop_number'`;
  }
});

test("staff create one-time free codes, and an approved member uses one without a card", async ({ browser }) => {
  const staff = await (await newVisitor(browser)).newPage();
  const staffEmail = newEmail("codes-staff");
  await register(staff, staffEmail);
  await grantStaff(staffEmail, "billing_admin");
  await turnOnTwoFactor(staff);
  await staff.goto("/admin/discount-codes");
  await staff.getByLabel("Number of codes").fill("3");
  await staff.getByLabel("Note").fill("Browser test");
  await staff.getByRole("button", { name: "Create codes" }).click();
  await expect(staff.getByText("The codes are ready.")).toBeVisible();
  await expect(staff.getByRole("button", { name: "Copy 3 unused codes" })).toBeVisible();
  const code = String(stripe.promotionCodes[0]!.code);

  const visitor = await (await newVisitor(browser)).newPage();
  await visitor.goto(`/invited/${code}`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Your membership is free for 3 months");
  const email = newEmail("coded");
  await register(visitor, email, "Synthetic Claimer", `/invited/${code}`);
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'represented_model', 'browser test' from users where email = ${email}`;
  await visitor.reload();
  await visitor.getByRole("link", { name: "Use my code" }).click();
  await expect(visitor.getByText("Free for 3 months")).toBeVisible();
  await visitor.getByRole("button", { name: "Start free membership" }).click();
  await expect(visitor.getByRole("heading", { name: "Agency directory" })).toBeVisible();
  await visitor.goto("/app/membership");
  await expect(visitor.getByText(/Your membership is free until .* Then it stops by itself/)).toBeVisible();
  await expect(visitor.getByText("You already have a membership.")).toHaveCount(0);

  await visitor.goto(`/invited/${stripe.promotionCodes[1]!.code}`);
  await visitor.getByRole("link", { name: "Use my code" }).click();
  await expect(visitor.getByText("You already have a membership. This code still works, and you can use it when your membership ends.")).toBeVisible();

  await staff.reload();
  const row = staff.getByRole("row").filter({ hasText: code });
  await expect(row.getByText(email)).toBeVisible();
  await expect(staff.getByRole("button", { name: "Copy 2 unused codes" })).toBeVisible();

  const late = await (await newVisitor(browser)).newPage();
  const lateEmail = newEmail("late");
  await register(late, lateEmail);
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'represented_model', 'browser test' from users where email = ${lateEmail}`;
  await late.goto("/app/membership");
  await late.getByText("Have a code?").click();
  await late.getByLabel("Code", { exact: true }).fill(code);
  await late.getByRole("button", { name: "Use code" }).click();
  await expect(late.getByText("This code does not work.").first()).toBeVisible();
});

test("a discount code shows both prices before the payment page", async ({ browser }) => {
  stripe.addPromotionCode("HALF3", 50, 3);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("discounted");
  await register(page, email);
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'represented_model', 'browser test' from users where email = ${email}`;
  await page.goto("/app/membership");
  await page.getByText("Have a code?").click();
  await page.getByLabel("Code", { exact: true }).fill("half3");
  await page.getByRole("button", { name: "Use code" }).click();
  await expect(page.getByText("Code HALF3 is applied")).toBeVisible();
  await expect(page.getByText("for 3 months, then €12.00 a month")).toBeVisible();
  await page.getByLabel(/Start my membership now/).check();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page.getByRole("heading", { name: "Agency directory" })).toBeVisible();
  await page.goto("/app/membership");
  await expect(page.getByText("€6.00 a month")).toBeVisible();
  await expect(page.getByText(/until .*, then €12\.00 a month/)).toBeVisible();
});

test("a visitor who keeps guessing codes is stopped, even with a code that works", async ({ browser }) => {
  stripe.addPromotionCode("GUESSD", 50, 3);
  const page = await (await newVisitor(browser)).newPage();
  for (let guess = 0; guess < 30; guess += 1) await page.request.get(`/invited/WRONG${guess + 10}`);
  await page.goto("/invited/GUESSD");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Too many wrong codes");
  const other = await (await newVisitor(browser)).newPage();
  await other.goto("/invited/GUESSD");
  await expect(other.getByRole("heading", { level: 1 })).toHaveText("50% off your membership for 3 months");
});
