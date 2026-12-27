import { config } from "dotenv";
import { expect, test } from "@playwright/test";
import { newEmail, register } from "../e2e/helpers";
import { sql } from "../e2e/fixtures";

config({ path: ".env.local", quiet: true });

const PAGES = ["/", "/agencies", "/membership", "/how-it-works", "/sign-in", "/sign-up", "/withdraw", "/legal/cookies"];

test("no secret reaches a browser: pages, scripts and public API answers", async ({ page, request }) => {
  const known = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "DATABASE_URL", "BETTER_AUTH_SECRET", "SMTP_PASSWORD", "FILE_ENCRYPTION_KEY", "CRON_SECRET", "S3_SECRET_ACCESS_KEY", "GOOGLE_CLIENT_SECRET"]
    .map((name) => process.env[name]).filter((value): value is string => Boolean(value && value.length >= 8));
  const secrets = [...known, process.env.VERCEL_BYPASS!];
  const patterns = [/sk_(test|live)_[A-Za-z0-9]{10,}/, /whsec_[A-Za-z0-9]{10,}/, /postgres(ql)?:\/\/[^\s"']+@/, /rk_(test|live)_[A-Za-z0-9]{10,}/];
  const scripts = new Set<string>();
  const findings: string[] = [];
  const inspect = (where: string, text: string) => {
    for (const secret of secrets) if (text.includes(secret)) findings.push(`${where}: contains a server secret value`);
    for (const pattern of patterns) if (pattern.test(text)) findings.push(`${where}: matches ${pattern}`);
  };
  page.on("response", (response) => { if (response.url().includes("/_next/static/") && response.url().endsWith(".js")) scripts.add(response.url()); });
  for (const path of PAGES) {
    await page.goto(path);
    inspect(path, await page.content());
  }
  for (const url of scripts) inspect(new URL(url).pathname, await (await request.get(url)).text());
  for (const path of ["/api/health", "/api/v1/openapi.json"]) inspect(path, await (await request.get(path)).text());
  const maps = await Promise.all([...scripts].slice(0, 5).map(async (url) => (await request.get(`${url}.map`)).status()));
  console.log(`Scanned ${PAGES.length} pages and ${scripts.size} scripts.`);
  expect(scripts.size).toBeGreaterThan(5);
  expect(findings).toEqual([]);
  expect(maps.every((status) => status === 404), "source maps are not published").toBe(true);
});

test("a declined card leaves the membership unpaid", async ({ page }) => {
  const email = newEmail("declined");
  await register(page, email, "Synthetic Declined Card");
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'represented_model', 'staging test' from users where email = ${email}`;
  await page.goto("/app/membership");
  await page.getByLabel(/Start my membership now/).check();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
  const form = page.frameLocator("iframe[src*='componentName=paymentForm']");
  await form.getByRole("button", { name: "Card", exact: true }).click();
  await form.locator("#payment-numberInput").fill("4000 0000 0000 0002");
  await form.locator("#payment-expiryInput").fill("12 / 34");
  await form.locator("#payment-cvcInput").fill("123");
  const name = form.locator("#payment-nameInput");
  if (await name.isVisible().catch(() => false)) await name.fill("Synthetic Declined Card");
  const country = form.locator("#payment-countryInput");
  if (await country.isVisible().catch(() => false)) await country.selectOption("DE");
  await form.getByRole("button", { name: /^(Pay and subscribe|Subscribe)$/ }).click();
  await expect(form.getByText(/declined/i).first()).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: "test-results/staging/declined-card.png", fullPage: true });
  await page.goto("/app/membership");
  await expect(page.getByText("Membership active")).toHaveCount(0);
  const rows = await sql`select m.status from memberships m join users u on u.id = m.user_id where u.email = ${email}`;
  expect(rows.map((row) => row.status)).not.toContain("active");
});

test("Google sign-in starts with the staging callback address", async ({ page, baseURL }) => {
  for (const path of ["/sign-in", "/sign-up"]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: /Google/ })).toBeVisible();
  }
  await page.goto("/sign-in");
  const google = page.waitForRequest((request) => request.url().startsWith("https://accounts.google.com/"));
  await page.getByRole("button", { name: /Google/ }).click();
  const target = new URL((await google).url());
  expect(target.searchParams.get("redirect_uri")).toBe(`${new URL(baseURL!).origin}/api/auth/callback/google`);
});
