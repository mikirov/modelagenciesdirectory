import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { today } from "../../lib/domain/dates";
import { grantStaff, pdf, setSetting, sql } from "./fixtures";
import { mailLink, newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";
import { onStaging } from "../staging/target";

async function staffPage(browser: Parameters<typeof newVisitor>[0]): Promise<Page> {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("staff");
  await register(page, email, "Synthetic Reviewer");
  await page.goto("/admin");
  await expect(page.getByText("This page is not here")).toBeVisible();
  await grantStaff(email, "super_admin");
  await page.goto("/admin");
  await expect(page).toHaveURL(/settings\/security\?required=1/);
  await turnOnTwoFactor(page);
  return page;
}

test("freelance model: apply, answer a question, get approved", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const name = `Freelance ${randomUUID().slice(0, 8)}`;
  await register(page, newEmail("freelance"), name, "/app/apply");
  await page.getByRole("link", { name: "Start application: Freelance model" }).click();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Check the highlighted answers" })).toBeVisible();
  await page.getByLabel("Professional name").fill("Synthetic Model");
  await page.getByLabel("Date of birth").fill("1999-05-05");
  await page.getByLabel("Country of residence").selectOption("BG");
  await page.getByLabel("City of residence").fill("Sofia");
  await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
  await page.getByLabel("Your professional experience").fill("Synthetic experience used by an automated test.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Professional name")).toHaveValue("Synthetic Model");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);
  await expect(page.getByText("Application received").first()).toBeVisible();
  await page.goto("/app");
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/apply/freelance_model");
  await expect(page.getByRole("link", { name: "View application", exact: true })).toHaveAttribute("href", "/app/application");
  await page.goto("/app/application");

  const admin = await staffPage(browser);
  await admin.goto(`/admin/applications?q=${encodeURIComponent(name)}`);
  await admin.getByRole("link", { name }).click();
  await admin.getByRole("button", { name: "Start review" }).click();
  await admin.getByRole("button", { name: "Request information" }).click();
  await admin.getByRole("dialog").getByLabel("Message to the member").fill("Please add the years you have worked.");
  await admin.getByRole("dialog").getByRole("button", { name: "Request information" }).click();
  await expect(admin.getByText("More information required").first()).toBeVisible();

  await page.reload();
  await expect(page.getByText("Please add the years you have worked.").first()).toBeVisible();
  await page.getByRole("link", { name: "Update application" }).click();
  await page.getByLabel("Your professional experience").fill("Synthetic experience from 2019 to 2026, used by an automated test.");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);

  await admin.reload();
  await admin.getByRole("button", { name: "Start review" }).click();
  await admin.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(admin.getByText("Verified", { exact: true })).toBeVisible();
  await admin.getByRole("button", { name: "Approve" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(admin.getByText("Approved").first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("You are approved. Your membership starts once you activate it.")).toBeVisible();
});

test("a member can start an application for another account type and the first stays unchanged", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("multi-role");
  await register(page, email, "Synthetic Multi Role");
  await expect(page).toHaveURL(/\/app\/apply$/);
  await page.getByRole("link", { name: "Start application: Freelance model" }).click();
  await page.getByLabel("Professional name").fill("Synthetic First Role");
  await page.getByLabel("Date of birth").fill("1999-05-05");
  await page.getByLabel("Country of residence").selectOption("BG");
  await page.getByLabel("City of residence").fill("Sofia");
  await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
  await page.getByLabel("Your professional experience").fill("Synthetic first application used by an automated test.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();

  const [first] = await sql`select a.id, a.role, a.status, a.answers, a.date_of_birth as "dateOfBirth", a.updated_at as "updatedAt"
    from applications a join users u on u.id = a.user_id where u.email = ${email}`;
  if (!first) throw new Error("Expected the first application to be saved");
  expect(first).toMatchObject({ role: "freelance_model", status: "draft" });

  await page.goto("/app");
  await expect(page).toHaveURL(/\/app$/);
  await page.getByRole("link", { name: "Apply for another account type" }).click();
  await expect(page).toHaveURL(/\/app\/apply$/);
  await page.getByRole("link", { name: "Start application: Photographer" }).click();
  await expect(page).toHaveURL(/\/app\/apply\/photographer$/);
  await page.getByLabel("Professional name").fill("Synthetic Second Role");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();

  await page.goto("/app/application");
  await expect(page).toHaveURL(/\/app\/application$/);
  await expect(page.getByRole("heading", { name: "Freelance model", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Photographer", exact: true })).toBeVisible();
  await expect(page.getByText("Draft", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Apply for another account type" })).toHaveAttribute("href", "/app/apply");

  const rows = await sql`select a.id, a.role, a.status, a.answers, a.date_of_birth as "dateOfBirth", a.updated_at as "updatedAt"
    from applications a join users u on u.id = a.user_id where u.email = ${email}`;
  expect(rows.map((row) => row.role).sort()).toEqual(["freelance_model", "photographer"]);
  expect(rows.find((row) => row.id === first.id)).toEqual(first);
});

test("under 18: blocked when closed, then the guardian decides", async ({ browser }) => {
  test.skip(onStaging, "The guardian invitation link is only stored hashed, and it changes the minors settings of the shared staging site.");
  const year = Number(today().slice(0, 4));
  const page = await (await newVisitor(browser)).newPage();
  const name = `Young ${randomUUID().slice(0, 8)}`;
  await register(page, newEmail("minor"), name, "/app/apply/represented_model");
  const guardianEmail = newEmail("guardian");
  const fill = async () => {
    await page.goto("/app/apply/represented_model");
    await expect(page.getByLabel("Guardian’s full name")).toHaveCount(0);
    await page.getByLabel("Professional name").fill("Synthetic Young Model");
    await page.getByLabel("Date of birth").fill(`${year - 16}-01-01`);
    await page.getByLabel("Guardian’s full name").fill("Synthetic Guardian");
    await page.getByLabel("Guardian’s email address").fill(guardianEmail);
    await page.getByLabel("Relationship to you").fill("Mother");
    await page.getByLabel("Country of residence").selectOption("BG");
    await page.getByLabel("City of residence").fill("Plovdiv");
    await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
    await page.getByLabel("Your professional experience").fill("Synthetic experience used by an automated test.");
    await page.getByRole("radio", { name: "My agency is not listed yet" }).check();
    await page.getByLabel("Agency name").fill("Sample Mother Agency");
    await page.getByLabel("Agency type").selectOption("mother");
    await page.getByLabel("Country of your agency").selectOption("BG");
    await page.getByLabel("City of your agency").fill("Sofia");
    await page.getByLabel("Represented since").fill(`${year - 1}-01-01`);
    await page.getByLabel("Proof of identity").setInputFiles(pdf("identity.pdf"));
    await expect(page.getByText("identity.pdf").first()).toBeVisible();
    await page.getByLabel("Proof of representation").setInputFiles(pdf("contract.pdf"));
    await expect(page.getByText("contract.pdf").first()).toBeVisible();
    await page.getByRole("button", { name: "Submit application" }).click();
  };
  await setSetting("minors.registration_open", false);
  await fill();
  await expect(page.getByRole("alert").filter({ hasText: "Registration for people under 18 is not open yet" })).toBeVisible();
  await setSetting("minors.registration_open", true);
  await setSetting("minors.minimum_age", 14);
  await fill();
  await expect(page.getByText("Waiting for guardian").first()).toBeVisible();

  const guardian = await (await newVisitor(browser)).newPage();
  const invite = new URL(await mailLink(guardianEmail, /consent/i)).pathname;
  await guardian.goto(invite);
  await expect(guardian.getByRole("heading", { level: 1 })).toContainText("needs your consent");
  await register(guardian, guardianEmail, "Synthetic Guardian", invite);
  await guardian.goto(invite);
  await guardian.getByLabel("Having a MAD. account").check();
  await guardian.getByLabel(/Processing of personal data/).check();
  await guardian.getByLabel("Proof of your identity and guardianship").setInputFiles(pdf("guardian.pdf"));
  await expect(guardian.getByText("guardian.pdf").first()).toBeVisible();
  await guardian.getByLabel(/I am 18 or older/).check();
  await guardian.getByRole("button", { name: "Give consent" }).click();
  await expect(guardian).toHaveURL(/\/app\/guardian/);
  await expect(guardian.getByText("Consent given, check pending")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Application received").first()).toBeVisible();
});
