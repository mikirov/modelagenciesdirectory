import { expect, test } from "@playwright/test";
import { newVisitor } from "./helpers";

test("the withdrawal page is no longer available", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const response = await page.goto("/withdraw");
  expect(response!.status()).toBe(404);
  await page.goto("/membership");
  await expect(page.getByRole("link", { name: "Withdraw from contract here" })).toHaveCount(0);
});
