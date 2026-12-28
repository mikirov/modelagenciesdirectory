import { expect, test } from "@playwright/test";
import { MEMBER_ROLES } from "../../lib/domain/constants";
import { today } from "../../lib/domain/dates";
import { apply, decide, openApplication, person, sql, staffMember, verifyAndApprove } from "./support";
import { sandboxPrice } from "../sandbox-price";

for (const role of MEMBER_ROLES) {
  test(`${role}: apply, get approved, and see the right price to pay`, async ({ browser }) => {
    const applicant = await person(browser, role.replace("_", "-"));
    await apply(applicant, role);
    await applicant.page.goto("/app/agencies");
    await expect(applicant.page).toHaveURL(/\/app\/application/);

    const staff = await staffMember(browser, "membership_reviewer", "verification_reviewer");
    await openApplication(staff.page, applicant.name);
    await verifyAndApprove(staff.page);

    await applicant.page.goto("/app/application");
    await expect(applicant.page.getByText("You are approved. Your membership starts once you activate it.")).toBeVisible();
    const roles = await sql`select role from user_roles where user_id = ${applicant.id} and revoked_at is null`;
    expect(roles.map((row) => row.role)).toEqual([role]);

    await applicant.page.goto("/app/agencies");
    await expect(applicant.page).toHaveURL(/\/app\/membership/);
    await expect(applicant.page.getByText(`${await sandboxPrice(role)} a month`)).toBeVisible();
  });
}

test("a rejected applicant reads the reason and can apply again", async ({ browser }) => {
  const applicant = await person(browser, "rejected");
  await apply(applicant, "freelance_model");
  const staff = await staffMember(browser, "membership_reviewer", "verification_reviewer");
  await openApplication(staff.page, applicant.name);
  await decide(staff.page, staff.page.getByRole("button", { name: "Reject", exact: true }).first(), {
    confirm: "Reject", fill: { "Message to the member": "Synthetic reason for the decision." },
  });
  await expect(staff.page.getByText("Rejected").first()).toBeVisible();

  await applicant.page.goto("/app/application");
  await expect(applicant.page.getByText("Synthetic reason for the decision.").first()).toBeVisible();
  await applicant.page.goto("/app/agencies");
  await expect(applicant.page).toHaveURL(/\/app\/application/);
  await applicant.page.getByRole("link", { name: "Edit and apply again" }).click();
  await expect(applicant.page.getByLabel("Professional name")).toHaveValue(applicant.name);
  await applicant.page.getByRole("button", { name: "Submit application" }).click();
  await expect(applicant.page.getByText("Application received").first()).toBeVisible();
});

test("someone under 18 is refused while registration for minors is closed", async ({ browser }) => {
  const [setting] = await sql<{ value: unknown }[]>`select value from platform_settings where key = 'minors.registration_open'`;
  test.skip(setting?.value === true, "Registration for minors is open on staging.");
  const applicant = await person(browser, "minor");
  const { page } = applicant;
  await page.goto("/app/apply/freelance_model");
  await page.getByLabel("Professional name").fill(applicant.name);
  await page.getByLabel("Date of birth").fill(`${Number(today().slice(0, 4)) - 16}-01-01`);
  await page.getByLabel("Country of residence").selectOption("BG");
  await page.getByLabel("City of residence").fill("Sofia");
  await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
  await page.getByLabel("Your professional experience").fill("Synthetic experience used by an automated staging test.");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Registration for people under 18 is not open yet" })).toBeVisible();
  const submitted = await sql`select id from applications where user_id = ${applicant.id} and status <> 'draft'`;
  expect(submitted).toHaveLength(0);
});
