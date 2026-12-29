import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { MemberRole } from "../../lib/domain/constants";
import { grantRole, grantStaff, sampleAgency, sampleBrandProfile, sampleModelProfile, samplePhotographerProfile, sql } from "./fixtures";
import { newEmail, newVisitor, PASSWORD, register, turnOnTwoFactor } from "./helpers";
import { onStaging, runPrefix } from "../staging/target";

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

const accessible = async (page: Page) => expect(
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze())
    .violations.map((item) => [item.id, item.nodes.map((node) => node.target)]),
).toEqual([]);

async function fitsWidth(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
}

const suffix = () => randomUUID().slice(0, 6);

async function person(label: string, role?: MemberRole) {
  const id = randomUUID();
  const email = newEmail(label);
  await sql`insert into users (id, name, email, email_verified) values (${id}, ${`Synthetic ${label}`}, ${email}, true)`;
  if (role) await sql`insert into user_roles (user_id, role, granted_by) values (${id}, ${role}, 'browser test')`;
  return { id, email };
}

async function placeholder(label: string, role?: MemberRole) {
  const id = `unclaimed-${randomUUID()}`;
  const email = `${onStaging ? runPrefix() : ""}${id}@unclaimed.invalid`;
  await sql`insert into users (id, name, email, email_verified) values (${id}, ${`Synthetic ${label}`}, ${email}, false)`;
  if (role) await sql`insert into user_roles (user_id, role, granted_by) values (${id}, ${role}, 'browser test')`;
  return { id, email };
}

async function claimableModel(options: {
  name?: string; claimable?: boolean; archived?: boolean; visibility?: "private" | "members"; ownerId?: string;
} = {}) {
  const ownerId = options.ownerId ?? (await placeholder("model-owner", "freelance_model")).id;
  const name = options.name ?? `Synthetic Claimable Model ${suffix()}`;
  const slug = `claim-model-${suffix()}`;
  const [row] = await sql<{ id: string }[]>`insert into model_profiles (user_id, slug, professional_name, country, city, visibility, synthetic, claimable, archived_at)
    values (${ownerId}, ${slug}, ${name}, 'FR', 'Paris', ${options.visibility ?? "members"}, true, ${options.claimable ?? true}, ${options.archived ? new Date() : null})
    returning id`;
  await sql`insert into model_private (model_profile_id, date_of_birth) values (${row!.id}, '1995-01-15')`;
  return { id: row!.id, slug, name, ownerId };
}

async function claimablePhotographer(options: {
  name?: string; claimable?: boolean; archived?: boolean; visibility?: "private" | "members";
} = {}) {
  const owner = await placeholder("photographer-owner", "photographer");
  const name = options.name ?? `Synthetic Claimable Photographer ${suffix()}`;
  const [row] = await sql<{ userId: string }[]>`insert into photographer_profiles (user_id, professional_name, country, city, portfolio_url, visibility, claimable, archived_at)
    values (${owner.id}, ${name}, 'FR', 'Paris', 'https://portfolio.example.test', ${options.visibility ?? "members"}, ${options.claimable ?? true}, ${options.archived ? new Date() : null})
    returning user_id as "userId"`;
  return { id: row!.userId, userId: row!.userId, name, ownerId: owner.id };
}

async function claimableBrand(options: {
  name?: string; claimable?: boolean; archived?: boolean; visibility?: "private" | "members";
} = {}) {
  const owner = await placeholder("brand-owner", "brand_client");
  const name = options.name ?? `Synthetic Claimable Brand ${suffix()}`;
  const [row] = await sql<{ userId: string }[]>`insert into brand_client_profiles (user_id, company_name, country, website, representative_name, position, visibility, claimable, archived_at)
    values (${owner.id}, ${name}, 'FR', 'https://brand.example.test', 'Synthetic Representative', 'Director', ${options.visibility ?? "members"}, ${options.claimable ?? true}, ${options.archived ? new Date() : null})
    returning user_id as "userId"`;
  return { id: row!.userId, userId: row!.userId, name, ownerId: owner.id };
}

async function claimableAgency(options: {
  name?: string; claimable?: boolean; archived?: boolean; listed?: boolean;
} = {}) {
  const name = options.name ?? `Synthetic Claimable Agency ${suffix()}`;
  const slug = `claim-agency-${suffix()}`;
  const [row] = await sql<{ id: string }[]>`insert into agency_profiles (slug, name, kind, country, city, description, markets, listed, synthetic, claimable, archived_at)
    values (${slug}, ${name}, 'mother', 'IT', 'Milan', 'Synthetic claimable agency listing.', '{runway,editorial}', ${options.listed ?? true}, true, ${options.claimable ?? true}, ${options.archived ? new Date() : null})
    returning id`;
  return { id: row!.id, slug, name };
}

async function apiPost<T>(page: Page, path: string, body: unknown): Promise<T> {
  const result = await page.evaluate(async ({ path, body }) => {
    const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, payload: await response.json() };
  }, { path, body });
  if (result.status >= 400 || !result.payload?.data) throw new Error(`POST ${path} failed: ${JSON.stringify(result)}`);
  return result.payload.data as T;
}

async function submitClaimApi(page: Page, targetType: string, targetId: string, statement: string, fileName: string) {
  const file = await page.evaluate(async (name) => {
    const bytes = new TextEncoder().encode("%PDF-1.4\nsynthetic claim evidence for an automated test");
    const form = new FormData();
    form.set("file", new File([bytes], name, { type: "application/pdf" }));
    form.set("purpose", "claim");
    const response = await fetch("/api/v1/files", { method: "POST", body: form });
    return { status: response.status, payload: await response.json() };
  }, fileName);
  if (file.status >= 400 || !file.payload?.data) throw new Error(`Upload failed: ${JSON.stringify(file)}`);
  return apiPost<{ id: string }>(page, "/api/v1/claims", {
    targetType, targetId, statement, files: [file.payload.data.id],
  });
}

const panelFor = (page: Page, name: string) =>
  page.locator("section.rounded-card").filter({ has: page.getByRole("heading", { name, exact: true }) });

test("claimable public summaries show the Claim CTA for every type and send signed-out visitors through auth", async ({ browser }) => {
  test.setTimeout(180_000);
  const model = await claimableModel();
  const photographer = await claimablePhotographer();
  const brand = await claimableBrand();
  const agency = await claimableAgency();
  const closed = await claimableModel({ claimable: false });
  const archived = await claimableModel({ archived: true });

  const page = await (await newVisitor(browser)).newPage();
  for (const entry of [
    { type: "model", path: `/models/${model.slug}`, key: model.slug, name: model.name },
    { type: "photographer", path: `/photographers/${photographer.userId}`, key: photographer.userId, name: photographer.name },
    { type: "brand", path: `/brands/${brand.userId}`, key: brand.userId, name: brand.name },
    { type: "agency", path: `/agencies/${agency.slug}`, key: agency.slug, name: agency.name },
  ]) {
    const response = await page.goto(entry.path);
    expect(response!.status(), entry.path).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(entry.name);
    const cta = page.getByRole("link", { name: "Claim this profile", exact: true });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute("href", `/auth?next=${encodeURIComponent(`/app/claims/new?type=${entry.type}&key=${entry.key}`)}`);
  }
  for (const hidden of [closed, archived]) {
    await page.goto(`/models/${hidden.slug}`);
    await expect(page.getByRole("link", { name: "Claim this profile", exact: true })).toHaveCount(0);
  }

  const registered = await (await newVisitor(browser)).newPage();
  const claimantEmail = newEmail("handoff");
  await register(registered, claimantEmail, "Synthetic Handoff Claimant");
  await registered.context().close();

  await page.goto(`/models/${model.slug}`);
  await page.getByRole("link", { name: "Claim this profile", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/auth" && url.searchParams.get("next") === `/app/claims/new?type=model&key=${model.slug}`);
  await page.getByLabel("Email address").fill(claimantEmail);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/app/claims/new" && url.searchParams.get("type") === "model" && url.searchParams.get("key") === model.slug);
  await expect(page.getByRole("heading", { level: 1, name: "Claim this profile" })).toBeVisible();
  await expect(page.getByText(model.name, { exact: true })).toBeVisible();
  await expect(page.getByLabel("How are you connected to this profile?")).toBeVisible();
  await expect(page.getByLabel("Evidence")).toBeVisible();

  await page.goto(`/models/${model.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: model.name })).toBeVisible();
  await expect(page.getByRole("link", { name: "Claim this profile", exact: true }))
    .toHaveAttribute("href", `/app/claims/new?type=model&key=${model.slug}`);
});

test("signed-in members see the claim CTA on member profiles, submit a claim with evidence, and track it", async ({ browser }) => {
  test.setTimeout(180_000);
  const email = newEmail("claim-submit");
  const page = await (await newVisitor(browser)).newPage();
  await register(page, email, "Synthetic Claimant");
  await grantRole(email, "represented_model");

  const model = await claimableModel();
  const photographer = await claimablePhotographer();
  const brand = await claimableBrand();
  const agency = await claimableAgency();
  for (const [path, type, key] of [
    [`/app/models/${model.slug}`, "model", model.slug],
    [`/app/agencies/${agency.slug}`, "agency", agency.slug],
    [`/app/photographers/${photographer.userId}`, "photographer", photographer.userId],
    [`/app/brands/${brand.userId}`, "brand", brand.userId],
  ] as const) {
    const response = await page.goto(path);
    expect(response!.status(), path).toBe(200);
    const cta = page.getByRole("link", { name: "Claim this profile", exact: true });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute("href", `/app/claims/new?type=${type}&key=${key}`);
  }

  await page.goto("/app");
  await expect(page.locator("aside").getByRole("link", { name: "Profile claims", exact: true })).toHaveAttribute("href", "/app/claims");

  await page.goto(`/app/claims/new?type=model&key=${model.slug}`);
  await page.getByRole("button", { name: "Send claim" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Check the highlighted answers" })).toBeVisible();

  const statement = "I am the model shown on this profile and can prove my identity.";
  await page.getByLabel("How are you connected to this profile?").fill(statement);
  await page.getByLabel("Evidence").setInputFiles({
    name: "proof.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nsynthetic claim evidence"),
  });
  await expect(page.getByRole("button", { name: "Remove proof.pdf" })).toBeVisible();
  await page.getByRole("button", { name: "Send claim" }).click();
  await expect(page).toHaveURL(/\/app\/claims$/);
  await expect(page.getByRole("heading", { level: 1, name: "Profile claims" })).toBeVisible();

  const panel = panelFor(page, model.name);
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Pending", { exact: true })).toBeVisible();
  await expect(panel.getByText(statement, { exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: model.name })).toHaveAttribute("href", `/models/${model.slug}`);

  const [claim] = await sql<{ status: string; target_id: string; claimant_id: string }[]>`select status, target_id, claimant_id from profile_claims where target_id = ${model.id}`;
  expect(claim).toMatchObject({ status: "pending", target_id: model.id });
  const documents = await sql`select 1 from profile_claim_documents d join files f on f.id = d.file_id
    where d.claim_id = (select id from profile_claims where target_id = ${model.id}) and f.purpose = 'claim'`;
  expect(documents).toHaveLength(1);
});

test("agency members see only the profile claim CTA on claimable agencies and keep the legacy claim notice elsewhere", async ({ browser }) => {
  test.setTimeout(180_000);
  const email = newEmail("agency-claim-viewer");
  const page = await (await newVisitor(browser)).newPage();
  await register(page, email, "Synthetic Agency Claim Viewer");
  await grantRole(email, "mother_agency");
  const claimable = await claimableAgency();
  const legacy = await claimableAgency({ claimable: false, name: `Legacy Claim Agency ${suffix()}` });

  const claimableResponse = await page.goto(`/app/agencies/${claimable.slug}`);
  expect(claimableResponse!.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: claimable.name })).toBeVisible();
  const profileCta = page.getByRole("link", { name: "Claim this profile", exact: true });
  await expect(profileCta).toBeVisible();
  await expect(profileCta).toHaveAttribute("href", `/app/claims/new?type=agency&key=${claimable.slug}`);
  await expect(page.getByRole("link", { name: "Claim this agency", exact: true })).toHaveCount(0);
  await expect(page.getByText("Do you represent this agency?", { exact: true })).toHaveCount(0);

  const legacyResponse = await page.goto(`/app/agencies/${legacy.slug}`);
  expect(legacyResponse!.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: legacy.name })).toBeVisible();
  await expect(page.getByRole("link", { name: "Claim this profile", exact: true })).toHaveCount(0);
  const legacyLink = page.getByRole("link", { name: "Claim this agency", exact: true });
  await expect(legacyLink).toBeVisible();
  await expect(legacyLink).toHaveAttribute("href", `/app/agencies/${legacy.slug}/claim`);
  await expect(page.getByText("Do you represent this agency?", { exact: true })).toBeVisible();
  await legacyLink.click();
  await expect(page).toHaveURL(`/app/agencies/${legacy.slug}/claim`);
  await expect(page.getByRole("heading", { level: 1, name: `Claim ${legacy.name}` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send claim" })).toBeVisible();
});

test("direct claim URLs reject ineligible, archived, private and owned profiles", async ({ browser }) => {
  test.setTimeout(180_000);
  const email = newEmail("ineligible-viewer");
  const page = await (await newVisitor(browser)).newPage();
  await register(page, email, "Synthetic Ineligible Viewer");
  await grantRole(email, "represented_model");
  const [me] = await sql<{ id: string }[]>`select id from users where email = ${email}`;

  const closed = await claimableModel({ claimable: false });
  const archived = await claimableModel({ archived: true });
  const privateBrand = await claimableBrand({ visibility: "private" });
  const unlisted = await claimableAgency({ listed: false });
  const own = await claimableModel({ ownerId: me!.id });

  for (const [type, key, body] of [
    ["model", closed.slug, "This profile is not open to claims, or it belongs to a verified account."],
    ["model", archived.slug, "This profile is archived, so it cannot be claimed."],
    ["brand", privateBrand.userId, "This profile is not open to claims, or it belongs to a verified account."],
    ["agency", unlisted.slug, "This profile is not open to claims, or it belongs to a verified account."],
    ["model", own.slug, "You already own this profile."],
  ] as const) {
    const response = await page.goto(`/app/claims/new?type=${type}&key=${key}`);
    expect(response!.status(), `${type} ${key}`).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "This profile cannot be claimed" })).toBeVisible();
    await expect(page.getByText(body, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send claim" })).toHaveCount(0);
    await expect(page.getByLabel("How are you connected to this profile?")).toHaveCount(0);
  }

  await page.goto(`/app/models/${own.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: own.name })).toBeVisible();
  await expect(page.getByRole("link", { name: "Claim this profile", exact: true })).toHaveCount(0);

  await page.goto(`/app/agencies/${unlisted.slug}`);
  await expect(page.getByRole("heading", { name: "This page is not here" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Claim this profile", exact: true })).toHaveCount(0);
  await page.goto(`/app/brands/${privateBrand.userId}`);
  await expect(page.getByRole("heading", { name: "This page is not here" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Claim this profile", exact: true })).toHaveCount(0);

  const visitor = await (await newVisitor(browser)).newPage();
  expect((await visitor.goto(`/agencies/${unlisted.slug}`))!.status()).toBe(404);
  expect((await visitor.goto(`/brands/${privateBrand.userId}`))!.status()).toBe(404);
  await page.goto("/app/claims/new?type=model&key=not-a-real-key");
  await expect(page.getByRole("heading", { name: "This page is not here" })).toBeVisible();
  await page.goto("/app/claims/new?type=unknown&key=anything");
  await expect(page.getByRole("heading", { name: "This page is not here" })).toBeVisible();
});

test("admin reviews profile claims with evidence, approve and reject decisions, while preserving agency claims", async ({ browser }) => {
  test.setTimeout(240_000);
  const claimantEmail = newEmail("review-claimant");
  const claimantPage = await (await newVisitor(browser)).newPage();
  await register(claimantPage, claimantEmail, "Synthetic Review Claimant");
  const [claimant] = await sql<{ id: string }[]>`select id from users where email = ${claimantEmail}`;

  const model = await claimableModel();
  const archivedTarget = await claimableModel();
  const brand = await claimableBrand();
  const agency = await sampleAgency("mother", `Synthetic Agency Claim ${suffix()}`);
  const agencyClaimant = await person("agency-claimant");
  await sql`insert into agency_claims (agency_id, user_id, position, statement)
    values (${agency.id}, ${agencyClaimant.id}, 'Director', 'Synthetic agency claim for the preserved agency queue.')`;

  const statementA = "I am the person on this model profile and can prove my identity.";
  const statementB = "I represent this brand and can confirm the listed details.";
  const statementC = "I am the model on this profile, submitted before it was archived.";
  const claimA = await submitClaimApi(claimantPage, "model", model.id, statementA, "identity-proof.pdf");
  const claimB = await submitClaimApi(claimantPage, "brand", brand.userId, statementB, "brand-proof.pdf");
  await submitClaimApi(claimantPage, "model", archivedTarget.id, statementC, "archived-proof.pdf");
  await sql`update model_profiles set archived_at = now() where id = ${archivedTarget.id}`;

  const admin = await (await newVisitor(browser)).newPage();
  const staffEmail = newEmail("claims-admin");
  await register(admin, staffEmail, "Synthetic Claims Reviewer");
  await grantStaff(staffEmail, "verification_reviewer");
  await turnOnTwoFactor(admin);
  await admin.goto("/admin/claims");
  await expect(admin.getByRole("heading", { level: 1, name: "Claims" })).toBeVisible();
  await expect(admin.getByRole("heading", { level: 2, name: "Profile claims" })).toBeVisible();
  await expect(admin.getByRole("heading", { level: 2, name: "Agency claims" })).toBeVisible();

  const agencyPanel = panelFor(admin, agency.name);
  await expect(agencyPanel).toBeVisible();
  await expect(agencyPanel.getByRole("link", { name: new RegExp(agency.name) })).toHaveAttribute("href", `/admin/agencies/${agency.id}`);
  await expect(agencyPanel.getByRole("button", { name: "Approve claim", exact: true })).toBeVisible();

  const modelPanel = panelFor(admin, model.name);
  await expect(modelPanel).toBeVisible();
  await expect(modelPanel.getByText("Synthetic Review Claimant", { exact: false })).toBeVisible();
  await expect(modelPanel.getByText(claimantEmail, { exact: false })).toBeVisible();
  await expect(modelPanel.getByText("Model profile", { exact: true })).toBeVisible();
  await expect(modelPanel.getByText(statementA, { exact: true })).toBeVisible();
  await expect(modelPanel.getByRole("link", { name: model.name })).toHaveAttribute("href", `/models/${model.slug}`);

  const linkResponsePromise = admin.waitForResponse((response) =>
    /\/api\/v1\/files\/[0-9a-f-]+\/link$/.test(new URL(response.url()).pathname),
  );
  const popupPromise = admin.waitForEvent("popup").catch(() => null);
  await modelPanel.getByRole("button", { name: /identity-proof\.pdf/ }).click();
  const linkResponse = await linkResponsePromise;
  expect(linkResponse.status()).toBe(200);
  const linkData = await linkResponse.json() as { data: { url: string } };
  const evidenceResponse = await admin.request.get(new URL(linkData.data.url, admin.url()).toString());
  expect(evidenceResponse.status()).toBe(200);
  expect(evidenceResponse.headers()["content-type"]).toBe("application/pdf");
  expect(await evidenceResponse.text()).toContain("%PDF-");
  await popupPromise.then((popup) => popup?.close()).catch(() => {});

  const archivedPanel = panelFor(admin, archivedTarget.name);
  await expect(archivedPanel).toBeVisible();
  await expect(archivedPanel.getByText("This profile is no longer claimable. Restore it and make it claimable before approving.", { exact: true })).toBeVisible();
  await expect(archivedPanel.getByRole("button", { name: "Approve claim", exact: true })).toHaveCount(0);
  await expect(archivedPanel.getByRole("button", { name: "Reject claim", exact: true })).toBeVisible();

  await modelPanel.getByRole("button", { name: "Approve claim", exact: true }).click();
  await expect(modelPanel).toHaveCount(0);

  const brandPanel = panelFor(admin, brand.name);
  await expect(brandPanel).toBeVisible();
  await brandPanel.getByRole("button", { name: "Reject claim", exact: true }).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Reject this profile claim?" })).toBeVisible();
  await dialog.getByRole("button", { name: "Reject claim", exact: true }).click();
  await expect(dialog.getByText("Enter an answer.", { exact: true })).toBeVisible();
  const rejectReason = "The evidence does not match the brand profile.";
  await dialog.getByLabel("Reason").fill(rejectReason);
  await dialog.getByRole("button", { name: "Reject claim", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(brandPanel).toHaveCount(0);

  await admin.goto("/admin/claims?status=all&targetType=model");
  const approvedPanel = panelFor(admin, model.name);
  await expect(approvedPanel).toBeVisible();
  await expect(approvedPanel.getByText("Approved", { exact: true })).toBeVisible();

  await admin.goto("/admin/claims?status=all&targetType=brand");
  const rejectedPanel = panelFor(admin, brand.name);
  await expect(rejectedPanel).toBeVisible();
  await expect(rejectedPanel.getByText("Rejected", { exact: true })).toBeVisible();
  await expect(rejectedPanel.getByText(rejectReason, { exact: true })).toBeVisible();

  const [afterModel] = await sql<{ user_id: string; slug: string; claimable: boolean; visibility: string }[]>`
    select user_id, slug, claimable, visibility from model_profiles where id = ${model.id}`;
  expect(afterModel).toEqual({ user_id: claimant!.id, slug: model.slug, claimable: false, visibility: "members" });
  const roles = await sql<{ role: string }[]>`select role from user_roles where user_id = ${claimant!.id}`;
  expect(roles.map((row) => row.role)).toContain("freelance_model");
  const [claimRow] = await sql<{ status: string; decided_by: string | null; decided_at: Date | null }[]>`
    select status, decided_by, decided_at from profile_claims where id = ${claimA.id}`;
  expect(claimRow).toMatchObject({ status: "verified" });
  expect(claimRow!.decided_by).not.toBeNull();
  expect(claimRow!.decided_at).toBeInstanceOf(Date);
  const [rejectedRow] = await sql<{ status: string; reason: string | null }[]>`
    select status, reason from profile_claims where id = ${claimB.id}`;
  expect(rejectedRow).toEqual({ status: "rejected", reason: rejectReason });
  const brandRows = await sql<{ user_id: string; archived_at: Date | null }[]>`
    select user_id, archived_at from brand_client_profiles where user_id = ${brand.userId}`;
  expect(brandRows).toEqual([{ user_id: brand.userId, archived_at: null }]);
  const notices = await sql<{ type: string }[]>`select type from notifications where user_id = ${claimant!.id}`;
  expect(notices.map((row) => row.type)).toEqual(expect.arrayContaining(["profile_claim_approved", "profile_claim_rejected"]));

  await claimantPage.goto("/app/claims");
  await expect(claimantPage.getByRole("heading", { level: 1, name: "Profile claims" })).toBeVisible();
  const approvedClaimPanel = panelFor(claimantPage, model.name);
  await expect(approvedClaimPanel).toBeVisible();
  await expect(approvedClaimPanel.getByText("Approved", { exact: true })).toBeVisible();
  await expect(approvedClaimPanel.getByRole("link", { name: "Edit profile" })).toHaveAttribute("href", "/app/profile");
  await expect(approvedClaimPanel.getByRole("link", { name: model.name })).toHaveAttribute("href", `/models/${model.slug}`);
  const rejectedClaimPanel = panelFor(claimantPage, brand.name);
  await expect(rejectedClaimPanel).toBeVisible();
  await expect(rejectedClaimPanel.getByText("Rejected", { exact: true })).toBeVisible();
  await expect(rejectedClaimPanel.getByText(rejectReason, { exact: true })).toBeVisible();

  await claimantPage.goto("/app/profile");
  await expect(claimantPage.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
  await expect(claimantPage.getByLabel("Professional name")).toHaveValue(model.name);

  await sql`insert into memberships (user_id, product, status) values (${claimant!.id}, 'freelance_model', 'active')
    on conflict (user_id, product) do update set status = 'active'`;
  await claimantPage.goto(`/app/models/${model.slug}`);
  await expect(claimantPage.getByRole("heading", { level: 1, name: model.name })).toBeVisible();
  await expect(claimantPage.getByRole("link", { name: "Claim this profile", exact: true })).toHaveCount(0);
});

test("claims staff cannot decide their own claim and see the conflict message", async ({ browser }) => {
  test.setTimeout(180_000);
  const staffEmail = newEmail("claims-conflict");
  const staff = await (await newVisitor(browser)).newPage();
  await register(staff, staffEmail, "Synthetic Claims Staff");
  await grantStaff(staffEmail, "verification_reviewer");
  await turnOnTwoFactor(staff);
  const target = await claimableModel();
  const claim = await submitClaimApi(staff, "model", target.id, "I am submitting a claim on a profile while on claims staff.", "self-proof.pdf");

  await staff.goto("/admin/claims");
  const panel = panelFor(staff, target.name);
  await expect(panel).toBeVisible();
  await expect(panel.getByText("This is your own claim, so another claims reviewer has to decide it.", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Approve claim", exact: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Reject claim", exact: true })).toHaveCount(0);

  const decision = await staff.evaluate(async (id) => {
    const response = await fetch(`/api/v1/admin/profile-claims/${id}/decide`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approve: true }),
    });
    return { status: response.status, payload: await response.json() };
  }, claim.id);
  expect(decision.status).toBeGreaterThanOrEqual(400);
  expect(decision.payload.error.code).toBe("conflict_of_interest");
});

test("claim CTA, claim pages and admin profile claims are accessible and fit a phone", async ({ browser }) => {
  test.setTimeout(240_000);
  const target = await claimableModel();
  const pendingTarget = await claimableModel();

  const publicPage = await (await newVisitor(browser, phone)).newPage();
  await publicPage.goto(`/models/${target.slug}`);
  await expect(publicPage.getByRole("link", { name: "Claim this profile", exact: true })).toBeVisible();
  await accessible(publicPage);
  await fitsWidth(publicPage);

  const email = newEmail("phone-claim");
  const member = await (await newVisitor(browser, phone)).newPage();
  await register(member, email, "Synthetic Phone Claimant");
  await grantRole(email, "represented_model");
  const [user] = await sql<{ id: string }[]>`select id from users where email = ${email}`;
  await sql`insert into profile_claims (claimant_id, target_type, target_id, statement)
    values (${user!.id}, 'model', ${pendingTarget.id}, 'I am the model shown on this profile and can prove it.')`;

  await member.goto(`/app/claims/new?type=model&key=${target.slug}`);
  await expect(member.getByRole("heading", { level: 1, name: "Claim this profile" })).toBeVisible();
  await accessible(member);
  await fitsWidth(member);

  await member.goto("/app/claims");
  await expect(panelFor(member, pendingTarget.name)).toBeVisible();
  await accessible(member);
  await fitsWidth(member);

  const staffEmail = newEmail("phone-claims-staff");
  const admin = await (await newVisitor(browser)).newPage();
  await register(admin, staffEmail, "Synthetic Phone Claims Reviewer");
  await grantStaff(staffEmail, "verification_reviewer");
  await turnOnTwoFactor(admin);
  await admin.setViewportSize(phone.viewport);
  await admin.goto("/admin/claims");
  await expect(panelFor(admin, pendingTarget.name)).toBeVisible();
  await accessible(admin);
  await fitsWidth(admin);
});

test("photographer and brand owners edit their profiles and toggle visibility on /app/profile", async ({ browser }) => {
  test.setTimeout(240_000);
  const photographerEmail = newEmail("self-photographer");
  const photographerPage = await (await newVisitor(browser)).newPage();
  await register(photographerPage, photographerEmail, "Synthetic Photographer Owner");
  await grantRole(photographerEmail, "photographer");
  const photographer = await samplePhotographerProfile(photographerEmail);

  await photographerPage.goto("/app/profile");
  await expect(photographerPage.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
  await expect(photographerPage.locator("aside").getByRole("link", { name: "My profile", exact: true })).toHaveAttribute("href", "/app/profile");
  const photographerPanel = panelFor(photographerPage, "Photographer profile");
  await expect(photographerPanel).toBeVisible();
  await expect(photographerPanel.getByLabel("Professional name")).toHaveValue(photographer.name);
  await photographerPanel.getByLabel("Professional name").fill("Edited Photographer Name");
  await photographerPanel.getByLabel("Country").selectOption("DE");
  await photographerPanel.getByLabel("City").fill("Berlin");
  await photographerPanel.getByLabel("Portfolio website").fill("https://edited-photographer.example.test");
  await photographerPanel.getByLabel("Profile photo").setInputFiles({ name: "portrait.png", mimeType: "image/png", buffer: PNG });
  await expect(photographerPanel.getByRole("button", { name: "Remove portrait.png" })).toBeVisible();
  await photographerPanel.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(photographerPanel.getByText("Profile saved", { exact: true })).toBeVisible();
  const [photographerRow] = await sql<{
    professional_name: string; country: string; city: string | null; portfolio_url: string; profile_image_file_id: string | null; visibility: string;
  }[]>`select professional_name, country, city, portfolio_url, profile_image_file_id, visibility from photographer_profiles where user_id = ${photographer.userId}`;
  expect(photographerRow).toMatchObject({
    professional_name: "Edited Photographer Name", country: "DE", city: "Berlin",
    portfolio_url: "https://edited-photographer.example.test", visibility: "members",
  });
  expect(photographerRow!.profile_image_file_id).not.toBeNull();

  await photographerPanel.getByRole("button", { name: "Hide my profile: Photographer profile", exact: true }).click();
  await expect(photographerPanel.getByText("Your photographer profile is hidden from other members.", { exact: true })).toBeVisible();
  let [state] = await sql<{ visibility: string }[]>`select visibility from photographer_profiles where user_id = ${photographer.userId}`;
  expect(state!.visibility).toBe("private");
  await photographerPanel.getByRole("button", { name: "Show my profile: Photographer profile", exact: true }).click();
  await expect(photographerPanel.getByText("Your photographer profile is visible to approved agencies, photographers and brands.", { exact: true })).toBeVisible();
  [state] = await sql<{ visibility: string }[]>`select visibility from photographer_profiles where user_id = ${photographer.userId}`;
  expect(state!.visibility).toBe("members");

  const brandEmail = newEmail("self-brand");
  const brandPage = await (await newVisitor(browser)).newPage();
  await register(brandPage, brandEmail, "Synthetic Brand Owner");
  await grantRole(brandEmail, "brand_client");
  const brand = await sampleBrandProfile(brandEmail);

  await brandPage.goto("/app/profile");
  await expect(brandPage.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
  await expect(brandPage.locator("aside").getByRole("link", { name: "My profile", exact: true })).toBeVisible();
  const brandPanel = panelFor(brandPage, "Brand profile");
  await expect(brandPanel).toBeVisible();
  await expect(brandPanel.getByLabel("Company name")).toHaveValue(brand.name);
  await brandPanel.getByLabel("Company name").fill("Edited Brand Name");
  await brandPanel.getByLabel("Country").selectOption("ES");
  await brandPanel.getByLabel("Website").fill("https://edited-brand.example.test");
  await brandPanel.getByLabel("Representative").fill("Edited Representative");
  await brandPanel.getByLabel("Position").fill("Manager");
  await brandPanel.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(brandPanel.getByText("Profile saved", { exact: true })).toBeVisible();
  const [brandRow] = await sql<{
    company_name: string; country: string; website: string | null; representative_name: string; position: string; visibility: string;
  }[]>`select company_name, country, website, representative_name, position, visibility from brand_client_profiles where user_id = ${brand.userId}`;
  expect(brandRow).toEqual({
    company_name: "Edited Brand Name", country: "ES", website: "https://edited-brand.example.test",
    representative_name: "Edited Representative", position: "Manager", visibility: "members",
  });

  await brandPanel.getByRole("button", { name: "Hide my profile: Brand profile", exact: true }).click();
  await expect(brandPanel.getByText("Your brand profile is hidden from other members.", { exact: true })).toBeVisible();
  [state] = await sql<{ visibility: string }[]>`select visibility from brand_client_profiles where user_id = ${brand.userId}`;
  expect(state!.visibility).toBe("private");
  await brandPanel.getByRole("button", { name: "Show my profile: Brand profile", exact: true }).click();
  await expect(brandPanel.getByText("Your brand profile is visible to approved agencies, photographers and brands.", { exact: true })).toBeVisible();
  [state] = await sql<{ visibility: string }[]>`select visibility from brand_client_profiles where user_id = ${brand.userId}`;
  expect(state!.visibility).toBe("members");
});

test("the model profile panel still edits and toggles visibility on /app/profile", async ({ browser }) => {
  test.setTimeout(180_000);
  const email = newEmail("self-model");
  const page = await (await newVisitor(browser)).newPage();
  await register(page, email, "Synthetic Model Owner");
  await grantRole(email, "represented_model");
  const model = await sampleModelProfile(email);

  await page.goto("/app/profile");
  await expect(page.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
  await expect(page.getByLabel("Professional name")).toHaveValue(model.name);
  await page.getByLabel("Professional name").fill("Edited Model Name");
  await page.getByLabel("Professional experience").fill("Synthetic experience edited by an automated browser test.");
  await page.getByLabel("Portfolio website").fill("https://edited-model.example.test");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(page.getByText("Profile saved", { exact: true })).toBeVisible();
  const [row] = await sql<{ professional_name: string; experience: string; portfolio_url: string | null }[]>`
    select professional_name, experience, portfolio_url from model_profiles where id = ${model.id}`;
  expect(row).toMatchObject({ professional_name: "Edited Model Name", portfolio_url: "https://edited-model.example.test" });

  await page.getByRole("button", { name: "Hide my profile", exact: true }).click();
  await expect(page.getByText("Your profile is hidden from other members.", { exact: true })).toBeVisible();
  let [state] = await sql<{ visibility: string }[]>`select visibility from model_profiles where id = ${model.id}`;
  expect(state!.visibility).toBe("private");
  await page.getByRole("button", { name: "Show my profile", exact: true }).click();
  await expect(page.getByText("Your profile is visible to approved agencies, photographers and brands.", { exact: true })).toBeVisible();
  [state] = await sql<{ visibility: string }[]>`select visibility from model_profiles where id = ${model.id}`;
  expect(state!.visibility).toBe("members");
});

test("archived photographer and brand panels show a notice without forms, and /app/profile needs a profile", async ({ browser }) => {
  test.setTimeout(180_000);
  const plainPage = await (await newVisitor(browser)).newPage();
  await register(plainPage, newEmail("no-profile"), "Synthetic No Profile");
  await plainPage.goto("/app/profile");
  await expect(plainPage.getByRole("heading", { name: "This page is not here" })).toBeVisible();
  await expect(plainPage.locator("aside").getByRole("link", { name: "My profile", exact: true })).toHaveCount(0);

  const photographerEmail = newEmail("archived-self-photographer");
  const photographerPage = await (await newVisitor(browser)).newPage();
  await register(photographerPage, photographerEmail, "Synthetic Archived Photographer Owner");
  await grantRole(photographerEmail, "photographer");
  const photographer = await samplePhotographerProfile(photographerEmail);
  await sql`update photographer_profiles set archived_at = now() where user_id = ${photographer.userId}`;
  await photographerPage.goto("/app/profile");
  await expect(photographerPage.locator("aside").getByRole("link", { name: "My profile", exact: true })).toBeVisible();
  const photographerPanel = panelFor(photographerPage, "Photographer profile");
  await expect(photographerPanel).toBeVisible();
  await expect(photographerPanel.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(photographerPanel.getByRole("button", { name: "Save profile", exact: true })).toHaveCount(0);
  await expect(photographerPanel.getByRole("button", { name: /Hide my profile|Show my profile/ })).toHaveCount(0);

  const brandEmail = newEmail("archived-self-brand");
  const brandPage = await (await newVisitor(browser)).newPage();
  await register(brandPage, brandEmail, "Synthetic Archived Brand Owner");
  await grantRole(brandEmail, "brand_client");
  const brand = await sampleBrandProfile(brandEmail);
  await sql`update brand_client_profiles set archived_at = now() where user_id = ${brand.userId}`;
  await brandPage.goto("/app/profile");
  const brandPanel = panelFor(brandPage, "Brand profile");
  await expect(brandPanel).toBeVisible();
  await expect(brandPanel.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(brandPanel.getByRole("button", { name: "Save profile", exact: true })).toHaveCount(0);
  await expect(brandPanel.getByRole("button", { name: /Hide my profile|Show my profile/ })).toHaveCount(0);
});
