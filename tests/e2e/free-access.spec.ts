import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { grantRole, grantStaff, sql } from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

async function staffPage(browser: Parameters<typeof newVisitor>[0]): Promise<Page> {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("staff");
  await register(page, email, "Synthetic Administrator");
  await grantStaff(email, "super_admin");
  await turnOnTwoFactor(page);
  return page;
}

/** Links like this one were sent before discount codes replaced them, and have to keep working. */
async function sentInvitation(recipient: string): Promise<string> {
  const characters = randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
  const code = `MAD-${characters.match(/.{4}/g)!.join("-")}`;
  await sql`insert into free_passes (code, recipient, months, expires_at, created_by) select ${code}, ${recipient}, 12, now() + interval '90 days', user_id from staff_roles limit 1`;
  return `/invited/${code}`;
}

test("an invited person completes the registration without a payment step", async ({ browser }) => {
  const admin = await staffPage(browser);
  const recipient = `Anna ${randomUUID().slice(0, 6)}`;
  const link = await sentInvitation(recipient);

  const page = await (await newVisitor(browser)).newPage();
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${recipient}, your membership is on us`);
  await page.getByRole("link", { name: "Create your account" }).click();
  await expect(page).toHaveURL(/mode=sign-up/);
  await register(page, newEmail("invited"), recipient, link);
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await expect(page).toHaveURL(/\/app\/apply$/);
  await expect(page.getByText("Your membership is free", { exact: true })).toBeVisible();
  await expect(page.getByText("Free with your invitation").first()).toBeVisible();

  await page.getByRole("link", { name: "Start application: Freelance model" }).click();
  await page.getByLabel("Professional name").fill("Synthetic Model");
  await page.getByLabel("Date of birth").fill("1999-05-05");
  await page.getByLabel("Country of residence").selectOption("BG");
  await page.getByLabel("City of residence").fill("Sofia");
  await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
  await page.getByLabel("Your professional experience").fill("Synthetic experience used by an automated test.");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);
  await expect(page.getByText("It starts by itself as soon as your application is approved.")).toBeVisible();

  await admin.goto(`/admin/applications?q=${encodeURIComponent(recipient)}`);
  await admin.getByRole("link", { name: recipient }).click();
  await admin.getByRole("button", { name: "Start review" }).click();
  await admin.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(admin.getByText("Verified", { exact: true })).toBeVisible();
  await admin.getByRole("button", { name: "Approve" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(admin.getByText("Approved").first()).toBeVisible();

  await page.reload();
  await expect(page.getByText("You are approved and your membership is active.")).toBeVisible();
  await page.goto("/app/membership");
  await expect(page.getByText(/Your membership is free until/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue to payment" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Manage or cancel" })).toHaveCount(0);
  await page.goto("/app");

  await admin.goto("/admin/discount-codes");
  await expect(admin.getByRole("row").filter({ hasText: recipient }).getByText("In use")).toBeVisible();

  const stranger = await (await newVisitor(browser)).newPage();
  await stranger.goto(link);
  await expect(stranger.getByRole("heading", { name: "This invitation has been used" })).toBeVisible();
});

test("an approved member can type the code instead of paying", async ({ browser }) => {
  await staffPage(browser);
  const link = await sentInvitation(`Code ${randomUUID().slice(0, 6)}`);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("typed");
  await register(page, email);
  await grantRole(email, "photographer", { paid: false });
  await page.goto("/app/membership");
  await page.getByText("Have a code?").click();
  await page.getByLabel("Code", { exact: true }).fill(link.split("/").at(-1)!.toLowerCase());
  await page.getByRole("button", { name: "Use code" }).click();
  await expect(page.getByText(/Your membership is free until/)).toBeVisible();
});
