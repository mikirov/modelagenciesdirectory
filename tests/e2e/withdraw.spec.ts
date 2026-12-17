import { expect, test } from "@playwright/test";
import { newVisitor } from "./helpers";

test("the withdrawal page and API are no longer available", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const response = await page.goto("/withdraw");
  expect(response!.status()).toBe(404);
  await page.goto("/membership");
  await expect(page.getByRole("link", { name: "Withdraw from contract here" })).toHaveCount(0);
  const api = await page.evaluate(async () => {
    const reply = await fetch("/api/v1/withdrawals", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Synthetic Person", accountEmail: "withdraw@example.test" }),
    });
    return reply.status;
  });
  expect(api).toBe(404);
});
