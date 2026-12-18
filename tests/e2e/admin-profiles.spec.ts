import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { MODEL_DIMENSIONS } from "../../lib/domain/constants";
import { grantRole, grantStaff, sampleAgency, sql } from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations.map((item) => [item.id, item.nodes.map((node) => node.target)])).toEqual([]);

async function staffPage(browser: Parameters<typeof newVisitor>[0], role: Parameters<typeof grantStaff>[1] = "super_admin"): Promise<Page> {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("profiles-staff");
  await register(page, email, "Synthetic Records Administrator");
  await grantStaff(email, role);
  await turnOnTwoFactor(page);
  return page;
}

async function person(label: string, role?: string) {
  const id = randomUUID();
  const email = newEmail(label);
  await sql`insert into users (id, name, email, email_verified) values (${id}, ${`Synthetic ${label}`}, ${email}, true)`;
  if (role) await sql`insert into user_roles (user_id, role, granted_by) values (${id}, ${role}, 'browser test')`;
  return { id, email };
}

async function publishedModelReviews(modelId: string, titles: string[]) {
  for (const [index, title] of titles.entries()) {
    const reviewer = await person(`model-reviewer-${index}`, "photographer");
    const [relationship] = await sql<{ id: string }[]>`insert into professional_relationships (user_id, role, target_model_id, kind, started_on, description, status)
      values (${reviewer.id}, 'photographer', ${modelId}, 'photoshoot', '2026-01-01', 'Synthetic relationship for an automated test.', 'verified') returning id`;
    const [review] = await sql<{ id: string }[]>`insert into model_reviews (reviewer_id, reviewer_role, model_id, relationship_id, title, body, status, published_at)
      values (${reviewer.id}, 'photographer', ${modelId}, ${relationship!.id}, ${title}, 'Synthetic review body written by an automated test.', 'published', now()) returning id`;
    for (const dimension of MODEL_DIMENSIONS) {
      await sql`insert into review_scores (model_review_id, dimension, score) values (${review!.id}, ${dimension}, 4)`;
    }
  }
}

const suffix = () => randomUUID().slice(0, 6);
const dateOfBirth = (yearsAgo: number) => `${new Date().getUTCFullYear() - yearsAgo}-01-15`;
const formFor = (page: Page, button: string) => page.locator("form").filter({ has: page.getByRole("button", { name: button, exact: true }) });

test("brand records: nav, existing and placeholder creation, edit, archive and restore", async ({ browser }) => {
  test.setTimeout(180_000);
  const admin = await staffPage(browser);
  await admin.goto("/admin");
  const nav = admin.getByRole("navigation", { name: "Administration" });
  await expect(nav.getByRole("link", { name: "Brands", exact: true })).toHaveAttribute("href", "/admin/brands");

  const owner = await (await newVisitor(browser)).newPage();
  const ownerEmail = newEmail("brand-owner");
  await register(owner, ownerEmail, "Synthetic Brand Owner");
  await grantRole(ownerEmail, "brand_client");

  const existingName = `Synthetic Brand Existing ${suffix()}`;
  await admin.goto("/admin/brands");
  await expect(admin.getByRole("heading", { level: 1, name: "Brands" })).toBeVisible();
  await admin.getByRole("link", { name: "Add a brand" }).click();
  await expect(admin).toHaveURL(/\/admin\/brands\/new$/);
  await admin.getByLabel("Owner account email").fill(ownerEmail);
  await admin.getByLabel("Company name").fill(existingName);
  await admin.getByLabel("Country").selectOption("FR");
  await admin.getByLabel("Website").fill("https://existing.example.test");
  await admin.getByLabel("Representative").fill("Synthetic Representative");
  await admin.getByLabel("Position").fill("Director");
  await admin.getByLabel("Visibility").selectOption("members");
  await admin.getByLabel("Reason").fill("Create an existing-account brand for the admin test.");
  await admin.getByRole("button", { name: "Create brand" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: existingName })).toBeVisible();
  const existingUserId = new URL(admin.url()).pathname.split("/").pop()!;
  await expect(admin.getByRole("link", { name: /Open account/ })).toHaveAttribute("href", `/admin/users/${existingUserId}`);
  await admin.goto(`/admin/brands?q=${encodeURIComponent(existingName)}`);
  await expect(admin.getByRole("link", { name: existingName })).toHaveAttribute("href", `/admin/brands/${existingUserId}`);

  const visitor = await (await newVisitor(browser)).newPage();
  expect((await visitor.goto(`/brands/${existingUserId}`))!.status()).toBe(200);
  await expect(visitor.getByRole("heading", { level: 1, name: existingName })).toBeVisible();

  const placeholderName = `Synthetic Brand Placeholder ${suffix()}`;
  await admin.goto("/admin/brands/new");
  await admin.getByLabel("Claimable profile").check();
  await admin.getByLabel("Company name").fill(placeholderName);
  await admin.getByLabel("Country").selectOption("DE");
  await admin.getByLabel("Website").fill("https://placeholder.example.test");
  await admin.getByLabel("Representative").fill("Synthetic Placeholder Representative");
  await admin.getByLabel("Position").fill("Manager");
  await admin.getByLabel("Visibility").selectOption("members");
  await admin.getByRole("button", { name: "Create brand" }).click();
  await expect(admin.getByRole("alert").filter({ hasText: "Check the highlighted answers" })).toBeVisible();
  await expect(admin.getByText("Reason: Enter an answer.")).toBeVisible();
  await admin.getByLabel("Reason").fill("Create a claimable placeholder brand for the admin test.");
  await admin.getByRole("button", { name: "Create brand" }).click();
  await expect(admin).toHaveURL(/\/admin\/brands\/unclaimed-[0-9a-f-]+$/);
  const placeholderId = new URL(admin.url()).pathname.split("/").pop()!;
  await expect(admin.getByText("Placeholder account", { exact: true })).toBeVisible();

  const [placeholderUser] = await sql<{ email: string; email_verified: boolean }[]>`select email, email_verified from users where id = ${placeholderId}`;
  expect(placeholderUser?.email).toMatch(/@unclaimed\.invalid$/);
  expect(placeholderUser?.email_verified).toBe(false);
  expect(await sql`select 1 from accounts where user_id = ${placeholderId}`).toHaveLength(0);

  const editedName = `${placeholderName} Edited`;
  const brandForm = formFor(admin, "Save brand");
  await brandForm.getByLabel("Company name").fill(editedName);
  await brandForm.getByLabel("Website").fill("");
  await brandForm.getByLabel("Visibility").selectOption("private");
  await brandForm.getByLabel("Claimable profile").uncheck();
  await brandForm.getByLabel("Reason").fill("Hide and rename the placeholder brand for the admin test.");
  await admin.getByRole("button", { name: "Save brand" }).click();
  await expect(admin.getByText("Brand saved", { exact: true })).toBeVisible();

  const [edited] = await sql<{ company_name: string; visibility: string; claimable: boolean; website: string | null }[]>`select company_name, visibility, claimable, website from brand_client_profiles where user_id = ${placeholderId}`;
  expect(edited).toEqual({ company_name: editedName, visibility: "private", claimable: false, website: null });
  expect((await visitor.goto(`/brands/${placeholderId}`))!.status()).toBe(404);

  await brandForm.getByLabel("Visibility").selectOption("members");
  await brandForm.getByLabel("Claimable profile").check();
  await brandForm.getByLabel("Reason").fill("Show the claimable placeholder brand again.");
  await admin.getByRole("button", { name: "Save brand" }).click();
  await expect(admin.getByText("Brand saved", { exact: true })).toBeVisible();

  await visitor.goto(`/brands/${placeholderId}`);
  await expect(visitor.getByRole("heading", { level: 1, name: editedName })).toBeVisible();
  await visitor.goto(`/brands?q=${encodeURIComponent(editedName)}`);
  await expect(visitor.locator(`a[href="/brands/${placeholderId}"]`)).toBeVisible();

  await admin.getByRole("button", { name: "Archive", exact: true }).click();
  const archiveDialog = admin.getByRole("dialog");
  await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(archiveDialog.getByText("Enter an answer.")).toBeVisible();
  await archiveDialog.getByLabel("Reason").fill("Archive the placeholder brand for the admin test.");
  await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(archiveDialog).toHaveCount(0);
  await expect(admin.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(admin.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
  await expect(admin.getByLabel("Company name")).toHaveCount(0);

  await admin.goto(`/admin/brands?archived=archived&q=${encodeURIComponent(editedName)}`);
  await expect(admin.getByRole("link", { name: editedName })).toBeVisible();
  await admin.goto(`/admin/brands?archived=active&q=${encodeURIComponent(editedName)}`);
  await expect(admin.getByRole("link", { name: editedName })).toHaveCount(0);

  await visitor.goto(`/brands/${placeholderId}`);
  await expect(visitor.getByRole("heading", { level: 1, name: editedName })).toBeVisible();
  await expect(visitor.getByText("Archived profile", { exact: true })).toBeVisible();
  await visitor.goto(`/brands?q=${encodeURIComponent(editedName)}`);
  await expect(visitor.locator(`a[href="/brands/${placeholderId}"]`)).toHaveCount(0);

  await owner.goto(`/app/brands?q=${encodeURIComponent(editedName)}`);
  await expect(owner.locator(`a[href="/app/brands/${placeholderId}"]`)).toHaveCount(0);
  expect((await owner.goto(`/app/brands/${placeholderId}`))!.status()).toBe(200);
  await expect(owner.getByText("Archived profile", { exact: true })).toBeVisible();

  await admin.goto(`/admin/brands/${placeholderId}`);
  await admin.getByRole("button", { name: "Restore", exact: true }).click();
  const restoreDialog = admin.getByRole("dialog");
  await restoreDialog.getByLabel("Reason").fill("Restore the placeholder brand for the admin test.");
  await restoreDialog.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(restoreDialog).toHaveCount(0);
  await expect(admin.getByText("Archived profile", { exact: true })).toHaveCount(0);
  await expect(admin.getByLabel("Company name")).toHaveValue(editedName);

  await owner.goto(`/app/brands?q=${encodeURIComponent(editedName)}`);
  await expect(owner.locator(`a[href="/app/brands/${placeholderId}"]`)).toBeVisible();
});

test("model records: private date of birth, visibility changes, archive with reviews kept, and minor read-only visibility", async ({ browser }) => {
  test.setTimeout(180_000);
  const admin = await staffPage(browser);
  const owner = await (await newVisitor(browser)).newPage();
  const ownerEmail = newEmail("model-owner");
  await register(owner, ownerEmail, "Synthetic Model Owner");
  await grantRole(ownerEmail, "represented_model");

  const name = `Synthetic Admin Model ${suffix()}`;
  await admin.goto("/admin/models");
  await expect(admin.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
  await admin.getByRole("link", { name: "Add a model" }).click();
  await expect(admin).toHaveURL(/\/admin\/models\/new$/);
  await expect(admin.getByText("Create a model profile for an existing account or a claimable placeholder. The date of birth stays private.")).toBeVisible();
  await admin.getByLabel("Owner account email").fill(ownerEmail);
  await admin.getByLabel("Professional name").fill(name);
  await admin.getByLabel("Date of birth").fill(dateOfBirth(30));
  await admin.getByLabel("Country").selectOption("FR");
  await admin.getByRole("textbox", { name: "City" }).fill("Paris");
  await admin.getByLabel("Show city on the profile").check();
  await admin.getByLabel("Visibility").selectOption("members");
  await admin.getByLabel("About").fill("Synthetic admin-created model biography.");
  await admin.getByLabel("Experience").fill("Synthetic admin-created model experience.");
  await admin.getByLabel("Portfolio website").fill("https://model.example.test");
  await admin.getByLabel("Instagram or other professional profile").fill("https://instagram.example.test/model");
  await admin.getByLabel("Reason").fill("Create a model profile for the admin test.");
  await admin.getByRole("button", { name: "Create model" }).click();
  await expect(admin).toHaveURL(/\/admin\/models\/[0-9a-f-]{36}$/);
  const modelId = new URL(admin.url()).pathname.split("/").pop()!;
  await expect(admin.getByRole("heading", { level: 1, name })).toBeVisible();
  const [modelRow] = await sql<{ slug: string }[]>`select slug from model_profiles where id = ${modelId}`;
  const slug = modelRow!.slug;
  const [privateRow] = await sql<{ date_of_birth: string }[]>`select to_char(date_of_birth, 'YYYY-MM-DD') as date_of_birth from model_private where model_profile_id = ${modelId}`;
  expect(privateRow?.date_of_birth).toBe(dateOfBirth(30));
  const reviewTitles = [`Archived model review one ${suffix()}`, `Archived model review two ${suffix()}`, `Archived model review three ${suffix()}`];
  await publishedModelReviews(modelId, reviewTitles);

  const visitor = await (await newVisitor(browser)).newPage();
  expect((await visitor.goto(`/models/${slug}`))!.status()).toBe(200);

  const modelForm = formFor(admin, "Save model");
  await modelForm.getByRole("textbox", { name: "City" }).fill("");
  await modelForm.getByLabel("About").fill("");
  await modelForm.getByLabel("Experience").fill("");
  await modelForm.getByLabel("Portfolio website").fill("");
  await modelForm.getByLabel("Instagram or other professional profile").fill("");
  await modelForm.getByLabel("Visibility").selectOption("private");
  await modelForm.getByLabel("Reason").fill("Hide the model profile for the admin test.");
  await admin.getByRole("button", { name: "Save model" }).click();
  await expect(admin.getByText("Model saved", { exact: true })).toBeVisible();
  const [cleared] = await sql<{ city: string | null; bio: string; experience: string; portfolio_url: string | null; instagram_url: string | null; visibility: string }[]>`
    select city, bio, experience, portfolio_url, instagram_url, visibility from model_profiles where id = ${modelId}`;
  expect(cleared).toEqual({ city: null, bio: "", experience: "", portfolio_url: null, instagram_url: null, visibility: "private" });
  expect((await visitor.goto(`/models/${slug}`))!.status()).toBe(404);

  await modelForm.getByLabel("Visibility").selectOption("members");
  await modelForm.getByLabel("Reason").fill("Show the model profile again for the admin test.");
  await admin.getByRole("button", { name: "Save model" }).click();
  await expect(admin.getByText("Model saved", { exact: true })).toBeVisible();
  await visitor.goto(`/models/${slug}`);
  await expect(visitor.getByRole("heading", { level: 1, name })).toBeVisible();

  await admin.getByRole("button", { name: "Archive", exact: true }).click();
  const archiveDialog = admin.getByRole("dialog");
  await archiveDialog.getByLabel("Reason").fill("Archive the model profile for the admin test.");
  await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(archiveDialog).toHaveCount(0);
  await expect(admin.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(admin.getByRole("button", { name: "Restore", exact: true })).toBeVisible();

  await visitor.goto(`/models?q=${encodeURIComponent(name)}`);
  await expect(visitor.locator(`a[href="/models/${slug}"]`)).toHaveCount(0);
  await visitor.goto(`/models/${slug}`);
  await expect(visitor.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(visitor.getByText("Archived profile", { exact: true })).toBeVisible();

  await owner.goto(`/app/models/${slug}`);
  await expect(owner.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(owner.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(owner.getByText(reviewTitles[0]!, { exact: true })).toBeVisible();
  await expect(owner.getByText("3 published reviews", { exact: true }).first()).toBeVisible();

  await admin.getByRole("button", { name: "Restore", exact: true }).click();
  const restoreDialog = admin.getByRole("dialog");
  await restoreDialog.getByLabel("Reason").fill("Restore the model profile for the admin test.");
  await restoreDialog.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(restoreDialog).toHaveCount(0);
  await visitor.goto(`/models?q=${encodeURIComponent(name)}`);
  await expect(visitor.locator(`a[href="/models/${slug}"]`)).toBeVisible();

  const minorName = `Synthetic Minor Model ${suffix()}`;
  await admin.goto("/admin/models/new");
  await admin.getByLabel("Claimable profile").check();
  await admin.getByLabel("Professional name").fill(minorName);
  await admin.getByLabel("Date of birth").fill(dateOfBirth(16));
  await admin.getByLabel("Country").selectOption("FR");
  await admin.getByLabel("Visibility").selectOption("members");
  await admin.getByLabel("Reason").fill("Create a minor model profile for the admin test.");
  await admin.getByRole("button", { name: "Create model" }).click();
  await expect(admin.getByRole("alert").filter({ hasText: "Only the parent or legal guardian can do this." })).toBeVisible();
  await admin.getByLabel("Visibility").selectOption("private");
  await admin.getByRole("button", { name: "Create model" }).click();
  await expect(admin).toHaveURL(/\/admin\/models\/[0-9a-f-]{36}$/);
  await expect(admin.getByRole("heading", { level: 1, name: minorName })).toBeVisible();
  await expect(admin.getByText("Visibility is controlled by the guardian for a profile under 18. It cannot be changed here.")).toBeVisible();
  await expect(admin.getByRole("combobox", { name: "Visibility" })).toHaveCount(0);
  await expect(admin.getByText("Placeholder account", { exact: true })).toBeVisible();
  await expect(admin.getByRole("button", { name: "Archive", exact: true })).toBeVisible();
});

test("photographer records: create, edit, visibility, archive and restore", async ({ browser }) => {
  test.setTimeout(180_000);
  const admin = await staffPage(browser);
  const owner = await person("photographer-owner", "photographer");
  const name = `Synthetic Admin Photographer ${suffix()}`;
  await admin.goto("/admin/photographers");
  await expect(admin.getByRole("heading", { level: 1, name: "Photographers" })).toBeVisible();
  await admin.getByRole("link", { name: "Add a photographer" }).click();
  await expect(admin).toHaveURL(/\/admin\/photographers\/new$/);
  await expect(admin.getByText("Create a photographer profile for an existing account or a claimable placeholder.")).toBeVisible();
  await admin.getByLabel("Owner account email").fill(owner.email);
  await admin.getByLabel("Professional name").fill(name);
  await admin.getByLabel("Country").selectOption("FR");
  await admin.getByRole("textbox", { name: "City" }).fill("Lyon");
  await admin.getByLabel("Portfolio website").fill("https://portfolio.example.test");
  await admin.getByLabel("Visibility").selectOption("members");
  await admin.getByLabel("Reason").fill("Create a photographer profile for the admin test.");
  await admin.getByRole("button", { name: "Create photographer" }).click();
  await expect(admin).toHaveURL(new RegExp(`/admin/photographers/${owner.id}$`));
  await expect(admin.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(admin.getByRole("link", { name: /Open account/ })).toHaveAttribute("href", `/admin/users/${owner.id}`);

  const updatedName = `${name} Updated`;
  const photographerForm = formFor(admin, "Save photographer");
  await photographerForm.getByLabel("Professional name").fill(updatedName);
  await photographerForm.getByRole("textbox", { name: "City" }).fill("");
  await photographerForm.getByLabel("Visibility").selectOption("private");
  await photographerForm.getByLabel("Reason").fill("Update the photographer profile for the admin test.");
  await admin.getByRole("button", { name: "Save photographer" }).click();
  await expect(admin.getByText("Photographer saved", { exact: true })).toBeVisible();
  const [cleared] = await sql<{ city: string | null; visibility: string; professional_name: string }[]>`
    select city, visibility, professional_name from photographer_profiles where user_id = ${owner.id}`;
  expect(cleared).toEqual({ city: null, visibility: "private", professional_name: updatedName });

  const visitor = await (await newVisitor(browser)).newPage();
  expect((await visitor.goto(`/photographers/${owner.id}`))!.status()).toBe(404);

  await photographerForm.getByLabel("Visibility").selectOption("members");
  await photographerForm.getByLabel("Reason").fill("Show the photographer profile again for the admin test.");
  await admin.getByRole("button", { name: "Save photographer" }).click();
  await expect(admin.getByText("Photographer saved", { exact: true })).toBeVisible();
  expect((await visitor.goto(`/photographers/${owner.id}`))!.status()).toBe(200);
  await expect(visitor.getByRole("heading", { level: 1, name: updatedName })).toBeVisible();

  await admin.getByRole("button", { name: "Archive", exact: true }).click();
  const archiveDialog = admin.getByRole("dialog");
  await archiveDialog.getByLabel("Reason").fill("Archive the photographer profile for the admin test.");
  await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(archiveDialog).toHaveCount(0);
  await expect(admin.getByText("Archived profile", { exact: true })).toBeVisible();

  await visitor.goto(`/photographers?q=${encodeURIComponent(updatedName)}`);
  await expect(visitor.locator(`a[href="/photographers/${owner.id}"]`)).toHaveCount(0);
  await visitor.goto(`/photographers/${owner.id}`);
  await expect(visitor.getByRole("heading", { level: 1, name: updatedName })).toBeVisible();
  await expect(visitor.getByText("Archived profile", { exact: true })).toBeVisible();

  await admin.getByRole("button", { name: "Restore", exact: true }).click();
  const restoreDialog = admin.getByRole("dialog");
  await restoreDialog.getByLabel("Reason").fill("Restore the photographer profile for the admin test.");
  await restoreDialog.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(restoreDialog).toHaveCount(0);
  await visitor.goto(`/photographers?q=${encodeURIComponent(updatedName)}`);
  await expect(visitor.locator(`a[href="/photographers/${owner.id}"]`)).toBeVisible();
});

test("agency records: verified business toggle updates the badge and audit, archive and restore", async ({ browser }) => {
  test.setTimeout(180_000);
  const admin = await staffPage(browser);
  const viewer = await (await newVisitor(browser)).newPage();
  const viewerEmail = newEmail("agency-viewer");
  await register(viewer, viewerEmail, "Synthetic Agency Viewer");
  await grantRole(viewerEmail, "mother_agency");

  const name = `Synthetic Records Agency ${suffix()}`;
  await admin.goto("/admin/agencies");
  await expect(admin.getByRole("heading", { level: 1, name: "Agencies" })).toBeVisible();
  await expect(admin.getByText("Every agency listing, including hidden, archived and unclaimed records.")).toBeVisible();
  await expect(admin.getByText("Corrections are recorded in the audit log with your reason.")).toHaveCount(0);
  await admin.getByRole("link", { name: "Add a listing" }).click();
  await expect(admin).toHaveURL(/\/admin\/agencies\/new$/);
  await expect(admin.getByText("Add a listing with its public, status and private details.")).toBeVisible();
  await admin.getByLabel("Name", { exact: true }).fill(name);
  await admin.getByLabel("Type").selectOption("mother");
  await admin.getByLabel("Country").selectOption("IT");
  await admin.getByRole("textbox", { name: "City" }).fill("Milan");
  await admin.getByLabel("Website").fill("https://agency.example.test");
  await admin.getByLabel("Instagram").fill("https://instagram.example.test/agency");
  await admin.getByLabel("Description").fill("Synthetic agency description used by an automated test.");
  await admin.getByLabel("Show in the public directory").check();
  await admin.getByLabel("Offers on-stay placements").check();
  await admin.getByLabel("Offers direct bookings").check();
  await admin.getByLabel("Booking arrangements have been checked").check();
  await admin.getByLabel("Claimed by the agency").check();
  await admin.getByLabel("Claimable profile").check();
  await admin.getByLabel("Registered name").fill("Synthetic Legal Name SRL");
  await admin.getByLabel("Registration number").fill("REG-123456");
  await admin.getByLabel("Business email").fill("legal@example.test");
  await admin.getByLabel("Business phone").fill("+39 123 456");
  await admin.getByLabel("Reason").fill("Create an agency listing for the admin test.");
  await admin.getByRole("button", { name: "Save listing" }).click();
  await expect(admin).toHaveURL(/\/admin\/agencies\/[0-9a-f-]{36}$/);
  const agencyId = new URL(admin.url()).pathname.split("/").pop()!;
  await expect(admin.getByRole("heading", { level: 1, name })).toBeVisible();
  const [agencyRow] = await sql<{ slug: string; offers_on_stay: boolean; offers_direct_booking: boolean; booking_model_verified_at: Date | null }[]>`
    select slug, offers_on_stay, offers_direct_booking, booking_model_verified_at from agency_profiles where id = ${agencyId}`;
  const slug = agencyRow!.slug;
  expect(agencyRow?.offers_on_stay).toBe(true);
  expect(agencyRow?.offers_direct_booking).toBe(true);
  expect(agencyRow?.booking_model_verified_at).toBeInstanceOf(Date);

  await viewer.goto(`/app/agencies/${slug}`);
  await expect(viewer.getByText("Claimed by the agency", { exact: true }).first()).toBeVisible();
  await expect(viewer.getByText(/On-stay placements/).first()).toBeVisible();
  await viewer.goto(`/app/agencies?q=${encodeURIComponent(name)}`);
  await expect(viewer.locator("main ul").getByText("Claimed by the agency", { exact: true }).first()).toBeVisible();

  await admin.goto(`/admin/agencies/${agencyId}`);
  const agencyForm = formFor(admin, "Save listing");
  await expect(agencyForm.getByLabel("Offers on-stay placements")).toBeChecked();
  await expect(agencyForm.getByLabel("Offers direct bookings")).toBeChecked();
  await expect(agencyForm.getByLabel("Booking arrangements have been checked")).toBeChecked();
  await agencyForm.getByLabel("Offers direct bookings").uncheck();
  await agencyForm.getByLabel("Verified business").check();
  await agencyForm.getByLabel("Instagram").fill("");
  await agencyForm.getByLabel("Registered name").fill("");
  await agencyForm.getByLabel("Registration number").fill("");
  await agencyForm.getByLabel("Business email").fill("");
  await agencyForm.getByLabel("Business phone").fill("");
  const verifyReason = "Verify the agency business for the admin test.";
  await agencyForm.getByLabel("Reason").fill(verifyReason);
  await admin.getByRole("button", { name: "Save listing" }).click();
  await expect(admin.getByText("Listing saved", { exact: true })).toBeVisible();

  const [audit] = await sql<{ action: string; as_staff: boolean; reason: string; details: { verifiedBusiness?: boolean; claimed?: boolean } }[]>`
    select action, as_staff, reason, details from audit_logs
    where entity_type = 'agency' and entity_id = ${agencyId} and action = 'agency.correct'
    order by id desc limit 1`;
  expect(audit).toMatchObject({ action: "agency.correct", as_staff: true, reason: verifyReason });
  expect(audit!.details).toMatchObject({ claimed: true, verifiedBusiness: true });

  const [clearedAgency] = await sql<{ instagram: string | null; offers_on_stay: boolean; offers_direct_booking: boolean; booking_model_verified_at: Date | null }[]>`
    select instagram, offers_on_stay, offers_direct_booking, booking_model_verified_at from agency_profiles where id = ${agencyId}`;
  expect(clearedAgency).toEqual({
    instagram: null, offers_on_stay: true, offers_direct_booking: false, booking_model_verified_at: agencyRow!.booking_model_verified_at,
  });
  const [clearedPrivate] = await sql<{ legal_name: string | null; registration_number: string | null; contact_email: string | null; contact_phone: string | null }[]>`
    select legal_name, registration_number, contact_email, contact_phone from agency_private where agency_id = ${agencyId}`;
  expect(clearedPrivate).toEqual({ legal_name: null, registration_number: null, contact_email: null, contact_phone: null });

  await viewer.goto(`/app/agencies/${slug}`);
  await expect(viewer.getByText("Verified business", { exact: true }).first()).toBeVisible();
  await viewer.goto(`/app/agencies?q=${encodeURIComponent(name)}`);
  await expect(viewer.locator("main ul").getByText("Verified business", { exact: true }).first()).toBeVisible();

  await agencyForm.getByLabel("Claimed by the agency").uncheck();
  await expect(agencyForm.getByLabel("Verified business")).not.toBeChecked();
  const downgradeReason = "Downgrade the agency listing for the admin test.";
  await agencyForm.getByLabel("Reason").fill(downgradeReason);
  await admin.getByRole("button", { name: "Save listing" }).click();
  await expect(admin.getByText("Listing saved", { exact: true })).toBeVisible();
  const [downgraded] = await sql<{ claimed_at: Date | null; business_verified_at: Date | null }[]>`
    select claimed_at, business_verified_at from agency_profiles where id = ${agencyId}`;
  expect(downgraded).toEqual({ claimed_at: null, business_verified_at: null });
  const [downgradeAudit] = await sql<{ reason: string; details: { claimed?: boolean; verifiedBusiness?: boolean } }[]>`
    select reason, details from audit_logs
    where entity_type = 'agency' and entity_id = ${agencyId} and action = 'agency.correct'
    order by id desc limit 1`;
  expect(downgradeAudit?.reason).toBe(downgradeReason);
  expect(downgradeAudit?.details).toMatchObject({ claimed: false, verifiedBusiness: false });
  await viewer.goto(`/app/agencies/${slug}`);
  await expect(viewer.getByText("Not claimed", { exact: true }).first()).toBeVisible();

  await admin.getByRole("button", { name: "Archive", exact: true }).click();
  const archiveDialog = admin.getByRole("dialog");
  await archiveDialog.getByLabel("Reason").fill("Archive the agency listing for the admin test.");
  await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(archiveDialog).toHaveCount(0);
  await expect(admin.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(admin.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
  await expect(admin.getByLabel("Name", { exact: true })).toHaveCount(0);

  await admin.goto(`/admin/agencies?archived=archived&q=${encodeURIComponent(name)}`);
  await expect(admin.getByRole("link", { name })).toBeVisible();
  await admin.goto(`/admin/agencies?archived=active&q=${encodeURIComponent(name)}`);
  await expect(admin.getByRole("link", { name })).toHaveCount(0);

  const visitor = await (await newVisitor(browser)).newPage();
  await visitor.goto(`/agencies/${slug}`);
  await expect(visitor.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(visitor.getByText("Archived profile", { exact: true })).toBeVisible();
  await visitor.goto(`/agencies?q=${encodeURIComponent(name)}`);
  await expect(visitor.locator(`a[href="/agencies/${slug}"]`)).toHaveCount(0);

  await viewer.goto(`/app/agencies?q=${encodeURIComponent(name)}`);
  await expect(viewer.locator(`a[href="/app/agencies/${slug}"]`)).toHaveCount(0);
  await viewer.goto(`/app/agencies/${slug}`);
  await expect(viewer.getByText("Archived profile", { exact: true })).toBeVisible();

  await admin.goto(`/admin/agencies/${agencyId}`);
  await admin.getByRole("button", { name: "Restore", exact: true }).click();
  const restoreDialog = admin.getByRole("dialog");
  await restoreDialog.getByLabel("Reason").fill("Restore the agency listing for the admin test.");
  await restoreDialog.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(restoreDialog).toHaveCount(0);
  await expect(admin.getByText("Archived profile", { exact: true })).toHaveCount(0);
  await expect(admin.getByLabel("Name", { exact: true })).toHaveValue(name);

  await visitor.goto(`/agencies?q=${encodeURIComponent(name)}`);
  await expect(visitor.locator(`a[href="/agencies/${slug}"]`)).toBeVisible();
});

test("claims staff see agency representatives without a users-area link", async ({ browser }) => {
  test.setTimeout(120_000);
  const agency = await sampleAgency("mother", `Claims Only Agency ${suffix()}`);
  const representative = await person("claims-rep", "mother_agency");
  await sql`insert into agency_representatives (agency_id, user_id, position) values (${agency.id}, ${representative.id}, 'Director')`;
  const staff = await staffPage(browser, "verification_reviewer");
  const response = await staff.goto(`/admin/agencies/${agency.id}`);
  expect(response?.status()).toBe(200);
  await expect(staff.getByText("Synthetic claims-rep", { exact: true })).toBeVisible();
  await expect(staff.getByRole("link", { name: "Synthetic claims-rep" })).toHaveCount(0);
});

test("admin record pages are accessible and fit a phone", async ({ browser }) => {
  test.setTimeout(240_000);
  const staff = await staffPage(browser);

  const brandOwner = await person("phone-brand", "brand_client");
  const brandName = `Phone Brand ${suffix()}`;
  await sql`insert into brand_client_profiles (user_id, company_name, country, website, representative_name, position, visibility, claimable)
    values (${brandOwner.id}, ${brandName}, 'FR', 'https://brand.example.test', 'Synthetic Representative', 'Director', 'members', true)`;

  const modelOwner = await person("phone-model", "represented_model");
  const modelSlug = `phone-model-${suffix()}`;
  const [model] = await sql<{ id: string }[]>`insert into model_profiles (user_id, slug, professional_name, country, city, visibility)
    values (${modelOwner.id}, ${modelSlug}, ${`Phone Model ${suffix()}`}, 'FR', 'Paris', 'members') returning id`;
  await sql`insert into model_private (model_profile_id, date_of_birth) values (${model!.id}, '1990-01-01')`;

  const photographerOwner = await person("phone-photographer", "photographer");
  await sql`insert into photographer_profiles (user_id, professional_name, country, city, portfolio_url, visibility)
    values (${photographerOwner.id}, ${`Phone Photographer ${suffix()}`}, 'FR', 'Paris', 'https://portfolio.example.test', 'members')`;

  const agency = await sampleAgency("mother", `Phone Agency ${suffix()}`);

  await staff.setViewportSize(phone.viewport);
  const paths = [
    "/admin",
    "/admin/brands",
    "/admin/brands/new",
    `/admin/brands/${brandOwner.id}`,
    "/admin/models",
    "/admin/models/new",
    `/admin/models/${model!.id}`,
    "/admin/photographers",
    "/admin/photographers/new",
    `/admin/photographers/${photographerOwner.id}`,
    "/admin/agencies",
    "/admin/agencies/new",
    `/admin/agencies/${agency.id}`,
  ];
  for (const path of paths) {
    const response = await staff.goto(path);
    expect(response?.status(), path).toBe(200);
    const wide = await staff.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide, path).toBeLessThanOrEqual(0);
    await accessible(staff);
  }
});
