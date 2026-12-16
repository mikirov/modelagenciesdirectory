import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "../e2e/helpers";
import { grantStaff, pdf, readSetting, setSetting, sql, velisheAgency } from "./fixtures";

async function makeMember(page: Page, email: string, role: "represented_model" | "mother_agency") {
  await register(page, email, "Staging Flow Member");
  await sql`insert into user_roles (user_id, role, granted_by) select id, ${role}, 'staging flow test' from users where email = ${email}`;
  await sql`insert into memberships (user_id, product, status) select id, ${role === "represented_model" ? "represented_model" : "mother_agency"}, 'active' from users where email = ${email}`;
}

async function decide(page: Page, button: string, fill?: (dialog: ReturnType<Page["getByRole"]>) => Promise<void>) {
  await page.getByRole("button", { name: button, exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await fill?.(dialog);
  await dialog.getByRole("button", { name: button, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test("Velishe: a review, a reply and a dispute on a disposable clone", async ({ browser }) => {
  test.setTimeout(240_000);
  const agency = await velisheAgency();
  const previous = await readSetting("visibility.public_agency_reviews");
  const previousReplyWindow = await readSetting("reviews.reply_window_days");
  await setSetting("visibility.public_agency_reviews", "full");
  await setSetting("reviews.reply_window_days", 7);
  const title = `Staging clone review ${randomUUID().slice(0, 6)}`;
  const reviewBody = "I was represented by Velishe during a placement this season. The commission and the deductions were explained before I signed, the statements matched the bookings, and the team answered questions about travel and accommodation.";
  const replyBody = "Thank you for documenting your experience. We are glad the statements and the commission were clear, and we will keep explaining every deduction before a contract is signed.";
  const statement = "The review is inaccurate about how the placement was arranged. The agreement was confirmed in writing before the start date and the agency covered the costs that were listed in advance.";

  const [model, owner, staff, visitor] = await Promise.all([1, 2, 3, 4].map(async () => (await newVisitor(browser)).newPage())) as [Page, Page, Page, Page];
  try {
    await makeMember(model, newEmail("staging-model"), "represented_model");
    const ownerEmail = newEmail("staging-owner");
    await makeMember(owner, ownerEmail, "mother_agency");
    await sql`insert into agency_representatives (agency_id, user_id) select ${agency.id}, id from users where email = ${ownerEmail}`;

    const staffEmail = newEmail("staging-staff");
    await register(staff, staffEmail, "Staging Flow Reviewer");
    for (const role of ["verification_reviewer", "content_moderator", "case_reviewer"] as const) await grantStaff(staffEmail, role);
    await turnOnTwoFactor(staff);

    const isPublic = async (shown: boolean) => {
      await visitor.goto(`/agencies/${agency.slug}`);
      await expect(visitor.getByRole("heading", { level: 1 })).toContainText(agency.name);
      await expect(visitor.getByText(title)).toHaveCount(shown ? 1 : 0);
    };

    await model.goto(`/app/relationships/new?agency=${agency.id}`);
    await model.getByLabel("Kind of work").selectOption("placement");
    await model.getByLabel("Start date").fill("2026-01-10");
    await model.getByLabel("What did you do together?").fill("Staging placement used by the staging flow test.");
    await model.getByLabel("Evidence").setInputFiles(pdf("contract.pdf"));
    await expect(model.getByText("contract.pdf").first()).toBeVisible();
    await model.getByRole("button", { name: "Send for checking" }).click();
    await expect(model).toHaveURL(/\/app\/relationships$/);

    await staff.goto("/admin/relationships");
    const panel = staff.locator("section").filter({ hasText: agency.name });
    await expect(panel.getByRole("button", { name: /contract\.pdf/ })).toBeVisible();
    await panel.getByRole("button", { name: "Verify" }).click();
    await expect(panel).toHaveCount(0);

    await model.reload();
    await model.getByRole("link", { name: "Write review" }).click();
    await model.getByLabel("Title").fill(title);
    for (const group of await model.getByRole("radiogroup").all()) await group.getByText("2", { exact: true }).click();
    await model.getByLabel("Your review").fill(reviewBody);
    await model.getByLabel(/This is my own professional experience/).check();
    await model.getByRole("button", { name: "Send to moderation" }).click();
    await expect(model.getByText("Review under moderation").first()).toBeVisible();

    await staff.goto("/admin/reviews");
    await staff.getByRole("link", { name: title }).click();
    await decide(staff, "Approve", (dialog) => dialog.getByLabel("Internal note").fill("Staging flow check."));
    await expect(staff.getByText("Right of reply open").first()).toBeVisible();
    await isPublic(false);

    await owner.goto("/app/reviews?view=about");
    await owner.getByRole("button", { name: "Reply", exact: true }).click();
    await owner.getByLabel("Your reply").fill(replyBody);
    await owner.getByRole("button", { name: "Send reply" }).click();
    await expect(owner.getByText("Reply under moderation")).toBeVisible();

    await staff.reload();
    await decide(staff, "Publish reply");
    await expect(staff.getByText("From “Right of reply open” to “Published”")).toBeVisible();
    await isPublic(true);
    await expect(visitor.getByText(replyBody)).toBeVisible();

    await owner.reload();
    await owner.getByRole("link", { name: "Dispute", exact: true }).click();
    await owner.getByLabel("It is factually wrong").check();
    await owner.getByLabel("Your statement").fill(statement);
    await owner.getByRole("button", { name: "Open dispute" }).click();
    await expect(owner).toHaveURL(/\/app\/cases\//);
    await isPublic(true);

    const [review] = await sql<{ id: string; status: string }[]>`select id, status from agency_reviews where title = ${title}`;
    expect(review?.status).toBe("disputed");
    const [response] = await sql<{ status: string }[]>`select status from review_responses where agency_review_id = ${review!.id}`;
    expect(response?.status).toBe("published");
    const [dispute] = await sql<{ status: string }[]>`select status from review_disputes where agency_review_id = ${review!.id}`;
    expect(dispute?.status).toBe("open");
  } finally {
    await setSetting("visibility.public_agency_reviews", previous ?? "summary");
    await setSetting("reviews.reply_window_days", previousReplyWindow ?? 7);
  }
});
