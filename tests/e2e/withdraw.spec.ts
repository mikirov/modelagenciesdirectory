import { readdir, readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { sql } from "./fixtures";
import { newEmail, newVisitor } from "./helpers";
import { onStaging } from "../staging/target";

/** The online withdrawal function (Article 11a): reachable from every page, two clear steps, a confirmation at once. */
test("anyone can withdraw online from the link on every page, and gets a confirmation", async ({ browser }) => {
  const context = await newVisitor(browser);
  const page = await context.newPage();
  await page.goto("/agencies");
  await page.getByRole("contentinfo").getByRole("link", { name: "Withdraw from contract here" }).click();
  await expect(page).toHaveURL(/\/withdraw$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Withdraw from your membership");

  const email = newEmail("withdraw");
  await page.getByLabel("Your name").fill("Synthetic Person");
  await page.getByLabel("Email address of the account").fill(email);
  await page.getByRole("combobox", { name: /^Membership/ }).selectOption("represented_model");
  await page.getByRole("button", { name: "Confirm withdrawal here" }).click();
  await expect(page.getByText("We received your withdrawal")).toBeVisible();

  const [row] = await sql`select name, product, acknowledged_at from withdrawal_requests where account_email = ${email}`;
  expect(row).toMatchObject({ name: "Synthetic Person", product: "represented_model" });
  expect(row!.acknowledged_at).not.toBeNull();
  if (onStaging) return;
  const [file] = (await readdir(".mail")).filter((name) => name.includes(email));
  const mail = JSON.parse(await readFile(`.mail/${file}`, "utf8")) as { subject: string; text: string };
  expect(mail.subject).toBe("We received your withdrawal");
  expect(mail.text).toContain("Represented model membership");
  expect(mail.text).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);
});
