import type Stripe from "stripe";
import { expect } from "@playwright/test";
import { lookupKey, needsStartRequest, PRODUCTS, type Product } from "../../lib/domain/constants";
import { approvedMember, decide, membershipOf, openCheckout, sandboxStripe, sql, staffMember, submitCard, untilMembership, type Person, test } from "./support";
import { sandboxPrice } from "../sandbox-price";

const stripe = sandboxStripe();
const DAY = 86_400;

const priceOf = async (product: Product) => (await stripe.prices.list({ lookup_keys: [lookupKey(product)], active: true })).data[0]!;
const customerOf = async (member: Person) => (await sql<{ customer_id: string }[]>`select customer_id from stripe_customers where user_id = ${member.id}`)[0]!.customer_id;
const subscriptionsOf = async (member: Person) => (await stripe.subscriptions.list({ customer: await customerOf(member), status: "all" })).data;

for (const product of PRODUCTS) {
  test(`${product}: the page, the checkout and Stripe agree on the price, and going back charges nothing`, async ({ browser }) => {
    const shown = await sandboxPrice(product);
    expect(await priceOf(product)).toMatchObject({ currency: "eur", tax_behavior: "inclusive", recurring: { interval: "month", interval_count: 1 } });

    const member = await approvedMember(browser, product);
    await member.page.goto("/app/membership");
    await expect(member.page.getByText(`${shown} a month`)).toBeVisible();
    await expect(member.page.getByLabel(/Start my membership now/)).toHaveCount(needsStartRequest(product) ? 1 : 0);
    await openCheckout(member.page);
    await expect(member.page.getByText(shown).first()).toBeVisible();

    await member.page.goto("/app/membership?checkout=cancelled");
    await expect(member.page.getByText("nothing was charged")).toBeVisible();
    expect(await subscriptionsOf(member)).toHaveLength(0);
    await member.page.goto("/app/agencies");
    await expect(member.page).toHaveURL(/\/app\/membership/);
  });
}

test("pay once from two tabs, cancel, resume, and get refunded", async ({ browser }) => {
  test.setTimeout(420_000);
  const member = await approvedMember(browser, "represented_model");
  const firstTab = member.page;
  await openCheckout(firstTab);
  const firstCheckout = firstTab.url();
  const page = await firstTab.context().newPage();
  await openCheckout(page);
  await firstTab.goto(firstCheckout);
  await expect(firstTab.frameLocator("iframe[src*='componentName=paymentForm']").locator("#payment-numberInput")).toHaveCount(0);
  await firstTab.close();

  await submitCard(page, "4242 4242 4242 4242", member.name);
  await page.waitForURL(/\/app\/(agencies|membership)/, { timeout: 90_000 });
  await untilMembership(member.email, { status: "active", cancelAtPeriodEnd: false });
  await page.goto("/app/agencies");
  await expect(page.getByRole("heading", { name: "Agency directory" })).toBeVisible();
  await page.goto("/app/membership");
  await expect(page.getByText("Membership active")).toBeVisible();
  await expect(page.getByText(/Renews on /)).toBeVisible();
  await expect(page.getByRole("link", { name: /^View/ })).toHaveCount(1);
  const [subscription, ...others] = await subscriptionsOf(member);
  expect(others).toHaveLength(0);
  const { id: priceId, unit_amount: amount } = await priceOf("represented_model");
  expect(subscription!.items.data[0]!.price.id).toBe(priceId);

  await page.getByRole("button", { name: "Manage or cancel" }).click();
  await page.waitForURL(/billing\.stripe\.com/, { timeout: 60_000 });
  const plan = page.getByText("MAD. Represented Model membership").first();
  await plan.click();
  await page.getByRole("link", { name: /Cancel/ }).or(page.getByRole("button", { name: /Cancel/ })).first().click();
  await page.getByRole("button", { name: /^Cancel/ }).last().click();
  await untilMembership(member.email, { status: "active", cancelAtPeriodEnd: true });
  await page.goto("/app/membership");
  await expect(page.getByText(/Cancelled\. Access ends on /)).toBeVisible();
  await page.goto("/app/agencies");
  await expect(page.getByRole("heading", { name: "Agency directory" })).toBeVisible();

  await page.goto("/app/membership");
  await page.getByRole("button", { name: "Keep my membership" }).click();
  await page.waitForURL(/billing\.stripe\.com/, { timeout: 60_000 });
  const reactivate = /Reactivate|Renew|Don.t cancel/;
  if (!(await page.getByRole("link", { name: reactivate }).or(page.getByRole("button", { name: reactivate })).first().isVisible())) await plan.click();
  await page.getByRole("link", { name: reactivate }).or(page.getByRole("button", { name: reactivate })).first().click();
  const confirm = page.getByRole("button", { name: reactivate }).last();
  if (await confirm.waitFor({ timeout: 10_000 }).then(() => true, () => false)) await confirm.click();
  await untilMembership(member.email, { status: "active", cancelAtPeriodEnd: false });
  const invoices = await stripe.invoices.list({ customer: await customerOf(member) });
  expect(invoices.data.map((invoice) => invoice.amount_paid)).toEqual([amount]);

  const staff = await staffMember(browser, "billing_admin");
  await staff.page.goto(`/admin/billing?q=${encodeURIComponent(member.email)}`);
  await decide(staff.page, staff.page.getByRole("button", { name: "Refund and end" }), { confirm: "Refund and end", fill: { Reason: "Synthetic refund by an automated test." } });
  await untilMembership(member.email, { status: "refunded" });
  const charges = await stripe.charges.list({ customer: await customerOf(member) });
  expect(charges.data.map((charge) => charge.amount_refunded)).toEqual([amount]);
  expect((await subscriptionsOf(member)).map((item) => item.status)).toEqual(["canceled"]);
  await page.goto("/app/agencies");
  await expect(page).toHaveURL(/\/app\/membership/);
  await expect(page.getByText("Subscription refunded")).toBeVisible();
});

test("a declined card leaves the membership unpaid", async ({ browser }) => {
  const member = await approvedMember(browser, "photographer");
  await openCheckout(member.page);
  const form = await submitCard(member.page, "4000 0000 0000 0002", member.name);
  await expect(form.getByText(/declined/i).first()).toBeVisible({ timeout: 60_000 });
  await member.page.goto("/app/agencies");
  await expect(member.page).toHaveURL(/\/app\/membership/);
  expect((await membershipOf(member.email))?.status).not.toBe("active");
});

test("the membership renews each month, waits when a card fails, and ends when cancelled", async ({ browser }) => {
  test.setTimeout(600_000);
  const member = await approvedMember(browser, "freelance_model");
  const clock = await stripe.testHelpers.testClocks.create({ frozen_time: Math.floor(Date.now() / 1000), name: member.email });
  const advance = async (days: number) => {
    const current = await stripe.testHelpers.testClocks.retrieve(clock.id);
    await stripe.testHelpers.testClocks.advance(clock.id, { frozen_time: current.frozen_time + days * DAY });
    await expect.poll(async () => (await stripe.testHelpers.testClocks.retrieve(clock.id)).status, { timeout: 180_000, intervals: [3_000] }).toBe("ready");
  };
  const useCard = async (customer: string, method: string): Promise<Stripe.PaymentMethod> => {
    const attached = await stripe.paymentMethods.attach(method, { customer });
    await stripe.customers.update(customer, { invoice_settings: { default_payment_method: attached.id } });
    return attached;
  };
  try {
    const customer = await stripe.customers.create({ email: member.email, name: member.name, test_clock: clock.id, metadata: { userId: member.id } });
    await sql`insert into stripe_customers (user_id, customer_id) values (${member.id}, ${customer.id})`;
    await useCard(customer.id, "pm_card_visa");
    const price = await priceOf("freelance_model");
    const subscription = await stripe.subscriptions.create({ customer: customer.id, items: [{ price: price.id }], metadata: { userId: member.id, product: "freelance_model" } });
    await untilMembership(member.email, { status: "active" });
    const firstEnd = (await membershipOf(member.email))!.current_period_end!;

    await advance(32);
    await untilMembership(member.email, { status: "active", endsAfter: firstEnd });
    await member.page.goto("/app/agencies");
    await expect(member.page.getByRole("heading", { name: "Agency directory" })).toBeVisible();

    await useCard(customer.id, "pm_card_chargeCustomerFail");
    await advance(32);
    await untilMembership(member.email, { status: "past_due" });
    await member.page.goto("/app/membership");
    await expect(member.page.getByText("Your last payment did not go through.")).toBeVisible();

    await stripe.subscriptions.cancel(subscription.id);
    await untilMembership(member.email, { status: "cancelled" });
    await member.page.goto("/app/agencies");
    await expect(member.page).toHaveURL(/\/app\/membership/);
    await expect(member.page.getByText("Subscription cancelled")).toBeVisible();
  } finally {
    await stripe.testHelpers.testClocks.del(clock.id);
  }
});
