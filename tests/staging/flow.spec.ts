import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { turnOnTwoFactor } from "../e2e/helpers";
import { sandboxPrice } from "../sandbox-price";
import { collectConsoleErrors, fillIfVisible, pdf, shots, signInThroughUi, signUpThroughUi, sql, stagingContext, synthetic, withoutSeededPictures } from "./support";

const member = { email: synthetic("ui"), name: `Synthetic Member ${Date.now().toString(36)}` };
const staff = { email: synthetic("staff"), name: "Synthetic Staff" };
let memberPage: Page;
let staffPage: Page;
const consoleErrors: string[] = [];
const failed: string[] = [];

test.afterAll(() => sql.end());

/** Each step is reported on its own; a failed step does not stop the ones after it. */
async function step(name: string, body: () => Promise<void>, needs: string[] = []) {
  await test.step(name, async () => {
    const missing = needs.filter((need) => failed.some((name) => name.startsWith(need)));
    if (missing.length) {
      failed.push(`${name} (skipped: needs ${missing.join(", ")})`);
      console.log(`SKIP ${name}`);
      return;
    }
    try {
      await body();
      console.log(`PASS ${name}`);
    } catch (error) {
      failed.push(name);
      console.log(`FAIL ${name}\n  ${String((error as Error).message).split("\n").slice(0, 6).join("\n  ")}`);
    }
  });
}

test("1. public pages load without console errors", async ({ browser, baseURL }) => {
  const page = await (await stagingContext(browser, baseURL!)).newPage();
  const errors = collectConsoleErrors(page);
  const paths = ["/", "/agencies", "/how-it-works", "/membership", "/trust", "/about", "/guides", "/legal/terms", "/legal/cookies", "/withdraw"];
  const failures: string[] = [];
  for (const path of paths) {
    const response = await page.goto(path);
    if (!response || response.status() >= 400) failures.push(`${path} answered ${response?.status()}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.screenshot({ path: `${shots}/1-public${path === "/" ? "-home" : path.replaceAll("/", "-")}.png` });
  }
  await page.goto("/membership");
  for (const price of [await sandboxPrice("represented_model"), await sandboxPrice("brand_client")]) {
    await expect(page.getByText(price)).toHaveCount(0);
  }
  await page.goto("/agencies");
  await page.getByRole("contentinfo").getByRole("link", { name: "Withdraw from contract here" }).click();
  await expect(page).toHaveURL(/\/withdraw$/);
  console.log(errors.length ? `Public console errors:\n${[...new Set(errors)].join("\n")}` : "Public pages: no console errors");
  expect(failures).toEqual([]);
  expect(await withoutSeededPictures(errors)).toEqual([]);
});

test("member journey on staging", async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  await step("2. sign up through the form", async () => {
    memberPage = await (await stagingContext(browser, baseURL!)).newPage();
    collectConsoleErrors(memberPage, consoleErrors);
    await signUpThroughUi(memberPage, member.email, member.name);
    await memberPage.screenshot({ path: `${shots}/2-signed-up.png`, fullPage: true });
  });

  await step("3. sign in and apply as a represented model", async () => {
    await signInThroughUi(memberPage, member.email);
    await expect(memberPage).toHaveURL(/\/app/);
    await memberPage.goto("/app/apply/represented_model");
    await memberPage.getByLabel("Professional name").fill("Synthetic Represented Model");
    await memberPage.getByLabel("Date of birth").fill("1998-04-04");
    await memberPage.getByLabel("Country of residence").selectOption("BG");
    await memberPage.getByLabel("City of residence").fill("Sofia");
    await memberPage.getByLabel("Portfolio website").fill("https://portfolio.example.test");
    await memberPage.getByLabel("Your professional experience").fill("Synthetic experience used by an automated staging test.");
    await memberPage.getByRole("radio", { name: "My agency is not listed yet" }).check();
    await memberPage.getByLabel("Agency name").fill("Staging E2E Mother Agency");
    await memberPage.getByLabel("Country of your agency").selectOption("BG");
    await memberPage.getByLabel("City of your agency").fill("Sofia");
    await memberPage.getByLabel("Represented since").fill("2023-01-01");
    await memberPage.getByLabel("Proof of representation").setInputFiles(pdf("contract.pdf"));
    await expect(memberPage.getByText("contract.pdf").first()).toBeVisible();
    await memberPage.screenshot({ path: `${shots}/3-application-form.png`, fullPage: true });
    await memberPage.getByRole("button", { name: "Submit application" }).click();
    await expect(memberPage).toHaveURL(/\/app\/application/);
    await expect(memberPage.getByText("Application received").first()).toBeVisible();
    await memberPage.screenshot({ path: `${shots}/3-application-received.png`, fullPage: true });
  }, ["2."]);

  await step("4. a reviewer with two-factor approves the application in /admin", async () => {
    staffPage = await (await stagingContext(browser, baseURL!)).newPage();
    collectConsoleErrors(staffPage, consoleErrors);
    await signUpThroughUi(staffPage, staff.email, staff.name);
    for (const role of ["membership_reviewer", "verification_reviewer", "billing_admin"]) execFileSync("bun", ["run", "admin:grant", staff.email, role], { stdio: "pipe" });
    await signInThroughUi(staffPage, staff.email);
    await expect(staffPage).toHaveURL(/\/app/);
    await staffPage.goto("/admin");
    await expect(staffPage).toHaveURL(/settings\/security\?required=1/);
    await turnOnTwoFactor(staffPage);
    await staffPage.screenshot({ path: `${shots}/4-two-factor-on.png`, fullPage: true });

    await staffPage.goto(`/admin/applications?q=${encodeURIComponent(member.name)}`);
    await staffPage.getByRole("link", { name: member.name }).click();
    await staffPage.getByRole("button", { name: "Start review" }).click();
    const verify = staffPage.getByRole("button", { name: "Verify", exact: true });
    for (let left = await verify.count(); left > 0; left = await verify.count()) {
      await verify.first().click();
      await expect(verify).toHaveCount(left - 1);
    }
    await staffPage.screenshot({ path: `${shots}/4-checks-verified.png`, fullPage: true });
    await staffPage.getByRole("button", { name: "Approve" }).click();
    await staffPage.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
    await expect(staffPage.getByText("Approved").first()).toBeVisible();
    await staffPage.screenshot({ path: `${shots}/4-approved.png`, fullPage: true });
    await memberPage.reload();
    await expect(memberPage.getByText("You are approved. Your membership starts once you activate it.")).toBeVisible();
  }, ["3."]);

  await step("5. the member pays the monthly price and the membership becomes active", async () => {
    const page = memberPage;
    const price = await sandboxPrice("represented_model");
    await page.goto("/app/membership");
    await expect(page.getByText(`${price} a month`)).toBeVisible();
    await page.screenshot({ path: `${shots}/5-price.png`, fullPage: true });
    await page.getByLabel(/Start my membership now/).check();
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
    const form = page.frameLocator("iframe[src*='componentName=paymentForm']");
    await expect(page.getByText(price).first()).toBeVisible({ timeout: 60_000 });
    await form.getByRole("button", { name: "Card", exact: true }).click();
    await fillIfVisible(form.locator("#linkAuthentication-emailInput"), member.email);
    await form.locator("#payment-numberInput").fill("4242 4242 4242 4242");
    await form.locator("#payment-expiryInput").fill("12 / 34");
    await form.locator("#payment-cvcInput").fill("123");
    await fillIfVisible(form.locator("#payment-nameInput"), member.name);
    const country = form.locator("#payment-countryInput");
    if (await country.isVisible().catch(() => false)) await country.selectOption("DE");
    await fillIfVisible(form.locator("#payment-postalCodeInput"), "10115");
    await page.screenshot({ path: `${shots}/5-stripe-checkout.png`, fullPage: true });
    await form.getByRole("button", { name: /^(Pay and subscribe|Subscribe)$/ }).click();
    await page.waitForURL(/\/app\/(?:agencies|membership)/, { timeout: 90_000 });
    const deadline = Date.now() + 90_000;
    while (!(await page.getByRole("heading", { name: "Agency directory" }).isVisible().catch(() => false)) && Date.now() < deadline) {
      if (await page.getByText("Membership active").isVisible().catch(() => false)) await page.goto("/app/agencies");
      else { await page.waitForTimeout(4_000); await page.reload(); }
    }
    await expect(page.getByRole("heading", { name: "Agency directory" })).toBeVisible();
    await expect(page.getByText(/Renews on /)).toHaveCount(0);
    await page.goto("/app/membership");
    await expect(page.getByText("Membership active")).toBeVisible();
    await expect(page.getByText(/Renews on /)).toBeVisible();
    await page.screenshot({ path: `${shots}/5-active.png`, fullPage: true });
    const rows = await sql`select m.status from memberships m join users u on u.id = m.user_id where u.email = ${member.email}`;
    expect(rows.map((row) => row.status)).toEqual(["active"]);

    await page.getByRole("button", { name: "Manage or cancel" }).click();
    await page.waitForURL(/billing\.stripe\.com/, { timeout: 60_000 });
    await expect(page.getByText("MAD. Represented Model membership")).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: `${shots}/5-billing-portal.png`, fullPage: true });
  }, ["4."]);

  await step("6. the member withdraws online and billing staff see it", async () => {
    const page = memberPage;
    await page.goto("/app/membership");
    await page.getByRole("link", { name: "Withdraw from contract here" }).first().click();
    await expect(page).toHaveURL(/\/withdraw$/);
    await fillIfVisible(page.getByLabel("Your name"), member.name);
    await expect(page.getByLabel("Email address of the account")).toHaveValue(member.email);
    await page.getByRole("combobox", { name: /^Membership/ }).selectOption("represented_model");
    await page.screenshot({ path: `${shots}/6-withdraw-form.png`, fullPage: true });
    await page.getByRole("button", { name: "Confirm withdrawal here" }).click();
    await expect(page.getByText("We received your withdrawal")).toBeVisible();
    await page.screenshot({ path: `${shots}/6-withdraw-done.png`, fullPage: true });

    await staffPage.goto("/admin/billing");
    const row = staffPage.getByRole("listitem").filter({ hasText: member.email });
    await expect(row).toBeVisible();
    await expect(row.getByText("Linked to an account")).toBeVisible();
    await staffPage.screenshot({ path: `${shots}/6-admin-billing.png`, fullPage: true });
  }, ["2."]);

  await step("7. sign out and sign back in", async () => {
    const page = memberPage;
    await page.goto("/app");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).not.toHaveURL(/\/app/);
    await page.goto("/app/membership");
    await expect(page).toHaveURL(/\/auth\?mode=sign-in/);
    await signInThroughUi(page, member.email);
    await expect(page).toHaveURL(/\/app/);
    await page.goto("/app/membership");
    await expect(page.getByText("Membership active")).toBeVisible();
    await page.screenshot({ path: `${shots}/7-signed-back-in.png`, fullPage: true });
  }, ["2."]);

  if (consoleErrors.length) console.log(`Console errors during the journey:\n${[...new Set(consoleErrors)].join("\n")}`);
  expect(failed, "failed steps").toEqual([]);
});
