import { expect, test, type BrowserContext } from "@playwright/test";
import { newEmail, newVisitor, PASSWORD, register, signIn, totp, turnOnTwoFactor } from "./helpers";

/** Vercel's deployment-protection cookie exists only on the protected staging site, never for visitors. */
const VERCEL_PROTECTION = "_vercel_jwt";

/** Name and lifetime in days, without the prefix that browsers require on the live site. */
const stored = async (context: BrowserContext) => Object.fromEntries((await context.cookies()).filter((cookie) => cookie.name !== VERCEL_PROTECTION).map((cookie) => [cookie.name.replace(/^__Secure-/, ""), cookie.expires === -1 ? 0 : (cookie.expires - Date.now() / 1000) / 86_400]));

test("the cookie policy names every cookie the site sets, with its real lifetime", async ({ browser }) => {
  const context = await newVisitor(browser);
  const page = await context.newPage();
  await page.goto("/legal/cookies");
  const listed = await page.locator(".policy-table tbody th").allTextContents();
  expect(listed).toContain("mad.session_token");

  for (const path of ["/", "/agencies", "/membership", "/guides", "/sign-in"]) await page.goto(path);
  expect(await stored(context), "reading public pages sets no cookie").toEqual({});

  await page.goto("/legal/cookies");
  await expect(page.getByLabel("Appearance")).toBeVisible();
  await page.getByLabel("Appearance").selectOption("dark");
  expect((await stored(context))["mad-theme"]).toBeCloseTo(365, 0);

  const email = newEmail("cookies");
  await register(page, email);
  expect((await stored(context))["mad.session_token"]).toBeCloseTo(14, 0);
  const secret = await turnOnTwoFactor(page);

  const second = await newVisitor(browser);
  const other = await second.newPage();
  await signIn(other, email, PASSWORD);
  await expect(other).toHaveURL(/\/two-factor/);
  const waiting = await stored(second);
  expect(waiting["mad.two_factor"]! * 1440).toBeGreaterThan(8);
  expect(waiting["mad.two_factor"]! * 1440).toBeLessThanOrEqual(10);
  await other.getByLabel("6-digit code").fill(totp(secret));
  await other.getByRole("button", { name: "Continue" }).click();
  await expect(other).toHaveURL(/\/app\/apply$/);

  const names = new Set([...Object.keys(await stored(context)), ...Object.keys(waiting), ...Object.keys(await stored(second))]);
  expect([...names].filter((name) => !listed.includes(name))).toEqual([]);
  for (const tab of [page, other]) expect(await tab.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("the cookie banner can be dismissed and remembers the choice", async ({ browser }) => {
  const context = await newVisitor(browser);
  const page = await context.newPage();
  await page.goto("/");
  const banner = page.getByRole("region", { name: "Cookies" });
  await expect(banner).toBeVisible();
  await banner.getByRole("link", { name: "Cookie policy" }).click();
  await expect(page).toHaveURL(/\/legal\/cookies$/);
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(banner).toHaveCount(0);
  expect((await stored(context))["mad-cookie-banner"]).toBeCloseTo(365, 0);
  await page.reload();
  await expect(page.getByRole("region", { name: "Cookies" })).toHaveCount(0);
});
