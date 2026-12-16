import { expect, test } from "@playwright/test";
import { newVisitor } from "./helpers";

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
