import { expect, test } from "@playwright/test";
import { setSetting } from "./fixtures";
import { newEmail, newVisitor, register } from "./helpers";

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
    `/sign-up?next=${encodeURIComponent("/app/apply/photographer")}`,
  );
  await expect(page.getByRole("link", { name: "Sign in to continue your application", exact: true })).toHaveAttribute(
    "href",
    `/sign-in?next=${encodeURIComponent("/app/apply/photographer")}`,
  );
  await setSetting("minors.registration_open", true);
  await setSetting("minors.minimum_age", 14);
  await page.goto("/apply/freelance_model");
  await expect(page.getByText(/parent or legal guardian/)).toBeVisible();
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
  await expect(page.getByRole("banner").getByRole("link", { name: "Apply", exact: true })).toHaveAttribute("href", "/apply");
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
