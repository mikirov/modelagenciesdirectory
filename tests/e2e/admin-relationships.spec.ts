import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { AGENCY_DIMENSIONS } from "../../lib/domain/constants";
import { grantRole, grantStaff, pdf, sampleAgency, sql } from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations.map((item) => [item.id, item.nodes.map((node) => node.target)])).toEqual([]);
const suffix = () => randomUUID().slice(0, 6);
const formFor = (page: Page, button: string) => page.locator("form").filter({ has: page.getByRole("button", { name: button, exact: true }) });

async function staffPage(browser: Parameters<typeof newVisitor>[0], role: Parameters<typeof grantStaff>[1] = "verification_reviewer") {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("relationships-staff");
  await register(page, email, "Synthetic Relationships Reviewer");
  await grantStaff(email, role);
  await turnOnTwoFactor(page);
  return { page, email };
}

async function person(label: string, role?: string) {
  const id = randomUUID();
  const email = newEmail(label);
  await sql`insert into users (id, name, email, email_verified) values (${id}, ${`Synthetic ${label}`}, ${email}, true)`;
  if (role) await sql`insert into user_roles (user_id, role, granted_by) values (${id}, ${role}, 'browser test')`;
  return { id, email };
}

async function seedRelationship(subjectId: string, agencyId: string, options: { status?: string; kind?: string; description?: string; archived?: boolean } = {}) {
  const [row] = await sql<{ id: string }[]>`insert into professional_relationships (user_id, role, target_agency_id, kind, started_on, description, status, archived_at)
    values (${subjectId}, 'represented_model', ${agencyId}, ${options.kind ?? "placement"}, '2026-01-10', ${options.description ?? "Synthetic relationship used by an automated test."}, ${options.status ?? "pending"}, ${options.archived ? new Date() : null}) returning id`;
  return row!.id;
}

test("admin creates, edits, archives and restores a relationship with evidence", async ({ browser }) => {
  test.setTimeout(240_000);
  const { page: admin, email: adminEmail } = await staffPage(browser);
  const member = await (await newVisitor(browser)).newPage();
  const subjectEmail = newEmail("relationship-subject");
  await register(member, subjectEmail, "Synthetic Relationship Subject");
  await grantRole(subjectEmail, "represented_model");
  const [subject] = await sql<{ id: string }[]>`select id from users where email = ${subjectEmail}`;
  const [adminUser] = await sql<{ id: string }[]>`select id from users where email = ${adminEmail}`;
  const agency = await sampleAgency("mother", `Relationship Agency ${suffix()}`);
  const representing = await sampleAgency("mother", `Representing Agency ${suffix()}`);
  const archivedAgencyName = `Archived Target Agency ${suffix()}`;
  await sql`insert into agency_profiles (slug, name, kind, country, city, listed, synthetic, archived_at)
    values (${`archived-${suffix()}`}, ${archivedAgencyName}, 'mother', 'IT', 'Milan', true, true, now())`;

  await admin.goto("/admin/relationships");
  await expect(admin.getByRole("heading", { level: 1, name: "Relationships and campaigns" })).toBeVisible();
  await expect(admin.getByRole("link", { name: "Add a relationship" })).toHaveAttribute("href", "/admin/relationships/new");
  await expect(admin.getByRole("combobox", { name: "Status" })).toBeVisible();
  await expect(admin.getByRole("combobox", { name: "Kind of work" })).toBeVisible();
  await expect(admin.getByRole("combobox", { name: "Archived" })).toBeVisible();
  await expect(admin.getByRole("searchbox", { name: "Search" })).toBeVisible();

  await admin.getByRole("link", { name: "Campaigns", exact: true }).click();
  await expect(admin).toHaveURL(/\/admin\/relationships\?view=campaigns$/);
  await expect(admin.getByRole("link", { name: "Campaigns", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(admin.getByRole("heading", { level: 1, name: "Relationships and campaigns" })).toBeVisible();
  await expect(admin.getByRole("combobox", { name: "Archived" })).toHaveCount(0);
  await expect(admin.getByRole("link", { name: "Add a relationship" })).toHaveCount(0);

  await admin.goto(`/admin/relationships/new?subjectId=${subject!.id}`);
  const createForm = formFor(admin, "Create relationship");
  await expect(createForm.getByLabel("Member account email")).toHaveValue(subjectEmail);
  await expect(createForm.getByLabel("Target type")).toBeVisible();
  await expect(createForm.getByLabel("Target agency").locator("option", { hasText: archivedAgencyName })).toHaveCount(0);
  await expect(createForm.getByLabel("Representing agency").locator("option", { hasText: archivedAgencyName })).toHaveCount(0);

  const initialDescription = `Synthetic admin-created relationship description ${suffix()}`;
  const updatedDescription = `Updated synthetic relationship description ${suffix()}`;
  await createForm.getByLabel("Member account type").selectOption("represented_model");
  await createForm.getByLabel("Representing agency").selectOption(representing.id);
  await createForm.getByLabel("Target type").selectOption("agency");
  await createForm.getByLabel("Target agency").selectOption(agency.id);
  await createForm.getByLabel("Kind of work").selectOption("placement");
  await createForm.getByLabel("Start date").fill("2026-01-10");
  await createForm.getByLabel("End date").fill("2025-12-01");
  await createForm.getByLabel("Description").fill(initialDescription);
  await createForm.getByRole("button", { name: "Create relationship", exact: true }).click();
  await expect(admin.getByRole("alert").filter({ hasText: "Check the highlighted answers." })).toBeVisible();
  await expect(admin.getByText("End date: The end date is before the start date.")).toBeVisible();

  await createForm.getByLabel("End date").fill("2026-02-10");
  await createForm.getByLabel("Evidence").setInputFiles(pdf("admin-contract.pdf"));
  await expect(createForm.getByText("admin-contract.pdf").first()).toBeVisible();
  await createForm.getByRole("button", { name: "Create relationship", exact: true }).click();
  await expect(admin).toHaveURL(/\/admin\/relationships\/[0-9a-f-]{36}$/);
  const relationshipId = new URL(admin.url()).pathname.split("/").pop()!;
  await expect(admin.getByRole("heading", { level: 1, name: `Synthetic Relationship Subject about ${agency.name}` })).toBeVisible();
  await expect(admin.getByText("Verification pending", { exact: true }).first()).toBeVisible();

  const [created] = await sql<{
    user_id: string; role: string; agency_id: string | null; target_agency_id: string | null; kind: string;
    started_on: string; ended_on: string | null; description: string; status: string; reason: string | null; archived_at: Date | null;
  }[]>`select user_id, role, agency_id, target_agency_id, kind, started_on::text as started_on, ended_on::text as ended_on, description, status, reason, archived_at
    from professional_relationships where id = ${relationshipId}`;
  expect(created).toMatchObject({
    user_id: subject!.id, role: "represented_model", agency_id: representing.id, target_agency_id: agency.id, kind: "placement",
    started_on: "2026-01-10", ended_on: "2026-02-10", description: initialDescription, status: "pending", reason: null, archived_at: null,
  });
  expect(await sql`select 1 from review_evidence where relationship_id = ${relationshipId}`).toHaveLength(1);

  await admin.goto(`/admin/relationships?status=pending&kind=placement&q=${encodeURIComponent(subjectEmail)}`);
  const pendingPanel = admin.locator("section").filter({ hasText: agency.name });
  await expect(pendingPanel.getByRole("link", { name: /Edit/ })).toHaveAttribute("href", `/admin/relationships/${relationshipId}`);
  await expect(pendingPanel.getByRole("button", { name: "Verify", exact: true })).toBeVisible();
  await admin.goto(`/admin/relationships?kind=booking&q=${encodeURIComponent(subjectEmail)}`);
  await expect(admin.locator("section").filter({ hasText: agency.name })).toHaveCount(0);

  await admin.goto(`/admin/relationships/${relationshipId}`);
  const editForm = formFor(admin, "Save relationship");
  await expect(editForm.getByLabel("Member account email")).toHaveValue(subjectEmail);
  await expect(editForm.getByLabel("Description")).toHaveValue(initialDescription);
  await expect(admin.getByRole("button", { name: /admin-contract\.pdf/ })).toBeVisible();
  await editForm.getByLabel("Description").fill(updatedDescription);
  await editForm.getByLabel("Status").selectOption("verified");
  await editForm.getByLabel("End date").fill("");
  await editForm.getByLabel("Evidence").setInputFiles(pdf("admin-invoice.pdf"));
  await expect(editForm.getByText("admin-invoice.pdf").first()).toBeVisible();
  const verifyReason = "Verify the relationship and add the invoice for the admin test.";
  await editForm.getByLabel("Reason").fill(verifyReason);
  await editForm.getByRole("button", { name: "Save relationship", exact: true }).click();
  await expect(admin.getByText("Relationship saved", { exact: true })).toBeVisible();
  await expect(admin.getByRole("button", { name: /admin-invoice\.pdf/ })).toBeVisible();

  const [updated] = await sql<{
    status: string; description: string; ended_on: string | null; reason: string | null; decided_by: string | null; decided_at: Date | null;
  }[]>`select status, description, ended_on::text as ended_on, reason, decided_by, decided_at from professional_relationships where id = ${relationshipId}`;
  expect(updated).toMatchObject({
    status: "verified", description: updatedDescription, ended_on: null, reason: null, decided_by: adminUser!.id,
  });
  expect(updated!.decided_at).toBeInstanceOf(Date);
  expect(await sql`select 1 from review_evidence where relationship_id = ${relationshipId}`).toHaveLength(2);
  expect(await sql`select 1 from notifications where user_id = ${subject!.id} and type = 'relationship_verified'`).toHaveLength(1);
  const [updateAudit] = await sql<{ as_staff: boolean; reason: string; details: { changed?: string[] } }[]>`
    select as_staff, reason, details from audit_logs
    where entity_type = 'relationship' and entity_id = ${relationshipId} and action = 'relationship.update'
    order by id desc limit 1`;
  expect(updateAudit).toMatchObject({ as_staff: true, reason: verifyReason });
  expect(updateAudit!.details.changed).toEqual(expect.arrayContaining(["status", "description", "endedOn"]));

  const decisionMessage = `Member-facing decision message ${suffix()}.`;
  await sql`update professional_relationships set reason = ${decisionMessage} where id = ${relationshipId}`;
  const descriptionEdit = `${updatedDescription} revised`;
  const editReason = "Correct the verified relationship description without changing the member message.";
  await admin.reload();
  const secondEditForm = formFor(admin, "Save relationship");
  await secondEditForm.getByLabel("Description").fill(descriptionEdit);
  await secondEditForm.getByLabel("Reason").fill(editReason);
  await secondEditForm.getByRole("button", { name: "Save relationship", exact: true }).click();
  await expect(admin.getByText("Relationship saved", { exact: true })).toBeVisible();
  const [preserved] = await sql<{ description: string; reason: string | null; status: string }[]>`
    select description, reason, status from professional_relationships where id = ${relationshipId}`;
  expect(preserved).toEqual({ description: descriptionEdit, reason: decisionMessage, status: "verified" });
  const [secondEditAudit] = await sql<{ reason: string }[]>`
    select reason from audit_logs
    where entity_type = 'relationship' and entity_id = ${relationshipId} and action = 'relationship.update'
    order by id desc limit 1`;
  expect(secondEditAudit?.reason).toBe(editReason);

  const reviewTitle = `Archived relationship review ${suffix()}`;
  const [review] = await sql<{ id: string }[]>`insert into agency_reviews (reviewer_id, reviewer_role, agency_id, relationship_id, title, body, status, published_at)
    values (${subject!.id}, 'represented_model', ${agency.id}, ${relationshipId}, ${reviewTitle}, 'Synthetic review body written by an automated test.', 'published', now()) returning id`;
  for (const dimension of AGENCY_DIMENSIONS) {
    await sql`insert into review_scores (agency_review_id, dimension, score) values (${review!.id}, ${dimension}, 5)`;
  }

  await member.goto(`/app/agencies/${agency.slug}`);
  await expect(member.getByText(reviewTitle, { exact: true })).toBeVisible();
  await member.goto("/app/relationships");
  await expect(member.locator("section").filter({ hasText: agency.name })).toBeVisible();
  await expect(member.getByText(decisionMessage, { exact: true })).toBeVisible();
  await expect(member.getByText(verifyReason)).toHaveCount(0);
  await expect(member.getByText(editReason)).toHaveCount(0);

  await admin.goto(`/admin/relationships/${relationshipId}`);
  await admin.getByRole("button", { name: "Archive", exact: true }).click();
  const archiveDialog = admin.getByRole("dialog");
  await expect(archiveDialog.getByRole("heading", { name: "Archive this relationship?" })).toBeVisible();
  await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(archiveDialog.getByText("Enter an answer.")).toBeVisible();
  const archiveReason = "Archive the relationship for the admin test.";
  await archiveDialog.getByLabel("Reason").fill(archiveReason);
  await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(archiveDialog).toHaveCount(0);
  await expect(admin.getByText("Archived relationship", { exact: true })).toBeVisible();
  await expect(admin.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
  await expect(admin.getByLabel("Description")).toHaveCount(0);
  const [archiveAudit] = await sql<{ as_staff: boolean; reason: string }[]>`
    select as_staff, reason from audit_logs
    where entity_type = 'relationship' and entity_id = ${relationshipId} and action = 'relationship.archive'
    order by id desc limit 1`;
  expect(archiveAudit).toEqual({ as_staff: true, reason: archiveReason });

  await admin.reload();
  await expect(admin.getByText("Archived relationship", { exact: true })).toBeVisible();
  await expect(admin.getByText("Archived", { exact: true }).first()).toBeVisible();
  await expect(admin.getByText("Verified", { exact: true }).first()).toBeVisible();

  await admin.goto(`/admin/relationships?archived=archived&q=${encodeURIComponent(subjectEmail)}`);
  const archivedPanel = admin.locator("section").filter({ hasText: agency.name });
  await expect(archivedPanel).toBeVisible();
  await expect(archivedPanel.getByText("Archived", { exact: true })).toBeVisible();
  await expect(archivedPanel.getByText("Verified", { exact: true })).toBeVisible();
  await expect(archivedPanel.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
  await expect(archivedPanel.getByRole("button", { name: "Verify", exact: true })).toHaveCount(0);
  await admin.goto(`/admin/relationships?status=all&q=${encodeURIComponent(subjectEmail)}`);
  await expect(admin.locator("section").filter({ hasText: agency.name })).toHaveCount(0);
  await admin.goto(`/admin/relationships?status=verified&archived=active&q=${encodeURIComponent(subjectEmail)}`);
  await expect(admin.locator("section").filter({ hasText: agency.name })).toHaveCount(0);

  await member.goto("/app/relationships");
  await expect(member.locator("section").filter({ hasText: agency.name })).toHaveCount(0);
  await member.goto(`/app/agencies/${agency.slug}`);
  await expect(member.getByText(reviewTitle, { exact: true })).toBeVisible();

  await admin.goto(`/admin/relationships/${relationshipId}`);
  await admin.getByRole("button", { name: "Restore", exact: true }).click();
  const restoreDialog = admin.getByRole("dialog");
  await restoreDialog.getByLabel("Reason").fill("Restore the relationship for the admin test.");
  await restoreDialog.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(restoreDialog).toHaveCount(0);
  await expect(admin.getByText("Archived relationship", { exact: true })).toHaveCount(0);
  await expect(admin.getByLabel("Description")).toHaveValue(descriptionEdit);
  await expect(admin.getByRole("button", { name: "Archive", exact: true })).toBeVisible();

  await member.goto("/app/relationships");
  await expect(member.locator("section").filter({ hasText: agency.name })).toBeVisible();
  await admin.goto(`/admin/relationships?status=verified&q=${encodeURIComponent(subjectEmail)}`);
  await expect(admin.locator("section").filter({ hasText: agency.name })).toBeVisible();
});

test("existing relationship queue decisions verify, ask and reject while guardian requests stay hidden", async ({ browser }) => {
  test.setTimeout(180_000);
  const { page: admin } = await staffPage(browser);
  const subject = await person("queue-subject", "represented_model");
  const askAgency = await sampleAgency("mother", `Ask Evidence Agency ${suffix()}`);
  const rejectAgency = await sampleAgency("mother", `Reject Agency ${suffix()}`);
  const verifyAgency = await sampleAgency("mother", `Verify Agency ${suffix()}`);
  const guardianAgency = await sampleAgency("mother", `Guardian Agency ${suffix()}`);
  const askId = await seedRelationship(subject.id, askAgency.id);
  const rejectId = await seedRelationship(subject.id, rejectAgency.id);
  const verifyId = await seedRelationship(subject.id, verifyAgency.id);
  const guardianId = await seedRelationship(subject.id, guardianAgency.id, { status: "awaiting_guardian" });

  await admin.goto(`/admin/relationships?q=${encodeURIComponent(askAgency.name)}`);
  const askPanel = admin.locator("section").filter({ hasText: askAgency.name });
  await askPanel.getByRole("button", { name: "Ask for evidence", exact: true }).click();
  const askDialog = admin.getByRole("dialog");
  await askDialog.getByRole("button", { name: "Ask for evidence", exact: true }).click();
  await expect(askDialog.getByText("Enter an answer.")).toBeVisible();
  await askDialog.getByLabel("Message to the member").fill("Send the signed contract for this relationship.");
  await askDialog.getByRole("button", { name: "Ask for evidence", exact: true }).click();
  await expect(askDialog).toHaveCount(0);
  await expect(admin.locator("section").filter({ hasText: askAgency.name })).toHaveCount(0);
  expect((await sql<{ status: string; reason: string }[]>`select status, reason from professional_relationships where id = ${askId}`)[0]).toEqual({
    status: "info_requested", reason: "Send the signed contract for this relationship.",
  });

  await admin.goto(`/admin/relationships?q=${encodeURIComponent(rejectAgency.name)}`);
  const rejectPanel = admin.locator("section").filter({ hasText: rejectAgency.name });
  await rejectPanel.getByRole("button", { name: "Reject", exact: true }).click();
  const rejectDialog = admin.getByRole("dialog");
  await rejectDialog.getByLabel("Message to the member").fill("The evidence does not support this relationship.");
  await rejectDialog.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(rejectDialog).toHaveCount(0);
  expect((await sql<{ status: string }[]>`select status from professional_relationships where id = ${rejectId}`)[0]?.status).toBe("rejected");
  expect(await sql`select 1 from notifications where user_id = ${subject.id} and type = 'relationship_rejected'`).toHaveLength(1);

  await admin.goto(`/admin/relationships?q=${encodeURIComponent(verifyAgency.name)}`);
  const verifyPanel = admin.locator("section").filter({ hasText: verifyAgency.name });
  await verifyPanel.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(verifyPanel).toHaveCount(0);
  expect((await sql<{ status: string }[]>`select status from professional_relationships where id = ${verifyId}`)[0]?.status).toBe("verified");
  expect(await sql`select 1 from notifications where user_id = ${subject.id} and type = 'relationship_verified'`).toHaveLength(1);

  await admin.goto(`/admin/relationships?status=all&archived=all&q=${encodeURIComponent(guardianAgency.name)}`);
  await expect(admin.locator("section").filter({ hasText: guardianAgency.name })).toHaveCount(0);
  await admin.goto(`/admin/relationships/${guardianId}`);
  await expect(admin.getByRole("heading", { level: 1, name: "This page is not here" })).toBeVisible();
  await expect(admin.getByText(guardianAgency.name)).toHaveCount(0);

  const [askAudit] = await sql<{ as_staff: boolean; reason: string }[]>`
    select as_staff, reason from audit_logs
    where entity_type = 'relationship' and entity_id = ${askId} and action = 'relationship.info_requested'
    order by id desc limit 1`;
  expect(askAudit).toEqual({ as_staff: true, reason: "Send the signed contract for this relationship." });
});

test("relationships staff cannot manage a relationship they are part of", async ({ browser }) => {
  test.setTimeout(120_000);
  const { page: admin, email: adminEmail } = await staffPage(browser);
  await grantRole(adminEmail, "represented_model");
  const agency = await sampleAgency("mother", `Conflict Agency ${suffix()}`);
  const [adminUser] = await sql<{ id: string }[]>`select id from users where email = ${adminEmail}`;

  await admin.goto(`/admin/relationships/new?subjectId=${adminUser!.id}`);
  const form = formFor(admin, "Create relationship");
  await form.getByLabel("Member account type").selectOption("represented_model");
  await form.getByLabel("Target type").selectOption("agency");
  await form.getByLabel("Target agency").selectOption(agency.id);
  await form.getByLabel("Kind of work").selectOption("placement");
  await form.getByLabel("Start date").fill("2026-01-10");
  await form.getByLabel("Description").fill("Synthetic relationship involving the reviewing staff member.");
  await form.getByRole("button", { name: "Create relationship", exact: true }).click();
  await expect(admin.getByRole("alert").filter({ hasText: "You are connected to this case, so another reviewer has to handle it." })).toBeVisible();
  expect(await sql`select 1 from professional_relationships where user_id = ${adminUser!.id} and target_agency_id = ${agency.id}`).toHaveLength(0);

  const relationshipId = await seedRelationship(adminUser!.id, agency.id);
  await admin.goto(`/admin/relationships/${relationshipId}`);
  await expect(admin.getByRole("heading", { level: 1, name: `About ${agency.name}`, exact: true })).toBeVisible();
  await expect(admin.getByRole("heading", { level: 1 })).not.toContainText("Synthetic Relationships Reviewer");
  await expect(admin.getByText("Synthetic Relationships Reviewer")).toHaveCount(0);
  await expect(admin.getByText("Someone else has to handle this", { exact: true })).toBeVisible();
  await expect(admin.getByRole("button", { name: "Archive", exact: true })).toHaveCount(0);
  await expect(admin.getByRole("button", { name: "Save relationship", exact: true })).toHaveCount(0);

  await admin.goto(`/admin/relationships?q=${encodeURIComponent(agency.name)}`);
  const panel = admin.locator("section").filter({ hasText: agency.name });
  await expect(panel.getByText("Someone else has to handle this", { exact: true })).toBeVisible();
  await expect(panel.getByText("Synthetic Relationships Reviewer")).toHaveCount(0);
  await expect(panel.getByRole("link", { name: /Edit/ })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Verify", exact: true })).toHaveCount(0);
});

test("admin relationship pages are accessible and fit a phone", async ({ browser }) => {
  test.setTimeout(180_000);
  const { page: staff } = await staffPage(browser);
  const subject = await person("phone-relationship-subject", "represented_model");
  const agency = await sampleAgency("mother", `Phone Relationship Agency ${suffix()}`);
  const activeId = await seedRelationship(subject.id, agency.id, { status: "verified" });
  const archivedId = await seedRelationship(subject.id, agency.id, { status: "pending", archived: true });

  await staff.setViewportSize(phone.viewport);
  const paths = [
    "/admin/relationships",
    "/admin/relationships?archived=all&status=all",
    "/admin/relationships/new",
    `/admin/relationships/new?subjectId=${subject.id}`,
    `/admin/relationships/${activeId}`,
    `/admin/relationships/${archivedId}`,
  ];
  for (const path of paths) {
    const response = await staff.goto(path);
    expect(response?.status(), path).toBe(200);
    const wide = await staff.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide, path).toBeLessThanOrEqual(0);
    await accessible(staff);
  }
});
