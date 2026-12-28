import { expect, test, type Page } from "@playwright/test";
import { AGENCY_YES_NO_QUESTIONS, DIMENSIONS_BY_TARGET } from "../../lib/domain/constants";
import { grantStaff, pdf, sampleAgency, setSetting, sql } from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

/** Approval and payment have their own tests, so these members start with both. */
async function makeMember(page: Page, email: string, role: "represented_model" | "mother_agency") {
  await register(page, email, "Synthetic Member");
  await sql`insert into user_roles (user_id, role, granted_by) select id, ${role}, 'browser test' from users where email = ${email}`;
  if (role === "represented_model") await sql`insert into memberships (user_id, product, status) select id, 'represented_model', 'active' from users where email = ${email}`;
}

/** Opens a decision dialog, fills it in and confirms. */
async function decide(page: Page, button: string, fill?: (dialog: ReturnType<Page["getByRole"]>) => Promise<void>) {
  await page.getByRole("button", { name: button, exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await fill?.(dialog);
  await dialog.getByRole("button", { name: button, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test("a review goes from evidence to publication, then through a dispute", async ({ browser }) => {
  test.setTimeout(180_000);
  const agency = await sampleAgency("mother");
  const title = `Review of ${agency.name}`;
  await setSetting("visibility.public_agency_reviews", "full");

  const [model, owner, staff, visitor] = await Promise.all([1, 2, 3, 4].map(async () => (await newVisitor(browser)).newPage())) as [Page, Page, Page, Page];
  await makeMember(model, newEmail("model"), "represented_model");
  const ownerEmail = newEmail("owner");
  await makeMember(owner, ownerEmail, "mother_agency");
  await sql`insert into agency_representatives (agency_id, user_id) select ${agency.id}, id from users where email = ${ownerEmail}`;
  const staffEmail = newEmail("staff");
  await register(staff, staffEmail, "Synthetic Reviewer");
  for (const role of ["verification_reviewer", "content_moderator", "case_reviewer"] as const) await grantStaff(staffEmail, role);
  await turnOnTwoFactor(staff);
  const reviewVisible = async (shown: boolean) => {
    await visitor.goto(`/agencies/${agency.slug}`);
    await expect(visitor.getByRole("heading", { level: 1 })).toContainText(agency.name);
    await expect(visitor.getByText("Full profile for members", { exact: true })).toBeVisible();
    await expect(visitor.getByText(title)).toHaveCount(0);
    await model.goto(`/app/agencies/${agency.slug}`);
    await expect(model.getByRole("heading", { level: 1 })).toContainText(agency.name);
    await expect(model.getByText(title)).toHaveCount(shown ? 1 : 0);
  };

  // The relationship, with evidence.
  await model.goto(`/app/relationships/new?agency=${agency.id}`);
  await model.getByLabel("Kind of work").selectOption("placement");
  await model.getByLabel("Start date").fill("2026-01-10");
  await model.getByLabel("What did you do together?").fill("Synthetic placement used by an automated test.");
  await model.getByLabel("Evidence").setInputFiles(pdf("contract.pdf"));
  await expect(model.getByText("contract.pdf").first()).toBeVisible();
  await model.getByRole("button", { name: "Send for checking" }).click();
  await expect(model).toHaveURL(/\/app\/relationships$/);

  await staff.goto("/admin");
  await expect(staff.getByRole("link", { name: /Relationships.*waiting/ }).first()).toBeVisible();
  await staff.goto("/admin/relationships");
  const panel = staff.locator("section").filter({ hasText: agency.name });
  await expect(panel.getByRole("button", { name: /contract\.pdf/ })).toBeVisible();
  await panel.getByRole("button", { name: "Verify" }).click();
  await expect(panel).toHaveCount(0);

  // The review, and its approval.
  await model.reload();
  await model.getByRole("link", { name: "Write review" }).click();
  await expect(model.getByRole("heading", { name: `Contract with ${agency.name}` })).toBeVisible();
  await model.getByLabel("How much did you earn?").fill("1200");
  await model.getByRole("button", { name: "Continue to rating" }).click();
  const total = DIMENSIONS_BY_TARGET.agency.length + AGENCY_YES_NO_QUESTIONS.length + 1;
  for (let question = 1; question < total; question++) {
    await expect(model.getByText(`Question ${question} of ${total}`)).toBeVisible();
    await expect(model.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
    await model.getByRole("radio", { name: question <= DIMENSIONS_BY_TARGET.agency.length ? "2 out of 5" : "No", exact: true }).click();
    await model.getByRole("button", { name: "Next", exact: true }).click();
  }
  await model.getByLabel("Leave a review").and(model.getByRole("textbox")).fill("Synthetic review text written by an automated test. It describes the work and nothing else.");
  await model.getByLabel(/This is my own professional experience/).check();
  await model.getByRole("button", { name: "Submit for review", exact: true }).click();
  await expect(model.getByText("Review under moderation").first()).toBeVisible();

  await staff.goto("/admin/reviews");
  await staff.getByRole("link", { name: title }).click();
  await expect(staff.getByText("Account younger than 7 days")).toBeVisible();
  await expect(staff.getByRole("button", { name: "Publish now" })).toHaveCount(0);
  await decide(staff, "Approve", (dialog) => dialog.getByLabel("Internal note").fill("Synthetic internal note."));
  await expect(staff.getByText("Right of reply open").first()).toBeVisible();
  await expect(staff.getByText("Synthetic internal note.")).toBeVisible();
  await reviewVisible(false);

  // The reply publishes both together.
  await owner.goto("/app/reviews?view=about");
  await owner.getByRole("button", { name: "Reply", exact: true }).click();
  await owner.getByLabel("Your reply").fill("Synthetic reply from the agency.");
  await owner.getByRole("button", { name: "Send reply" }).click();
  await expect(owner.getByText("Reply under moderation")).toBeVisible();
  await staff.reload();
  await decide(staff, "Publish reply");
  await expect(staff.getByText("From “Right of reply open” to “Published”")).toBeVisible();
  await reviewVisible(true);
  await expect(model.getByText("Synthetic reply from the agency.")).toBeVisible();

  // The dispute does not hide the review. The decision does.
  await owner.reload();
  await owner.getByRole("link", { name: "Dispute", exact: true }).click();
  await owner.getByLabel("It is factually wrong").check();
  await owner.getByLabel("Your statement").fill("Synthetic statement explaining what is wrong.");
  await owner.getByRole("button", { name: "Open dispute" }).click();
  await expect(owner).toHaveURL(/\/app\/cases\//);
  await reviewVisible(true);

  await staff.goto("/admin/cases");
  await staff.getByRole("link", { name: title }).click();
  await expect(staff.getByText("Synthetic statement explaining what is wrong.")).toBeVisible();
  await decide(staff, "Start review");
  await staff.getByLabel(/Review removed/).check();
  await staff.getByLabel("Policy basis").selectOption("accuracy");
  await staff.getByLabel("Rationale").fill("Synthetic rationale for the decision.");
  await staff.getByRole("button", { name: "Decide", exact: true }).click();
  await expect(staff.getByRole("heading", { name: "Decision" })).toBeVisible();
  await reviewVisible(false);

  // The member appeals, and the same reviewer is told why they cannot take it.
  await model.goto(new URL(owner.url()).pathname);
  await expect(model.getByText("Synthetic rationale for the decision.")).toBeVisible();
  await model.getByLabel("Why should the decision change?").fill("Synthetic grounds for the appeal.");
  await model.getByRole("button", { name: "Send appeal" }).click();
  await expect(model.getByText("An appeal is being considered.")).toBeVisible();
  await staff.reload();
  await expect(staff.getByText("Another reviewer has to take this appeal")).toBeVisible();
  await expect(staff.getByRole("button", { name: "Start appeal review" })).toHaveCount(0);
  await setSetting("visibility.public_agency_reviews", "summary");
});
