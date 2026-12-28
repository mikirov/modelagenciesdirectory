import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import postgres from "postgres";
import { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { PASSWORD } from "../e2e/helpers";
import { runPrefix } from "./target";

config({ path: ".env.local", quiet: true, override: false });
export const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
export const shots = "test-results/staging";
export const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nsynthetic test document") });
export const synthetic = (label: string) => `${runPrefix()}${label}-${randomUUID().slice(0, 8)}@example.test`;

export async function stagingContext(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const bypass = process.env.VERCEL_BYPASS;
  if (!bypass) throw new Error("VERCEL_BYPASS must be set");
  const context = await browser.newContext();
  await context.route(`${new URL(baseURL).origin}/**`, (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-vercel-protection-bypass": bypass, "x-vercel-set-bypass-cookie": "true" } }));
  return context;
}

export function collectConsoleErrors(page: Page, errors: string[] = []): string[] {
  const ours = () => new URL(page.url()).hostname.endsWith("modelagenciesdirectory.com");
  page.on("console", (message) => { if (message.type() === "error" && ours()) errors.push(`${page.url()} :: ${message.text().slice(0, 300)} ${message.location().url}`); });
  page.on("pageerror", (error) => errors.push(`${page.url()} :: pageerror ${error.message.slice(0, 300)}`));
  return errors;
}

/** Other tests seed pictures that staging has no stored file for, and a public list may show them while they run. */
export async function withoutSeededPictures(problems: string[]): Promise<string[]> {
  const seeded = await sql<{ id: string }[]>`select id from files where storage_key like '%/e2e-%'`;
  return problems.filter((problem) => !seeded.some(({ id }) => problem.endsWith(`/api/media/${id}`)));
}

export async function fillIfVisible(field: Locator, value: string) {
  if (await field.isVisible().catch(() => false) && await field.isEditable().catch(() => false)) await field.fill(value);
}

/** Staging mails real confirmation links, but example.test has no inbox: the address is confirmed in the database instead. */
export async function signUpThroughUi(page: Page, email: string, name: string) {
  await page.goto("/sign-up");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel(/I accept the terms of use/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const [user] = await sql`select id from users where email = ${email}`;
    if (user) {
      await sql`update users set email_verified = true where id = ${user.id}`;
      return user.id as string;
    }
    await page.waitForTimeout(1_000);
  }
  throw new Error("The account registered on staging is not in the DATABASE_URL database.");
}

export async function signInThroughUi(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/(app|two-factor)/);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
}
