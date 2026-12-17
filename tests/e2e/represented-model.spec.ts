import { createHash, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { grantRole, grantStaff, pdf, sampleAgency, sql } from "./fixtures";
import { newEmail, newVisitor, PASSWORD, register, turnOnTwoFactor } from "./helpers";

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

const suffix = () => randomUUID().slice(0, 6);
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

const accessible = async (page: Page) => expect(
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze())
    .violations.map((item) => [item.id, item.nodes.map((node) => node.target)]),
).toEqual([]);

async function fitsWidth(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
}

const panelFor = (page: Page, name: string) =>
  page.locator("section.rounded-card").filter({ has: page.getByRole("heading", { name, exact: true }) });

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

async function fillRepresentedForm(page: Page, options: {
  source: "existing" | "new";
  agencyId?: string;
  agencyName?: string;
  agencyKind?: "local" | "mother";
  agencyCountry?: string;
  agencyCity?: string;
  website?: string;
  instagram?: string;
  logo?: boolean;
  professionalName?: string;
}) {
  await page.getByLabel("Professional name").fill(options.professionalName ?? "Synthetic Represented Model");
  await page.getByLabel("Date of birth").fill("1999-05-05");
  await page.getByLabel("Country of residence").selectOption("BG");
  await page.getByLabel("City of residence").fill("Sofia");
  await page.getByLabel("Portfolio website").fill("https://portfolio.example.test");
  await page.getByLabel("Your professional experience").fill("Synthetic experience used by an automated test.");
  if (options.source === "existing") {
    await page.getByRole("radio", { name: "My agency is already listed" }).check();
    await page.getByLabel("Choose your agency").selectOption(options.agencyId!);
  } else {
    await page.getByRole("radio", { name: "My agency is not listed yet" }).check();
    await page.getByLabel("Agency name").fill(options.agencyName!);
    await page.getByLabel("Agency type").selectOption(options.agencyKind ?? "local");
    await page.getByLabel("Country of your agency").selectOption(options.agencyCountry ?? "IT");
    await page.getByLabel("City of your agency").fill(options.agencyCity ?? "Milan");
    if (options.website) await page.getByLabel("Agency website").fill(options.website);
    if (options.instagram) await page.getByLabel("Agency Instagram or profile").fill(options.instagram);
    if (options.logo) {
      await page.getByLabel("Agency logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
      await expect(page.getByText("logo.png").first()).toBeVisible();
    }
  }
  await page.getByLabel("Represented since").fill("2024-01-15");
  await page.getByLabel("Proof of identity").setInputFiles(pdf("identity.pdf"));
  await expect(page.getByText("identity.pdf").first()).toBeVisible();
  await page.getByLabel("Proof of representation").setInputFiles(pdf("contract.pdf"));
  await expect(page.getByText("contract.pdf").first()).toBeVisible();
}

async function approveApplication(admin: Page, name: string) {
  await admin.goto(`/admin/applications?q=${encodeURIComponent(name)}`);
  await admin.getByRole("link", { name }).click();
  await admin.getByRole("button", { name: "Start review" }).click();
  await expect(admin.getByRole("button", { name: "Start review" })).toHaveCount(0);
  const verify = admin.getByRole("button", { name: "Verify", exact: true });
  let remaining = await verify.count();
  while (remaining > 0) {
    const response = admin.waitForResponse((item) => item.url().includes("/api/v1/admin/verifications/") && item.request().method() === "POST");
    await verify.first().click();
    expect((await response).status()).toBe(200);
    remaining -= 1;
    await expect(verify).toHaveCount(remaining);
  }
  await admin.getByRole("button", { name: "Approve", exact: true }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(admin.getByText("Approved").first()).toBeVisible();
}

async function seedInviteFixture(state: "valid" | "expired" | "used" | "archived" | "claimed" = "valid") {
  const ownerId = `invite-owner-${randomUUID()}`;
  await sql`insert into users (id, name, email, email_verified) values (${ownerId}, 'Synthetic Invite Owner', ${`${ownerId}@example.test`}, true)`;
  const name = `Invite Fixture Agency ${suffix()}`;
  const [agency] = await sql<{ id: string; slug: string }[]>`insert into agency_profiles (slug, name, kind, country, city, description, markets, listed, synthetic, claimable, claimed_at, archived_at)
    values (${`invite-fixture-${suffix()}`}, ${name}, 'local', 'IT', 'Milan', 'Synthetic invite fixture agency.', '{runway,editorial}', true, true, true,
      ${state === "claimed" ? new Date() : null}, ${state === "archived" ? new Date() : null})
    returning id, slug`;
  const token = `${randomUUID().replace(/-/g, "")}${randomUUID().replace(/-/g, "")}`;
  const [application] = await sql<{ id: string }[]>`insert into applications (user_id, role, status, answers)
    values (${ownerId}, 'represented_model', 'submitted', ${sql.json({
      motherAgencySource: "new", createdAgencyId: agency!.id, motherAgencyName: name, newAgencyName: name,
      newAgencyKind: "local", newAgencyCountry: "IT", newAgencyCity: "Milan",
    })})
    returning id`;
  await sql`insert into agency_invites (application_id, agency_id, token_hash, expires_at, used_at, used_by)
    values (${application!.id}, ${agency!.id}, ${tokenHash(token)},
      ${state === "expired" ? new Date(Date.now() - 86_400_000) : new Date(Date.now() + 86_400_000)},
      ${state === "used" ? new Date() : null}, ${state === "used" ? ownerId : null})`;
  return { token, agency: agency!, application: application!, ownerId, name };
}

test("represented model choosing a listed agency submits and approval links the profile and representation", async ({ browser }) => {
  test.setTimeout(180_000);
  const agency = await sampleAgency("mother", `Listed Mother Agency ${suffix()}`);
  const email = newEmail("represented-existing");
  const page = await (await newVisitor(browser)).newPage();
  const name = `Represented ${suffix()}`;
  await register(page, email, name, "/app/apply/represented_model");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Check the highlighted answers" })).toBeVisible();
  await expect(page.getByText("Professional name: Enter an answer.", { exact: true })).toBeVisible();
  await fillRepresentedForm(page, { source: "existing", agencyId: agency.id });
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);
  await expect(page.getByText("Application received").first()).toBeVisible();
  await expect(page.getByText(`Agency: ${agency.name}`, { exact: true })).toBeVisible();

  const admin = await staffPage(browser);
  await admin.goto(`/admin/applications?q=${encodeURIComponent(name)}`);
  await admin.getByRole("link", { name }).click();
  await expect(admin.getByText(agency.name, { exact: true })).toBeVisible();
  await expect(admin.getByText(agency.id, { exact: true })).toHaveCount(0);
  await approveApplication(admin, name);

  const [user] = await sql<{ id: string }[]>`select id from users where email = ${email}`;
  const [model] = await sql<{ mother_agency_id: string | null; professional_name: string }[]>`
    select mother_agency_id, professional_name from model_profiles where user_id = ${user!.id}`;
  expect(model).toMatchObject({ mother_agency_id: agency.id, professional_name: "Synthetic Represented Model" });
  const roles = await sql<{ role: string }[]>`select role from user_roles where user_id = ${user!.id} and revoked_at is null`;
  expect(roles.map((row) => row.role)).toContain("represented_model");
  const relationships = await sql<{ target_agency_id: string | null; status: string; kind: string }[]>`
    select target_agency_id, status, kind from professional_relationships
    where user_id = ${user!.id} and role = 'represented_model' and archived_at is null`;
  expect(relationships).toEqual([{ target_agency_id: agency.id, status: "verified", kind: "representation" }]);
  await page.reload();
  await expect(page.getByText("You are approved. Your membership starts once you activate it.")).toBeVisible();
});

test("represented model creating a new agency can generate, copy and replace the invite link while generic claims stay hidden", async ({ browser }) => {
  test.setTimeout(180_000);
  const email = newEmail("represented-new");
  const context = await newVisitor(browser);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  const name = `Represented New ${suffix()}`;
  const agencyName = `New Listed Agency ${suffix()}`;
  await register(page, email, name, "/app/apply/represented_model");
  await fillRepresentedForm(page, {
    source: "new", agencyName, agencyKind: "local", agencyCity: "Rome",
    website: "https://new-agency.example.test", instagram: "https://instagram.example.test/new-agency", logo: true,
  });
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);
  await expect(page.getByText(`Agency: ${agencyName}`, { exact: true })).toBeVisible();

  const [application] = await sql<{ id: string; answers: Record<string, unknown> }[]>`
    select a.id, a.answers from applications a join users u on u.id = a.user_id where u.email = ${email}`;
  const [agency] = await sql<{
    id: string; slug: string; kind: string; listed: boolean; claimed_at: Date | null; archived_at: Date | null;
    claimable: boolean; logo_file_id: string | null; website: string | null; instagram: string | null; city: string;
  }[]>`select id, slug, kind, listed, claimed_at, archived_at, claimable, logo_file_id, website, instagram, city
    from agency_profiles where id = ${application!.answers.createdAgencyId as string}`;
  expect(agency).toMatchObject({
    kind: "local", listed: true, claimed_at: null, archived_at: null, claimable: true, city: "Rome",
    website: "https://new-agency.example.test", instagram: "https://instagram.example.test/new-agency",
  });
  expect(agency!.logo_file_id).not.toBeNull();

  await page.goto(`/app/claims/new?type=agency&key=${agency!.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: "This profile cannot be claimed" })).toBeVisible();
  await expect(page.getByText("You already own this profile.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send claim" })).toHaveCount(0);
  await page.goto("/app/application");
  await expect(page.getByRole("button", { name: "Generate invite link" })).toBeVisible();
  await page.getByRole("button", { name: "Generate invite link" }).click();
  const linkInput = page.getByLabel("Invite link");
  await expect(linkInput).toBeVisible();
  const firstUrl = await linkInput.inputValue();
  expect(firstUrl).toMatch(/^http:\/\/localhost:3200\/agency-invite\/[A-Za-z0-9_-]+$/);
  await expect(page.getByText(/^Works until /)).toBeVisible();
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(firstUrl);

  const token = firstUrl.split("/agency-invite/")[1]!;
  const [invite] = await sql<{ agency_id: string; token_hash: string; used_at: Date | null; expires_at: Date }[]>`
    select agency_id, token_hash, used_at, expires_at from agency_invites where application_id = ${application!.id}`;
  expect(invite).toMatchObject({ agency_id: agency!.id, token_hash: tokenHash(token), used_at: null });
  expect(invite!.expires_at.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);

  await page.getByRole("button", { name: "Generate a new link" }).click();
  await expect(linkInput).not.toHaveValue(firstUrl);
  const secondUrl = await linkInput.inputValue();
  expect(secondUrl).not.toBe(firstUrl);
  expect(secondUrl).toMatch(/^http:\/\/localhost:3200\/agency-invite\/[A-Za-z0-9_-]+$/);

  const visitor = await (await newVisitor(browser)).newPage();
  await visitor.goto(`/agency-invite/${token}`);
  await expect(visitor.getByRole("heading", { level: 1, name: "This invite link does not work" })).toBeVisible();
  await visitor.goto(`/agencies/${agency!.slug}`);
  await expect(visitor.getByRole("heading", { level: 1, name: agencyName })).toBeVisible();
  await expect(visitor.getByRole("link", { name: "Claim this profile", exact: true })).toHaveCount(0);

  const viewerEmail = newEmail("claim-viewer");
  const viewer = await (await newVisitor(browser)).newPage();
  await register(viewer, viewerEmail, "Synthetic Claim Viewer");
  await grantRole(viewerEmail, "represented_model");
  await viewer.goto(`/app/agencies/${agency!.slug}`);
  await expect(viewer.getByRole("heading", { level: 1, name: agencyName })).toBeVisible();
  await expect(viewer.getByRole("link", { name: "Claim this profile", exact: true })).toHaveCount(0);
  await expect(viewer.getByRole("link", { name: "Claim this agency", exact: true })).toHaveCount(0);
});

test("represented model editing an info-requested application is not offered the agency it created", async ({ browser }) => {
  test.setTimeout(180_000);
  const email = newEmail("represented-own-agency");
  const page = await (await newVisitor(browser)).newPage();
  const name = `Represented Own ${suffix()}`;
  const agencyName = `Own Choice Agency ${suffix()}`;
  await register(page, email, name, "/app/apply/represented_model");
  await fillRepresentedForm(page, { source: "new", agencyName, agencyKind: "local", agencyCity: "Rome" });
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);

  const [application] = await sql<{ id: string; answers: Record<string, unknown> }[]>`
    select a.id, a.answers from applications a join users u on u.id = a.user_id where u.email = ${email}`;
  const createdAgencyId = application!.answers.createdAgencyId as string;

  const admin = await staffPage(browser);
  await admin.goto(`/admin/applications?q=${encodeURIComponent(name)}`);
  await admin.getByRole("link", { name }).click();
  await admin.getByRole("button", { name: "Start review" }).click();
  await admin.getByRole("button", { name: "Request information" }).click();
  await admin.getByRole("dialog").getByLabel("Message to the member").fill("Please confirm your agency.");
  await admin.getByRole("dialog").getByRole("button", { name: "Request information" }).click();
  await expect(admin.getByText("More information required").first()).toBeVisible();

  await page.goto("/app/apply/represented_model");
  await page.getByRole("radio", { name: "My agency is already listed" }).check();
  const select = page.getByLabel("Choose your agency");
  await expect(select).toBeVisible();
  const optionValues = await select.locator("option").evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
  expect(optionValues).not.toContain(createdAgencyId);
  await page.getByRole("radio", { name: "My agency is not listed yet" }).check();
  await expect(page.getByLabel("Agency name")).toHaveValue(agencyName);
});

test("agency invite: signed-out handoff, claim with position and evidence, admin approval grants agency access", async ({ browser }) => {
  test.setTimeout(240_000);
  const applicantEmail = newEmail("invite-applicant");
  const applicant = await (await newVisitor(browser)).newPage();
  const agencyName = `Invite Claim Agency ${suffix()}`;
  await register(applicant, applicantEmail, `Invite Applicant ${suffix()}`, "/app/apply/represented_model");
  await fillRepresentedForm(applicant, { source: "new", agencyName, agencyKind: "local", agencyCity: "Florence" });
  await applicant.getByRole("button", { name: "Submit application" }).click();
  await expect(applicant).toHaveURL(/\/app\/application/);
  await applicant.getByRole("button", { name: "Generate invite link" }).click();
  const inviteUrl = await applicant.getByLabel("Invite link").inputValue();
  const token = inviteUrl.split("/agency-invite/")[1]!;
  const invitePath = `/agency-invite/${token}`;

  await applicant.goto(invitePath);
  await expect(applicant.getByText("This is your invite link", { exact: true })).toBeVisible();
  await expect(applicant.getByRole("button", { name: "Send claim" })).toHaveCount(0);
  const ownClaim = await applicant.evaluate(async ({ path, fileId }) => {
    const response = await fetch(`/api/v1${path}/claim`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ position: "Director", statement: "I am trying to claim my own agency invite link.", files: [fileId] }),
    });
    return { status: response.status, payload: await response.json() };
  }, { path: `/agency-invites/${token}`, fileId: randomUUID() });
  expect(ownClaim.status).toBe(409);
  expect(ownClaim.payload.error.code).toBe("wrong_state");
  await applicant.goto("/app/application");

  const visitor = await (await newVisitor(browser)).newPage();
  await visitor.goto(invitePath);
  await expect(visitor.getByRole("heading", { level: 1, name: `Claim ${agencyName}` })).toBeVisible();
  await expect(visitor.getByText("Local agency", { exact: true })).toBeVisible();
  await expect(visitor.getByText("Florence, Italy", { exact: true })).toBeVisible();
  const signInLink = visitor.getByRole("link", { name: "Sign in", exact: true });
  await expect(signInLink).toHaveAttribute("href", `/auth?next=${encodeURIComponent(invitePath)}`);
  await expect(visitor.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", `/auth?mode=sign-up&next=${encodeURIComponent(invitePath)}`);
  await expect(visitor.getByRole("button", { name: "Send claim" })).toHaveCount(0);

  const claimantEmail = newEmail("invite-claimant");
  const claimantReg = await (await newVisitor(browser)).newPage();
  await register(claimantReg, claimantEmail, "Synthetic Agency Claimant");
  await claimantReg.context().close();

  await signInLink.click();
  await expect(visitor).toHaveURL((url) => url.pathname === "/auth" && url.searchParams.get("next") === invitePath);
  await visitor.getByLabel("Email address").fill(claimantEmail);
  await visitor.getByLabel("Password").fill(PASSWORD);
  await visitor.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(visitor).toHaveURL((url) => url.pathname === invitePath);
  await expect(visitor.getByRole("heading", { level: 1, name: `Claim ${agencyName}` })).toBeVisible();
  await visitor.getByRole("button", { name: "Send claim" }).click();
  await expect(visitor.getByRole("alert").filter({ hasText: "Check the highlighted answers" })).toBeVisible();
  await visitor.getByLabel("Your position").fill("Director");
  const statement = "I run this modelling agency and can prove my role with the attached registration.";
  await visitor.getByLabel("How are you connected to this agency?").fill(statement);
  const evidenceName = `claim-${suffix()}.pdf`;
  await visitor.getByLabel("Evidence").setInputFiles(pdf(evidenceName));
  await expect(visitor.getByRole("button", { name: `Remove ${evidenceName}` })).toBeVisible();
  await visitor.getByRole("button", { name: "Send claim" }).click();
  await expect(visitor).toHaveURL(/\/app\/claims$/);
  await expect(visitor.getByRole("heading", { level: 1, name: "Profile claims" })).toBeVisible();
  const claimPanel = panelFor(visitor, agencyName);
  await expect(claimPanel).toBeVisible();
  await expect(claimPanel.getByText("Pending", { exact: true })).toBeVisible();
  await expect(claimPanel.getByText("Director", { exact: true })).toBeVisible();
  await expect(claimPanel.getByText(statement, { exact: true })).toBeVisible();

  const [agency] = await sql<{ id: string; slug: string }[]>`select id, slug from agency_profiles where name = ${agencyName}`;
  const [claim] = await sql<{ id: string; status: string; target_type: string; target_id: string; position: string | null }[]>`
    select c.id, c.status, c.target_type, c.target_id, c.position from profile_claims c
    join users u on u.id = c.claimant_id where u.email = ${claimantEmail} and c.target_id = ${agency!.id}`;
  expect(claim).toMatchObject({ status: "pending", target_type: "agency", target_id: agency!.id, position: "Director" });
  const documents = await sql<{ purpose: string }[]>`select f.purpose from profile_claim_documents d
    join files f on f.id = d.file_id where d.claim_id = ${claim!.id}`;
  expect(documents).toEqual([{ purpose: "claim" }]);
  const [invite] = await sql<{ used_at: Date | null; used_by: string | null }[]>`
    select used_at, used_by from agency_invites where agency_id = ${agency!.id}`;
  expect(invite!.used_at).not.toBeNull();
  const notices = await sql<{ type: string }[]>`select n.type from notifications n join users u on u.id = n.user_id where u.email = ${applicantEmail}`;
  expect(notices.map((row) => row.type)).toContain("agency_invite_used");

  await applicant.reload();
  await expect(applicant.getByText("A claim for this listing is waiting for review.", { exact: true })).toBeVisible();
  await expect(applicant.getByRole("button", { name: /Generate/ })).toHaveCount(0);
  await visitor.goto(invitePath);
  await expect(visitor.getByRole("heading", { level: 1, name: "This invite link has already been used" })).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Send claim" })).toHaveCount(0);

  const admin = await staffPage(browser);
  await admin.goto("/admin/claims");
  const adminPanel = panelFor(admin, agencyName);
  await expect(adminPanel).toBeVisible();
  await expect(adminPanel.getByText("Position", { exact: true })).toBeVisible();
  await expect(adminPanel.getByText("Director", { exact: true })).toBeVisible();
  await adminPanel.getByRole("button", { name: "Approve claim", exact: true }).click();
  await expect(adminPanel).toHaveCount(0);

  const [claimant] = await sql<{ id: string }[]>`select id from users where email = ${claimantEmail}`;
  const roles = await sql<{ role: string }[]>`select role from user_roles where user_id = ${claimant!.id} and revoked_at is null`;
  expect(roles.map((row) => row.role)).toContain("local_agency");
  const [representative] = await sql<{ position: string | null; revoked_at: Date | null }[]>`
    select position, revoked_at from agency_representatives where agency_id = ${agency!.id} and user_id = ${claimant!.id}`;
  expect(representative).toMatchObject({ position: "Director", revoked_at: null });
  const [claimedAgency] = await sql<{ claimed_at: Date | null; business_verified_at: Date | null; claimable: boolean }[]>`
    select claimed_at, business_verified_at, claimable from agency_profiles where id = ${agency!.id}`;
  expect(claimedAgency!.claimed_at).not.toBeNull();
  expect(claimedAgency!.business_verified_at).not.toBeNull();
  expect(claimedAgency!.claimable).toBe(false);

  await visitor.goto("/app/organisation");
  await expect(visitor.getByRole("heading", { level: 1, name: "My agency" })).toBeVisible();
  await expect(panelFor(visitor, agencyName)).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Save changes" })).toBeVisible();
  await applicant.reload();
  await expect(applicant.getByText("This listing has already been claimed, so an invite link is no longer needed.")).toBeVisible();
});

test("agency invite page shows unavailable states for invalid, expired, used, archived and claimed invites", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await (await newVisitor(browser)).newPage();
  await page.goto(`/agency-invite/${`${randomUUID().replace(/-/g, "")}${randomUUID().replace(/-/g, "")}`}`);
  await expect(page.getByRole("heading", { level: 1, name: "This invite link does not work" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send claim" })).toHaveCount(0);
  await expect(page.getByLabel("Your position")).toHaveCount(0);

  for (const [state, heading] of [
    ["expired", "This invite link has expired"],
    ["used", "This invite link has already been used"],
    ["archived", "This listing is no longer available"],
    ["claimed", "This agency is already claimed"],
  ] as const) {
    const fixture = await seedInviteFixture(state);
    const response = await page.goto(`/agency-invite/${fixture.token}`);
    expect(response!.status(), state).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send claim" })).toHaveCount(0);
    await expect(page.getByLabel("Your position")).toHaveCount(0);
  }
});

test("legacy represented-model drafts stay editable and legacy-only payloads still submit", async ({ browser }) => {
  test.setTimeout(240_000);
  const email = newEmail("legacy-draft");
  const page = await (await newVisitor(browser)).newPage();
  const name = `Legacy Draft ${suffix()}`;
  await register(page, email, name, "/app/apply/represented_model");
  const [user] = await sql<{ id: string }[]>`select id from users where email = ${email}`;
  const agencyName = `Legacy Mother Agency ${suffix()}`;
  await sql`insert into applications (user_id, role, status, answers, date_of_birth)
    values (${user!.id}, 'represented_model', 'draft', ${sql.json({
      professionalName: "Legacy Draft Model", motherAgencyName: agencyName, motherAgencyCountry: "BG",
      country: "BG", city: "Sofia", portfolioUrl: "https://portfolio.example.test", experience: "Synthetic legacy draft experience.",
    })}, '1999-05-05')`;
  await page.goto("/app/apply/represented_model");
  await expect(page.getByRole("radio", { name: "My agency is not listed yet" })).toBeChecked();
  await expect(page.getByLabel("Agency name")).toHaveValue(agencyName);
  await expect(page.getByLabel("Country of your agency")).toHaveValue("BG");
  await expect(page.getByLabel("Professional name")).toHaveValue("Legacy Draft Model");
  await page.getByLabel("Agency type").selectOption("mother");
  await page.getByLabel("City of your agency").fill("Sofia");
  await page.getByLabel("Represented since").fill("2024-01-15");
  await page.getByLabel("Proof of identity").setInputFiles(pdf("identity.pdf"));
  await expect(page.getByText("identity.pdf").first()).toBeVisible();
  await page.getByLabel("Proof of representation").setInputFiles(pdf("contract.pdf"));
  await expect(page.getByText("contract.pdf").first()).toBeVisible();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/app\/application/);
  await expect(page.getByText(`Agency: ${agencyName}`, { exact: true })).toBeVisible();

  const legacyEmail = newEmail("legacy-api");
  const legacyPage = await (await newVisitor(browser)).newPage();
  await register(legacyPage, legacyEmail, `Legacy API ${suffix()}`, "/app/apply/represented_model");
  const uploaded = await legacyPage.evaluate(async () => {
    const make = async (purpose: string, fileName: string) => {
      const bytes = new TextEncoder().encode("%PDF-1.4\nsynthetic legacy document");
      const form = new FormData();
      form.set("file", new File([bytes], fileName, { type: "application/pdf" }));
      form.set("purpose", purpose);
      const response = await fetch("/api/v1/files", { method: "POST", body: form });
      return (await response.json()).data.id as string;
    };
    return { identity: await make("identity", "identity.pdf"), proof: await make("professional_proof", "contract.pdf") };
  });
  const submit = await legacyPage.evaluate(async ({ files }) => {
    const response = await fetch("/api/v1/applications", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        role: "represented_model", professionalName: "Legacy API Model", dateOfBirth: "1999-05-05", country: "BG", city: "Sofia",
        portfolioUrl: "https://portfolio.example.test", experience: "Synthetic legacy API experience.",
        motherAgencyName: "Legacy API Agency", motherAgencyCountry: "BG", representedSince: "2024-01-15",
        identityFiles: [files.identity], proofFiles: [files.proof],
      }),
    });
    return { status: response.status, payload: await response.json() };
  }, { files: uploaded });
  expect(submit.status).toBe(200);
  expect(submit.payload.data.status).toBe("submitted");
  await legacyPage.goto("/app/application");
  await expect(legacyPage.getByText("Application received").first()).toBeVisible();
  await expect(legacyPage.getByText("Agency: Legacy API Agency", { exact: true })).toBeVisible();

  const admin = await staffPage(browser);
  await admin.goto(`/admin/applications/${submit.payload.data.id}`);
  await expect(admin.getByText("Legacy API Agency", { exact: true })).toBeVisible();
  await expect(admin.getByText("Bulgaria", { exact: true }).first()).toBeVisible();
});

test("represented-model form, invite panel and public invite page are accessible and fit a phone", async ({ browser }) => {
  test.setTimeout(240_000);
  const email = newEmail("phone-represented");
  const page = await (await newVisitor(browser, phone)).newPage();
  await register(page, email, "Synthetic Phone Model", "/app/apply/represented_model");
  await page.getByRole("radio", { name: "My agency is not listed yet" }).check();
  await expect(page.getByLabel("Agency name")).toBeVisible();
  await accessible(page);
  await fitsWidth(page);

  const [user] = await sql<{ id: string }[]>`select id from users where email = ${email}`;
  const agencyName = `Phone Invite Agency ${suffix()}`;
  const [agency] = await sql<{ id: string; slug: string }[]>`insert into agency_profiles (slug, name, kind, country, city, description, markets, listed, synthetic, claimable)
    values (${`phone-invite-${suffix()}`}, ${agencyName}, 'local', 'IT', 'Milan', '', '{runway}', true, true, true) returning id, slug`;
  const [application] = await sql<{ id: string }[]>`insert into applications (user_id, role, status, submitted_at, answers)
    values (${user!.id}, 'represented_model', 'submitted', now(), ${sql.json({
      motherAgencySource: "new", createdAgencyId: agency!.id, motherAgencyName: agencyName, newAgencyName: agencyName,
      newAgencyKind: "local", newAgencyCountry: "IT", newAgencyCity: "Milan",
    })}) returning id`;
  const token = `${randomUUID().replace(/-/g, "")}${randomUUID().replace(/-/g, "")}`;
  await sql`insert into agency_invites (application_id, agency_id, token_hash, expires_at)
    values (${application!.id}, ${agency!.id}, ${tokenHash(token)}, ${new Date(Date.now() + 86_400_000)})`;
  await page.goto("/app/application");
  await expect(page.getByText(`Agency: ${agencyName}`, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate a new link" })).toBeVisible();
  await accessible(page);
  await fitsWidth(page);

  const visitor = await (await newVisitor(browser, phone)).newPage();
  await visitor.goto(`/agency-invite/${token}`);
  await expect(visitor.getByRole("heading", { level: 1, name: `Claim ${agencyName}` })).toBeVisible();
  await accessible(visitor);
  await fitsWidth(visitor);

  const claimant = await (await newVisitor(browser, phone)).newPage();
  await register(claimant, newEmail("phone-claimant"), "Synthetic Phone Claimant");
  await claimant.goto(`/agency-invite/${token}`);
  await expect(claimant.getByLabel("Your position")).toBeVisible();
  await accessible(claimant);
  await fitsWidth(claimant);
});
