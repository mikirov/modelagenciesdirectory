import { expect } from "@playwright/test";
import { STAFF_ROLES, type StaffRole, PRODUCTS } from "../../lib/domain/constants";
import { approvedMember, decide, expectHealthyPage, NOT_FOUND, person, sql, staffMember, uniqueName, watch, test } from "./support";
import { sandboxPrice } from "../sandbox-price";
import { signIn } from "../e2e/helpers";

/** Written out rather than read from the code, so a permission that changes by mistake is noticed. */
const PAGES: Record<string, StaffRole[]> = {
  applications: ["membership_reviewer"],
  verification: ["verification_reviewer"],
  claims: ["verification_reviewer"],
  relationships: ["verification_reviewer"],
  reviews: ["content_moderator"],
  cases: ["case_reviewer"],
  reports: ["verification_reviewer"],
  abuse: ["content_moderator"],
  support: ["membership_reviewer", "billing_admin"],
  privacy: [],
  agencies: ["verification_reviewer"],
  models: ["membership_reviewer"],
  photographers: ["membership_reviewer"],
  brands: ["membership_reviewer"],
  users: ["membership_reviewer"],
  billing: ["billing_admin"],
  "free-access": ["billing_admin"],
  audit: [],
  policies: [],
  settings: [],
};

for (const role of STAFF_ROLES) {
  test(`${role} opens exactly the admin pages the role allows`, async ({ browser }) => {
    test.setTimeout(300_000);
    const { page } = await staffMember(browser, role);
    const problems = watch(page);
    await expectHealthyPage(page, "/admin");
    for (const [name, allowed] of Object.entries(PAGES)) {
      const path = `/admin/${name}`;
      if (role === "super_admin" || allowed.includes(role)) await expectHealthyPage(page, path);
      else {
        await page.goto(path);
        await expect.soft(page.getByText(NOT_FOUND), `${path} is closed to ${role}`).toBeVisible();
      }
    }
    expect(problems).toEqual([]);
  });
}

test("members and visitors cannot open administration", async ({ browser }) => {
  const member = await approvedMember(browser, "mother_agency", { paid: true });
  for (const name of ["", ...Object.keys(PAGES).map((page) => `/${page}`)]) {
    await member.page.goto(`/admin${name}`);
    await expect.soft(member.page.getByText(NOT_FOUND), `/admin${name}`).toBeVisible();
  }
  await member.page.context().clearCookies({ name: /session/ });
  await member.page.goto("/admin");
  await expect(member.page).toHaveURL(/\/auth|\/sign-in/);
});

test("suspending an account signs the person out, and lifting it lets them back in", async ({ browser }) => {
  const member = await approvedMember(browser, "photographer", { paid: true });
  const staff = await staffMember(browser, "super_admin");
  const reason = "Synthetic suspension by an automated test.";
  await staff.page.goto(`/admin/users/${member.id}`);
  await decide(staff.page, staff.page.getByRole("button", { name: "Suspend account" }), { confirm: "Suspend account", fill: { Reason: reason } });
  await expect(staff.page.getByText(/^Suspended since /)).toBeVisible();
  await member.page.goto("/app/agencies");
  await expect(member.page.getByRole("heading", { name: "Agency directory" })).toHaveCount(0);

  await staff.page.goto(`/admin/audit?id=${member.id}`);
  await expect(staff.page.getByText(reason).first()).toBeVisible();

  await staff.page.goto(`/admin/users/${member.id}`);
  await decide(staff.page, staff.page.getByRole("button", { name: "Lift suspension" }), { confirm: "Lift suspension", fill: { Reason: "Synthetic end of the suspension." } });
  await expect(staff.page.getByRole("button", { name: "Suspend account" })).toBeVisible();
  await signIn(member.page, member.email);
  await expect(member.page).toHaveURL(/\/app/);
  await member.page.goto("/app/agencies");
  await expect(member.page.getByRole("heading", { name: "Agency directory" })).toBeVisible();
});

test("a super administrator gives and takes away a staff role", async ({ browser }) => {
  const colleague = await person(browser, "colleague");
  const staff = await staffMember(browser, "super_admin");
  await staff.page.goto(`/admin/users/${colleague.id}`);
  await staff.page.getByRole("radio", { name: "Billing administrator" }).check();
  await staff.page.locator("form").filter({ has: staff.page.getByRole("button", { name: "Give role" }) }).getByLabel("Reason").fill("Synthetic staff role for an automated test.");
  await staff.page.getByRole("button", { name: "Give role" }).click();
  await expect(staff.page.getByRole("button", { name: "Take away Billing administrator" })).toBeVisible();
  await colleague.page.goto("/admin");
  await expect(colleague.page).toHaveURL(/settings\/security\?required=1/);

  await decide(staff.page, staff.page.getByRole("button", { name: "Take away Billing administrator" }), { confirm: "Take away", fill: { Reason: "Synthetic end of the staff role." } });
  await expect(staff.page.getByRole("button", { name: "Take away Billing administrator" })).toHaveCount(0);
  await colleague.page.goto("/admin");
  await expect(colleague.page.getByText(NOT_FOUND)).toBeVisible();
});

test("support: a member asks, staff answer and close, and the member reads it", async ({ browser }) => {
  const member = await person(browser, "support");
  const subject = uniqueName("Question");
  await member.page.goto("/app/support");
  await member.page.getByLabel("Topic").selectOption({ index: 1 });
  await member.page.getByLabel("Subject").fill(subject);
  await member.page.getByLabel("Message", { exact: true }).fill("Synthetic question from an automated test.");
  await member.page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(member.page).toHaveURL(/\/app\/support\/.+/);

  const staff = await staffMember(browser, "billing_admin");
  await staff.page.goto(`/admin/support?q=${encodeURIComponent(member.email)}`);
  await staff.page.getByRole("link", { name: subject }).click();
  await staff.page.getByLabel("Message to the member", { exact: true }).fill("Synthetic answer from support.");
  await staff.page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(staff.page.getByText("Reply sent")).toBeVisible();
  await member.page.reload();
  await expect(member.page.getByText("Synthetic answer from support.")).toBeVisible();

  await decide(staff.page, staff.page.getByRole("button", { name: "Close", exact: true }), { confirm: "Close", fill: { "Last message to the member": "Synthetic last message." } });
  await member.page.reload();
  await expect(member.page.getByText("Synthetic last message.")).toBeVisible();
  await expect(member.page.getByText("This is closed.")).toBeVisible();
});

test("a withdrawn free invitation stops working", async ({ browser }) => {
  const staff = await staffMember(browser, "billing_admin");
  const recipient = uniqueName("Guest");
  await staff.page.goto("/admin/free-access");
  await staff.page.getByLabel("Who is it for?").fill(recipient);
  await staff.page.getByRole("button", { name: "Create link" }).click();
  const row = staff.page.getByRole("row").filter({ hasText: recipient });
  const code = (await row.getByText(/^MAD-/).textContent())!;
  const guest = await person(browser, "guest");
  await guest.page.goto(`/invited/${code}`);
  await expect(guest.page.getByRole("button", { name: "Accept and continue" })).toBeVisible();

  await decide(staff.page, row.getByRole("button", { name: "Withdraw" }), { confirm: "Withdraw" });
  await expect(row.getByText("Withdrawn")).toBeVisible();
  await guest.page.goto(`/invited/${code}`);
  await expect(guest.page.getByRole("button", { name: "Accept and continue" })).toHaveCount(0);
});

test("a contract withdrawal reaches billing staff and can be marked handled", async ({ browser }) => {
  const member = await approvedMember(browser, "brand_client", { paid: true });
  await member.page.goto("/withdraw");
  const name = member.page.getByLabel("Your name");
  if (await name.isEditable()) await name.fill(member.name);
  await member.page.getByRole("combobox", { name: /^Membership/ }).selectOption("brand_client");
  await member.page.getByRole("button", { name: "Confirm withdrawal here" }).click();
  await expect(member.page.getByText("We received your withdrawal")).toBeVisible();

  const staff = await staffMember(browser, "billing_admin");
  await staff.page.goto("/admin/billing");
  const row = staff.page.getByRole("listitem").filter({ hasText: member.email });
  await expect(row.getByText("Linked to an account")).toBeVisible();
  await decide(staff.page, row.getByRole("button", { name: "Mark handled" }), { confirm: "Mark handled", fill: { Reason: "Synthetic withdrawal by an automated test." } });
  await expect(row).toHaveCount(0);
  const [request] = await sql`select handled_at from withdrawal_requests where user_id = ${member.id}`;
  expect(request!.handled_at).not.toBeNull();
});

test("the settings page shows the prices that members pay", async ({ browser }) => {
  const { page } = await staffMember(browser, "super_admin");
  await page.goto("/admin/settings");
  for (const product of PRODUCTS) {
    await expect(page.locator(`[id="pricing.${product}"]`)).toContainText(await sandboxPrice(product));
  }
});
