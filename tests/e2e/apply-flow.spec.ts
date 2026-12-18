import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { sql } from "./fixtures";
import { newEmail, newVisitor, register, signIn } from "./helpers";

const MINORS_NOTICE = /If you are under 18, a parent or legal guardian|Registration for people under 18/;

const ROLE_LINKS: Array<[role: string, name: string]> = [
  ["freelance_model", "Apply as a freelance model"],
  ["represented_model", "Apply as a represented model"],
  ["mother_agency", "Apply as a mother agency"],
  ["local_agency", "Apply as a local agency"],
  ["photographer", "Apply as a photographer"],
  ["brand_client", "Apply as a brand or client"],
];

test("the public apply page groups account types and links each role", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const response = await page.goto("/apply");
  expect(response!.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Apply for membership" })).toBeVisible();
  for (const name of ["Model", "Agency", "Photographer", "Brand or client"]) {
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
  }
  for (const [role, name] of ROLE_LINKS) {
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("href", `/apply/${role}`);
  }
});

test("role landing pages explain the role and send signed-out visitors to sign-up with the role", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/apply/photographer");
  await expect(page.getByRole("heading", { level: 1, name: "Apply as a photographer", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Start application", exact: true })).toHaveAttribute(
    "href",
    `/auth?mode=sign-up&next=${encodeURIComponent("/app/apply/photographer")}`,
  );
  await expect(page.getByRole("link", { name: "Sign in to continue your application", exact: true })).toHaveAttribute(
    "href",
    `/auth?mode=sign-in&next=${encodeURIComponent("/app/apply/photographer")}`,
  );
  await expect(page.getByText(MINORS_NOTICE)).toHaveCount(0);
  await page.goto("/apply/freelance_model");
  await expect(page.getByText(MINORS_NOTICE)).toBeVisible();
});

test("an unknown role landing page is not found", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  expect((await page.goto("/apply/nothing"))!.status()).toBe(404);
});

test("a signed-in visitor without an application goes to the role form", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await register(page, newEmail("signed-in-landing"), "Synthetic Applicant");
  await page.goto("/apply/freelance_model");
  await expect(page.getByRole("link", { name: "Start application", exact: true })).toHaveAttribute("href", "/app/apply/freelance_model");
});

test("home shows a primary apply button above the fold on a phone and links roles to landing pages", async ({ browser }) => {
  const page = await (await newVisitor(browser, { viewport: { width: 360, height: 740 } })).newPage();
  await page.goto("/");
  const apply = page.locator("main").getByRole("link", { name: "Apply for membership", exact: true }).first();
  await expect(apply).toHaveAttribute("href", "/apply");
  const box = (await apply.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(740);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await expect(page.locator("main").getByRole("link", { name: "Apply as a freelance model", exact: true })).toHaveAttribute("href", "/apply/freelance_model");
  await expect(page.locator("main").getByRole("link", { name: "Apply as a photographer", exact: true })).toHaveAttribute("href", "/apply/photographer");
});

test("header and membership apply links point at the role-first flow", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/membership");
  await expect(page.getByRole("link", { name: "Apply as freelance model", exact: true })).toHaveAttribute("href", "/apply/freelance_model");
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in or apply", exact: true })).toHaveAttribute("href", "/auth");
});

test("the in-app chooser groups roles by application type", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await register(page, newEmail("chooser"), "Synthetic Chooser");
  await page.goto("/app/apply");
  for (const name of ["Model", "Agency", "Photographer", "Brand or client"]) {
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Start application: Freelance model", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Start application: Photographer", exact: true })).toBeVisible();
});

test("a role landing page carries the chosen role through sign-up to its form", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/apply/photographer");
  await page.getByRole("link", { name: "Start application", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/auth" && url.searchParams.get("mode") === "sign-up" && url.searchParams.get("next") === "/app/apply/photographer");
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute(
    "href",
    `/auth?mode=sign-in&next=${encodeURIComponent("/app/apply/photographer")}`,
  );
  await register(page, newEmail("role-flow"), "Synthetic Photographer", "/app/apply/photographer");
  await expect(page).toHaveURL(/\/app\/apply\/photographer$/);
  await expect(page.getByRole("button", { name: "Submit application" })).toBeVisible();
});

test("signing in without an application opens the application chooser", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("fresh-login");
  await register(page, email, "Synthetic Fresh Applicant");
  const other = await (await newVisitor(browser)).newPage();
  await signIn(other, email);
  await expect(other).toHaveURL(/\/app\/apply$/);
});

test("a suspended account without roles stays on the home page and sees the suspension notice", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("suspended-home");
  await register(page, email, "Synthetic Suspended");
  await sql`update users set suspended_at = now() where email = ${email}`;
  await page.goto("/app");
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText("This account is suspended", { exact: true })).toBeVisible();
});


const accessible = async (page: Page) => expect(
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze())
    .violations.map((item) => [item.id, item.nodes.map((node) => node.target)]),
).toEqual([]);

async function fitsWidth(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
}

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

test("the mobile apply chooser shows the profile grid, detail and role selection", async ({ browser }) => {
  const page = await (await newVisitor(browser, phone)).newPage();
  await register(page, newEmail("mobile-wizard"), "Synthetic Mobile Applicant", "/app/apply");
  await page.goto("/app/apply");
  await expect(page.getByRole("heading", { level: 2, name: "Choose your profile" })).toBeVisible();
  for (const type of ["model", "agency", "photographer", "brand"]) {
    await expect(page.locator(`img[src="/apply-images/${type}.webp"]`).first()).toBeVisible();
  }
  const continueButton = page.getByRole("button", { name: "Continue", exact: true });
  await expect(continueButton).toBeDisabled();
  await expect(page.getByRole("button", { name: "Model", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await expect(page.getByRole("button", { name: "Model", exact: true })).toHaveAttribute("aria-pressed", "true");
  await continueButton.click();
  await expect(page.getByRole("heading", { level: 2, name: "Model" })).toBeVisible();
  await expect(page.getByText("Be discovered by verified agencies")).toBeVisible();
  await page.getByRole("button", { name: "Continue as Model" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Select your role" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Freelance model", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Represented model", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Represented model", exact: true }).click();
  await expect(page.getByRole("link", { name: "Start application: Represented model" })).toHaveAttribute("href", "/app/apply/represented_model");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Model" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Choose your profile" })).toBeVisible();
  await page.getByRole("button", { name: "Photographer", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Photographer" })).toBeVisible();
  await expect(page.getByText("Create a professional profile and portfolio")).toBeVisible();
  await page.getByRole("link", { name: "Start application: Photographer" }).click();
  await expect(page).toHaveURL(/\/app\/apply\/photographer$/);
  await expect(page.getByRole("button", { name: "Submit application" })).toBeVisible();
});

test("the mobile apply wizard is accessible and fits a phone on every step", async ({ browser }) => {
  const page = await (await newVisitor(browser, phone)).newPage();
  await register(page, newEmail("mobile-wizard-axe"), "Synthetic Mobile Axe", "/app/apply");
  await page.goto("/app/apply");
  await accessible(page);
  await fitsWidth(page);
  await page.getByRole("button", { name: "Agency", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Agency" })).toBeVisible();
  await accessible(page);
  await fitsWidth(page);
  await page.getByRole("button", { name: "Continue as Agency" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Select your role" })).toBeVisible();
  await accessible(page);
  await fitsWidth(page);
  await page.getByRole("button", { name: "Local agency", exact: true }).click();
  await expect(page.getByRole("link", { name: "Start application: Local agency" })).toBeVisible();
});


test("the mobile apply wizard also shows on tablet widths before the desktop sidebar", async ({ browser }) => {
  const page = await (await newVisitor(browser, { viewport: { width: 912, height: 1200 } })).newPage();
  await register(page, newEmail("tablet-wizard"), "Synthetic Tablet Applicant", "/app/apply");
  await page.goto("/app/apply");
  await expect(page.getByRole("heading", { level: 2, name: "Choose your profile" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Model", exact: true })).toBeVisible();
});
