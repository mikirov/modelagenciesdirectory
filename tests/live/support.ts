import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { expect, test as base, type Browser, type Locator, type Page } from "@playwright/test";
import type { MemberRole, StaffRole } from "../../lib/domain/constants";
import { grantRole, grantStaff, pdf, sql } from "../e2e/fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "../e2e/helpers";

export { sql };

export const test = base.extend<{ closePages: void }>({
  closePages: [async ({ browser }, use) => {
    await use();
    await Promise.all(browser.contexts().map((context) => context.close()));
  }, { auto: true }],
});

export const NOT_FOUND = "This page is not here";
export const FAILED = "This page could not be loaded";

export const uniqueName = (label: string) => `Staging E2E ${label} ${randomUUID().slice(0, 8)}`;

export function sandboxStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!key.startsWith("sk_test_")) throw new Error("STRIPE_SECRET_KEY must be a sandbox key. These tests never touch live payments.");
  return new Stripe(key);
}

export interface Person {
  page: Page;
  email: string;
  name: string;
  id: string;
}

export async function person(browser: Browser, label: string, options: Parameters<typeof newVisitor>[1] = {}): Promise<Person> {
  const page = await (await newVisitor(browser, options)).newPage();
  const email = newEmail(label);
  const name = uniqueName(label);
  await register(page, email, name);
  const [user] = await sql<{ id: string }[]>`select id from users where email = ${email}`;
  return { page, email, name, id: user!.id };
}

export async function approvedMember(browser: Browser, role: MemberRole, options: { paid?: boolean; phone?: boolean } = {}): Promise<Person> {
  const member = await person(browser, role.replace("_", "-"), options.phone ? PHONE : {});
  await grantRole(member.email, role, { paid: options.paid ?? false });
  return member;
}

export async function staffMember(browser: Browser, ...roles: StaffRole[]): Promise<Person> {
  const staff = await person(browser, "staff");
  for (const role of roles) await grantStaff(staff.email, role);
  await turnOnTwoFactor(staff.page);
  return staff;
}

export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Presses a button that opens a dialog, fills the dialog in and confirms with the same label unless told otherwise. */
export async function decide(page: Page, button: Locator, options: { confirm: string; fill?: Record<string, string> }) {
  await button.click();
  const dialog = page.getByRole("dialog");
  for (const [label, value] of Object.entries(options.fill ?? {})) await dialog.getByLabel(label).fill(value);
  await dialog.getByRole("button", { name: options.confirm, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

const EXPERIENCE = "Synthetic experience used by an automated staging test.";

async function attach(page: Page, label: string, file: string) {
  await page.getByLabel(label).setInputFiles(pdf(file));
  await expect(page.getByText(file).first()).toBeVisible();
}

const FORMS: Record<MemberRole, (page: Page, name: string) => Promise<void>> = {
  freelance_model: (page, name) => modelForm(page, name),
  represented_model: async (page, name) => {
    await modelForm(page, name);
    await page.getByRole("radio", { name: "My agency is not listed yet" }).check();
    await page.getByLabel("Agency name").fill(uniqueName("Agency"));
    await page.getByLabel("Country of your agency").selectOption("BG");
    await page.getByLabel("City of your agency").fill("Sofia");
    await page.getByLabel("Represented since").fill("2023-01-01");
    await attach(page, "Proof of representation", "contract.pdf");
  },
  mother_agency: async (page) => {
    await page.getByLabel("Agency name").fill(uniqueName("Agency"));
    await page.getByLabel("Registered company name").fill("Synthetic Agency Ltd");
    await page.getByLabel("Company registration number").fill("000000000");
    await page.getByLabel("Country", { exact: true }).selectOption("BG");
    await page.getByLabel("City", { exact: true }).fill("Sofia");
    await page.getByLabel("Website", { exact: true }).fill("https://agency.example.test");
    await page.getByLabel("Business email address").fill("office@agency.example.test");
    await page.getByLabel("Your position").fill("Director");
    await page.getByRole("checkbox").first().check();
    await page.getByLabel("About the agency").fill(EXPERIENCE);
    await attach(page, "Proof of business", "business.pdf");
    await attach(page, "Proof that you may represent it", "authority.pdf");
  },
  photographer: async (page, name) => {
    await page.getByLabel("Professional name").fill(name);
    await page.getByLabel("Country of residence").selectOption("BG");
    await page.getByLabel("City of residence").fill("Sofia");
    await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
    await page.getByLabel("Your work with models").fill(EXPERIENCE);
    await attach(page, "Proof of professional work", "invoice.pdf");
  },
  brand_client: async (page, name) => {
    await page.getByLabel("Company or brand name").fill(name);
    await page.getByLabel("Registered company name").fill("Synthetic Brand Ltd");
    await page.getByLabel("Company registration number").fill("000000000");
    await page.getByLabel("Country", { exact: true }).selectOption("BG");
    await page.getByLabel("Website", { exact: true }).fill("https://brand.example.test");
    await page.getByLabel("Name of the authorised representative").fill("Synthetic Representative");
    await page.getByLabel("Your position").fill("Director");
    await page.getByLabel("How you work with models").fill(EXPERIENCE);
    await attach(page, "Proof of business", "business.pdf");
    await attach(page, "Proof of professional work", "campaign.pdf");
  },
};

async function modelForm(page: Page, name: string) {
  await page.getByLabel("Professional name").fill(name);
  await page.getByLabel("Date of birth").fill("1998-04-04");
  await page.getByLabel("Country of residence").selectOption("BG");
  await page.getByLabel("City of residence").fill("Sofia");
  await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
  await page.getByLabel("Your professional experience").fill(EXPERIENCE);
}

export async function apply(applicant: Person, role: MemberRole) {
  const { page, name } = applicant;
  await page.goto(`/app/apply/${role}`);
  await FORMS[role](page, name);
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);
  await expect(page.getByText("Application received").first()).toBeVisible();
}

export async function openApplication(admin: Page, applicantName: string) {
  await admin.goto(`/admin/applications?q=${encodeURIComponent(applicantName)}`);
  await admin.getByRole("link", { name: applicantName }).click();
  await admin.getByRole("button", { name: "Start review" }).click();
  await expect(admin.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
}

export async function verifyAndApprove(admin: Page) {
  const verify = admin.getByRole("button", { name: "Verify", exact: true });
  const verified = admin.getByText("Verified", { exact: true });
  for (let left = await verify.count(); left > 0; left -= 1) {
    const done = await verified.count();
    await verify.first().click();
    await expect(verified).toHaveCount(done + 1);
    await expect(verify).toHaveCount(left - 1);
  }
  await decide(admin, admin.getByRole("button", { name: "Approve", exact: true }), { confirm: "Approve" });
  await expect(admin.getByText("Approved").first()).toBeVisible();
}

const fillIfEditable = async (field: Locator, value: string) => {
  if (await field.isVisible() && await field.isEditable()) await field.fill(value);
};

export async function openCheckout(page: Page) {
  await page.goto("/app/membership");
  const pay = page.getByRole("button", { name: /^(Continue to payment|Subscribe again)$/ });
  await expect(pay).toBeVisible();
  const consent = page.getByLabel(/Start my membership now/);
  if (await consent.count()) await consent.check();
  await pay.click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
}

export async function submitCard(page: Page, card: string, holder: string) {
  const form = page.frameLocator("iframe[src*='componentName=paymentForm']");
  await form.getByRole("button", { name: "Card", exact: true }).click();
  await form.locator("#payment-numberInput").fill(card);
  await form.locator("#payment-expiryInput").fill("12 / 34");
  await form.locator("#payment-cvcInput").fill("123");
  await fillIfEditable(form.locator("#payment-nameInput"), holder);
  const country = form.locator("#payment-countryInput");
  if (await country.isVisible()) await country.selectOption("DE");
  await fillIfEditable(form.locator("#payment-postalCodeInput"), "10115");
  await form.getByRole("button", { name: /^(Pay and subscribe|Subscribe)$/ }).click();
  return form;
}

export async function membershipOf(email: string) {
  const [row] = await sql<{ id: string; status: string; cancel_at_period_end: boolean; current_period_end: Date | null }[]>`
    select m.id, m.status, m.cancel_at_period_end, m.current_period_end from memberships m join users u on u.id = m.user_id where u.email = ${email}`;
  return row;
}

/** Stripe reports changes to staging a few seconds later, through the webhook. */
export async function untilMembership(email: string, expected: { status?: string; cancelAtPeriodEnd?: boolean; endsAfter?: Date }) {
  await expect.poll(async () => {
    const row = await membershipOf(email);
    return {
      ...(expected.status ? { status: row?.status } : {}),
      ...(expected.cancelAtPeriodEnd === undefined ? {} : { cancelAtPeriodEnd: row?.cancel_at_period_end }),
      ...(expected.endsAfter ? { renewed: Boolean(row?.current_period_end && row.current_period_end > expected.endsAfter) } : {}),
    };
  }, { timeout: 90_000, intervals: [1_000, 2_000, 3_000] }).toEqual({
    ...(expected.status ? { status: expected.status } : {}),
    ...(expected.cancelAtPeriodEnd === undefined ? {} : { cancelAtPeriodEnd: expected.cancelAtPeriodEnd }),
    ...(expected.endsAfter ? { renewed: true } : {}),
  });
}

/** Problems a visitor would not always notice: script errors, failed requests to our own site, and error pages. */
export function watch(page: Page): string[] {
  const problems: string[] = [];
  const ours = (url: string) => new URL(url).hostname.endsWith("modelagenciesdirectory.com");
  page.on("pageerror", (error) => problems.push(`script error on ${new URL(page.url()).pathname}: ${error.name}`));
  page.on("response", (response) => {
    if (ours(response.url()) && response.status() >= 500) problems.push(`${response.status()} from ${new URL(response.url()).pathname}`);
  });
  return problems;
}

export async function expectHealthyPage(page: Page, path: string, options: { phone?: boolean } = {}) {
  const response = await page.goto(path);
  expect.soft(response?.status(), `${path} answers`).toBe(200);
  await expect.soft(page.getByRole("heading", { level: 1 }).first(), `${path} has a title`).toBeVisible();
  for (const text of [NOT_FOUND, FAILED]) await expect.soft(page.getByText(text), `${path} shows "${text}"`).toHaveCount(0);
  expect.soft(await page.locator("body").innerText(), `${path} shows a raw text key or value`).not.toMatch(/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|MISSING_MESSAGE/);
  if (options.phone) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect.soft(overflow, `${path} is wider than the phone`).toBeLessThanOrEqual(0);
  }
}
