import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { grantRole, grantStaff } from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

async function staffPage(browser: Parameters<typeof newVisitor>[0]): Promise<Page> {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("staff");
  await register(page, email, "Synthetic Administrator");
  await grantStaff(email, "super_admin");
  await turnOnTwoFactor(page);
  return page;
}

async function createInvitation(admin: Page, recipient: string): Promise<string> {
  await admin.goto("/admin/free-access");
  await admin.getByLabel("Who is it for?").fill(recipient);
  await admin.getByRole("button", { name: "Create link" }).click();
  await expect(admin.getByText("The link is ready.")).toBeVisible();
  const row = admin.getByRole("row").filter({ hasText: recipient });
  await expect(row.getByText("Not used yet")).toBeVisible();
  const code = (await row.getByText(/^MAD-/).textContent())!;
  return `/invited/${code}`;
}

test("an invited person completes the registration without a payment step", async ({ browser }) => {
  const admin = await staffPage(browser);
  const recipient = `Anna ${randomUUID().slice(0, 6)}`;
  const link = await createInvitation(admin, recipient);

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

  await admin.goto("/admin/free-access");
  await expect(admin.getByRole("row").filter({ hasText: recipient }).getByText("In use")).toBeVisible();

  const stranger = await (await newVisitor(browser)).newPage();
  await stranger.goto(link);
  await expect(stranger.getByRole("heading", { name: "This invitation has been used" })).toBeVisible();
});

test("an approved member can type the code instead of paying", async ({ browser }) => {
  const admin = await staffPage(browser);
  const link = await createInvitation(admin, `Code ${randomUUID().slice(0, 6)}`);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("typed");
  await register(page, email);
  await grantRole(email, "photographer", { paid: false });
  await page.goto("/app/membership");
  await page.getByText("Have an invitation code?").click();
  await page.getByLabel("Invitation code").fill("MAD-0000-0000-0000");
  await page.getByRole("button", { name: "Use code" }).click();
  await expect(page.getByText("This invitation code does not work.")).toBeVisible();
  await page.getByLabel("Invitation code").fill(link.split("/").at(-1)!.toLowerCase());
  await page.getByRole("button", { name: "Use code" }).click();
  await expect(page.getByText(/Your membership is free until/)).toBeVisible();
});
