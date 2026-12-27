import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { today } from "../../lib/domain/dates";
import { grantStaff, pdf, setSetting, sql } from "./fixtures";
import { mailLink, newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";
import { onStaging } from "../staging/target";

async function latestLetter(to: string) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const names = (await readdir(".mail").catch(() => [])).filter((name) => name.includes(to)).sort().reverse();
    for (const name of names) {
      const mail = JSON.parse(await readFile(`.mail/${name}`, "utf8")) as { subject: string; text: string };
      if (mail.subject === "There is an update on your MAD. account") return mail;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No decision email to ${to}`);
}

async function staffPage(browser: Parameters<typeof newVisitor>[0], name = "Synthetic Reviewer"): Promise<Page> {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("staff");
  await register(page, email, name);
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
  const email = newEmail("freelance");
  await register(page, email, name, "/app/apply");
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
  if (!onStaging) {
    const letter = await latestLetter(email);
    expect(letter.text).toContain("Your membership application was approved.");
    expect(letter.text).toContain("/app/membership");
  }
  await page.reload();
  await expect(page.getByText("You are approved. Your membership starts once you activate it.")).toBeVisible();
});

test("a rejected application sends a decision email", async ({ browser }) => {
  test.skip(onStaging, "Decision emails can only be read locally.");
  const page = await (await newVisitor(browser)).newPage();
  const name = `Rejected ${randomUUID().slice(0, 8)}`;
  const email = newEmail("rejected-mail");
  await register(page, email, name, "/app/apply/freelance_model");
  await page.getByLabel("Professional name").fill(name);
  await page.getByLabel("Date of birth").fill("1999-05-05");
  await page.getByLabel("Country of residence").selectOption("BG");
  await page.getByLabel("City of residence").fill("Sofia");
  await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
  await page.getByLabel("Your professional experience").fill("Synthetic experience for a rejected application.");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);

  const admin = await staffPage(browser);
  await admin.goto(`/admin/applications?q=${encodeURIComponent(name)}`);
  await admin.getByRole("link", { name }).click();
  await admin.getByRole("button", { name: "Start review" }).click();
  await expect(admin.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await admin.getByRole("button", { name: "Reject", exact: true }).first().click();
  await admin.getByRole("dialog").getByLabel("Message to the member").fill("The experience section is incomplete.");
  await admin.getByRole("dialog").getByRole("button", { name: "Reject", exact: true }).click();
  await expect(admin.getByText("Rejected").first()).toBeVisible();
  const letter = await latestLetter(email);
  expect(letter.text).toContain("There is a decision on your membership application.");
});

test("a user can have only one application in progress and one role", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("single-role");
  await register(page, email, "Synthetic Single Role");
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

  const [first] = await sql`select a.id, a.role, a.status from applications a join users u on u.id = a.user_id where u.email = ${email}`;
  if (!first) throw new Error("Expected the first application to be saved");
  expect(first).toMatchObject({ role: "freelance_model", status: "draft" });

  await page.goto("/app/apply");
  await expect(page).toHaveURL(/\/app\/application$/);
  await page.goto("/app/apply/photographer");
  await expect(page).toHaveURL(/\/app\/application$/);
  await expect(page.getByRole("link", { name: "Apply for another account type" })).toHaveCount(0);

  const blocked = await page.evaluate(async () => {
    const response = await fetch("/api/v1/applications", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: "photographer", intent: "draft", professionalName: "Synthetic Second Role" }),
    });
    return { status: response.status, payload: await response.json() };
  });
  expect(blocked.status).toBe(409);
  expect(blocked.payload.error.code).toBe("application_exists");
  expect(await sql`select a.id from applications a join users u on u.id = a.user_id where u.email = ${email}`).toHaveLength(1);

  await page.goto("/app/application");
  await page.getByRole("button", { name: "Discard draft" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard draft" }).click();
  await expect(page.getByText("Withdrawn", { exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "Apply for another account type" }).click();
  await expect(page).toHaveURL(/\/app\/apply$/);
  await page.getByRole("link", { name: "Start application: Photographer" }).click();
  await expect(page).toHaveURL(/\/app\/apply\/photographer$/);
});

test("a user with a role cannot start another application", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("has-role");
  await register(page, email, "Synthetic Has Role");
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'freelance_model', 'browser test' from users where email = ${email}`;
  await page.goto("/app/apply");
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/apply/photographer");
  await expect(page).toHaveURL(/\/app$/);
  const blocked = await page.evaluate(async () => {
    const response = await fetch("/api/v1/applications", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: "photographer", intent: "draft", professionalName: "Synthetic Photographer" }),
    });
    return { status: response.status, payload: await response.json() };
  });
  expect(blocked.status).toBe(409);
  expect(blocked.payload.error.code).toBe("role_exists");
});

test("a super administrator can review and approve their own application", async ({ browser }) => {
  const name = `Super Own ${randomUUID().slice(0, 8)}`;
  const page = await staffPage(browser, name);
  await page.goto("/app/apply/freelance_model");
  await page.getByLabel("Professional name").fill(name);
  await page.getByLabel("Date of birth").fill("1999-05-05");
  await page.getByLabel("Country of residence").selectOption("BG");
  await page.getByLabel("City of residence").fill("Sofia");
  await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
  await page.getByLabel("Your professional experience").fill("Synthetic experience for the super administrator application.");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);

  await page.goto(`/admin/applications?q=${encodeURIComponent(name)}`);
  await page.getByRole("link", { name }).click();
  await expect(page.getByText("This is your own application", { exact: false })).toHaveCount(0);
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByText("Verified", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved").first()).toBeVisible();
});

test("under 18: blocked when closed, then the guardian decides", async ({ browser }) => {
  test.skip(onStaging, "The guardian invitation link is only stored hashed, and it changes the minors settings of the shared staging site.");
  const year = Number(today().slice(0, 4));
  const page = await (await newVisitor(browser)).newPage();
  const name = `Young ${randomUUID().slice(0, 8)}`;
  await register(page, newEmail("minor"), name, "/app/apply/represented_model");
  const guardianEmail = newEmail("guardian");
  const closed = "Registration for people under 18 is not open yet. It opens once";
  const fill = async (open: boolean) => {
    await page.goto("/app/apply/represented_model");
    await expect(page.getByLabel("Guardian’s full name")).toHaveCount(0);
    await page.getByLabel("Professional name").fill("Synthetic Young Model");
    await page.getByLabel("Date of birth").fill(`${year - 16}-01-01`);
    if (open) {
      await page.getByLabel("Guardian’s full name").fill("Synthetic Guardian");
      await page.getByLabel("Guardian’s email address").fill(guardianEmail);
      await page.getByLabel("Relationship to you").fill("Mother");
    } else {
      await expect(page.getByLabel("Date of birth")).toHaveAccessibleDescription(new RegExp(closed));
      await expect(page.getByLabel("Guardian’s full name")).toHaveCount(0);
    }
    await page.getByLabel("Country of residence").selectOption("BG");
    await page.getByLabel("City of residence").fill("Plovdiv");
    await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
    await page.getByLabel("Your professional experience").fill("Synthetic experience used by an automated test.");
    await page.getByRole("radio", { name: "My agency is not listed yet" }).check();
    await page.getByLabel("Agency name").fill("Sample Mother Agency");
      await page.getByLabel("Country of your agency").selectOption("BG");
    await page.getByLabel("City of your agency").fill("Sofia");
    await page.getByLabel("Represented since").fill(`${year - 1}-01-01`);
    await page.getByLabel("Proof of representation").setInputFiles(pdf("contract.pdf"));
    await expect(page.getByText("contract.pdf").first()).toBeVisible();
    await page.getByRole("button", { name: "Submit application" }).click();
  };
  await setSetting("minors.registration_open", false);
  await fill(false);
  await expect(page.getByRole("alert").filter({ hasText: "Registration for people under 18 is not open yet" })).toBeVisible();
  await setSetting("minors.registration_open", true);
  await setSetting("minors.minimum_age", 14);
  await fill(true);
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
