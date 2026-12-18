import { createCipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { SERVER_SECRETS } from "../../playwright.config";
import { AGENCY_DIMENSIONS, MEMBER_ROLES, MODEL_DIMENSIONS } from "../../lib/domain/constants";
import {
  grantRole, sampleAgency, sampleBrandProfile, sampleModelProfile, samplePhotographerProfile, sampleRelationship, sql,
} from "./fixtures";
import { newEmail, newVisitor, register } from "./helpers";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

function seal(key: Buffer, data: Buffer, context: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

async function imageFile(ownerId: string, purpose: "agency_logo" | "profile_image") {
  const storageKey = `${purpose}/e2e-${randomUUID()}`;
  const masterKey = Buffer.from(SERVER_SECRETS.FILE_ENCRYPTION_KEY, "base64");
  const fileKey = randomBytes(32);
  const full = path.resolve(".storage", storageKey);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, seal(fileKey, PNG, storageKey));
  const wrappedKey = seal(masterKey, fileKey, storageKey).toString("base64");
  const keyId = createHash("sha256").update(masterKey).digest("hex").slice(0, 12);
  const [row] = await sql`insert into files (owner_id, purpose, original_name, content_type, size, sha256, storage_key, key_id, wrapped_key)
    values (${ownerId}, ${purpose}, 'synthetic.png', 'image/png', ${PNG.length}, ${createHash("sha256").update(PNG).digest("hex")}, ${storageKey}, ${keyId}, ${wrappedKey}) returning id`;
  return (row as { id: string }).id;
}

async function person(label: string) {
  const id = randomUUID();
  const email = newEmail(label);
  await sql`insert into users (id, name, email, email_verified) values (${id}, ${`Synthetic ${label}`}, ${email}, true)`;
  return { id, email };
}

async function addPublishedReviews(target: { kind: "agency"; agencyId: string } | { kind: "model"; modelId: string }, titles: string[]) {
  for (const [index, title] of titles.entries()) {
    if (target.kind === "agency") {
      const reviewer = await person(`agency-reviewer-${index}`);
      const [relationship] = await sql`insert into professional_relationships (user_id, role, target_agency_id, kind, started_on, description, status)
        values (${reviewer.id}, 'represented_model', ${target.agencyId}, 'placement', '2026-01-01', 'Synthetic relationship for an automated test.', 'verified') returning id`;
      const [review] = await sql`insert into agency_reviews (reviewer_id, reviewer_role, agency_id, relationship_id, title, body, status, published_at)
        values (${reviewer.id}, 'represented_model', ${target.agencyId}, ${(relationship as { id: string }).id}, ${title}, 'Synthetic review body written by an automated test.', 'published', now()) returning id`;
      for (const dimension of AGENCY_DIMENSIONS) {
        await sql`insert into review_scores (agency_review_id, dimension, score) values (${(review as { id: string }).id}, ${dimension}, 4)`;
      }
    } else {
      const reviewer = await person(`model-reviewer-${index}`);
      const [relationship] = await sql`insert into professional_relationships (user_id, role, target_model_id, kind, started_on, description, status)
        values (${reviewer.id}, 'photographer', ${target.modelId}, 'photoshoot', '2026-01-01', 'Synthetic relationship for an automated test.', 'verified') returning id`;
      const [review] = await sql`insert into model_reviews (reviewer_id, reviewer_role, model_id, relationship_id, title, body, status, published_at)
        values (${reviewer.id}, 'photographer', ${target.modelId}, ${(relationship as { id: string }).id}, ${title}, 'Synthetic review body written by an automated test.', 'published', now()) returning id`;
      for (const dimension of MODEL_DIMENSIONS) {
        await sql`insert into review_scores (model_review_id, dimension, score) values (${(review as { id: string }).id}, ${dimension}, 4)`;
      }
    }
  }
}

test("archived profiles are omitted from member lists, while direct pages show an archived notice with reviews and reputation", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("archived-viewer");
  await register(page, email, "Synthetic Archived Viewer");
  await grantRole(email, "mother_agency");

  const agency = await sampleAgency("mother", `Archived Agency ${randomUUID().slice(0, 6)}`);
  await sql`update agency_profiles set archived_at = now() where id = ${agency.id}`;
  await addPublishedReviews({ kind: "agency", agencyId: agency.id }, ["Archived agency review one", "Archived agency review two", "Archived agency review three"]);

  const modelOwner = await person("archived-direct-model");
  const model = await sampleModelProfile(modelOwner.email);
  await sql`update model_profiles set archived_at = now() where id = ${model.id}`;
  await addPublishedReviews({ kind: "model", modelId: model.id }, ["Archived model review one", "Archived model review two", "Archived model review three"]);

  const photographerOwner = await person("archived-direct-photographer");
  const photographer = await samplePhotographerProfile(photographerOwner.email);
  await grantRole(photographerOwner.email, "photographer");
  await sql`update photographer_profiles set archived_at = now() where user_id = ${photographer.userId}`;

  const brandOwner = await person("archived-direct-brand");
  const brand = await sampleBrandProfile(brandOwner.email);
  await grantRole(brandOwner.email, "brand_client");
  await sql`update brand_client_profiles set archived_at = now() where user_id = ${brand.userId}`;

  const privateBrandOwner = await person("private-member-brand");
  const privateBrand = await sampleBrandProfile(privateBrandOwner.email);
  await grantRole(privateBrandOwner.email, "brand_client");
  await sql`update brand_client_profiles set visibility = 'private' where user_id = ${privateBrand.userId}`;

  for (const [path, query, status, href] of [
    ["/app/agencies", agency.name, "No agencies", `/app/agencies/${agency.slug}`],
    ["/app/models", model.name, "No profiles", `/app/models/${model.slug}`],
    ["/app/photographers", photographer.name, "No photographers", `/app/photographers/${photographer.userId}`],
    ["/app/brands", brand.name, "No brands", `/app/brands/${brand.userId}`],
    ["/app/brands", privateBrand.name, "No brands", `/app/brands/${privateBrand.userId}`],
  ] as const) {
    await page.goto(`${path}?q=${encodeURIComponent(query)}`);
    await expect(page.locator('main p[role="status"]')).toHaveText(status);
    await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
  }

  const agencyPage = await page.goto(`/app/agencies/${agency.slug}`);
  expect(agencyPage!.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(agency.name);
  await expect(page.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(page.getByText("Archived agency review one", { exact: true })).toBeVisible();
  await expect(page.getByText("3 published reviews", { exact: true }).first()).toBeVisible();

  const modelPage = await page.goto(`/app/models/${model.slug}`);
  expect(modelPage!.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(model.name);
  await expect(page.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(page.getByText("Archived model review one", { exact: true })).toBeVisible();
  await expect(page.getByText("3 published reviews", { exact: true }).first()).toBeVisible();

  const photographerPage = await page.goto(`/app/photographers/${photographer.userId}`);
  expect(photographerPage!.status()).toBe(200);
  await expect(page.getByText("Archived profile", { exact: true })).toBeVisible();

  const brandPage = await page.goto(`/app/brands/${brand.userId}`);
  expect(brandPage!.status()).toBe(200);
  await expect(page.getByText("Archived profile", { exact: true })).toBeVisible();

  await page.goto(`/app/brands/${privateBrand.userId}`);
  await expect(page.getByRole("heading", { name: "This page is not here" })).toBeVisible();
  await expect(page.getByText(privateBrand.name)).toHaveCount(0);
});

test("archived own profile, organisation and photo settings pages show the archived notice without edit forms", async ({ browser }) => {
  test.setTimeout(120_000);
  const modelPage = await (await newVisitor(browser)).newPage();
  const modelEmail = newEmail("archived-owner-model");
  await register(modelPage, modelEmail, "Synthetic Archived Model");
  await grantRole(modelEmail, "represented_model");
  const [modelOwner] = await sql<{ id: string }[]>`select id from users where email = ${modelEmail}`;
  const modelSlug = `archived-own-model-${randomUUID().slice(0, 6)}`;
  const [modelProfile] = await sql<{ id: string }[]>`insert into model_profiles (user_id, slug, professional_name, country, city, visibility, archived_at, synthetic)
    values (${modelOwner!.id}, ${modelSlug}, 'Archived Own Model', 'FR', 'Paris', 'members', now(), true) returning id`;
  await sql`insert into model_private (model_profile_id, date_of_birth) values (${modelProfile!.id}, '1990-01-01')`;
  await modelPage.goto("/app/profile");
  await expect(modelPage.getByRole("heading", { level: 1 })).toHaveText("My profile");
  await expect(modelPage.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(modelPage.getByRole("button", { name: "Save profile", exact: true })).toHaveCount(0);

  const organisationPage = await (await newVisitor(browser)).newPage();
  const agencyEmail = newEmail("archived-owner-agency");
  await register(organisationPage, agencyEmail, "Synthetic Archived Agency");
  await grantRole(agencyEmail, "mother_agency");
  const [agencyOwner] = await sql<{ id: string }[]>`select id from users where email = ${agencyEmail}`;
  const agencySlug = `archived-own-agency-${randomUUID().slice(0, 6)}`;
  const [agency] = await sql<{ id: string }[]>`insert into agency_profiles (slug, name, kind, country, city, description, markets, listed, synthetic, archived_at)
    values (${agencySlug}, 'Archived Own Agency', 'mother', 'IT', 'Milan', '', '{}', true, true, now()) returning id`;
  await sql`insert into agency_representatives (agency_id, user_id, position) values (${agency!.id}, ${agencyOwner!.id}, 'Director')`;
  await organisationPage.goto("/app/organisation");
  await expect(organisationPage.getByRole("heading", { level: 1 })).toHaveText("My agency");
  await expect(organisationPage.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(organisationPage.getByRole("button", { name: "Save changes", exact: true })).toHaveCount(0);

  const settingsPage = await (await newVisitor(browser)).newPage();
  const photoEmail = newEmail("archived-owner-photo");
  await register(settingsPage, photoEmail, "Synthetic Archived Photographer");
  await grantRole(photoEmail, "photographer");
  const [photoOwner] = await sql<{ id: string }[]>`select id from users where email = ${photoEmail}`;
  await sql`insert into photographer_profiles (user_id, professional_name, country, city, portfolio_url, archived_at)
    values (${photoOwner!.id}, 'Archived Own Photographer', 'FR', 'Paris', 'https://portfolio.example.test', now())`;
  await settingsPage.goto("/app/settings");
  await expect(settingsPage.getByText("Archived profile", { exact: true })).toBeVisible();
  await expect(settingsPage.getByRole("button", { name: "Save photo", exact: true })).toHaveCount(0);
});

test("a member of every role can open every member list and detail page and sees the brands menu item", async ({ browser }) => {
  test.setTimeout(300_000);
  const agency = await sampleAgency("mother", `Synthetic Agency ${randomUUID().slice(0, 6)}`);
  const model = await sampleModelProfile((await person("model")).email);
  const photographerOwner = await person("photographer");
  const photographer = await samplePhotographerProfile(photographerOwner.email);
  await grantRole(photographerOwner.email, "photographer");
  const brandOwner = await person("brand");
  const brand = await sampleBrandProfile(brandOwner.email);
  await grantRole(brandOwner.email, "brand_client");

  const paths = [
    "/app/agencies",
    "/app/models",
    "/app/photographers",
    "/app/brands",
    `/app/agencies/${agency.slug}`,
    `/app/models/${model.slug}`,
    `/app/photographers/${photographer.userId}`,
    `/app/brands/${brand.userId}`,
  ];

  for (const role of MEMBER_ROLES) {
    const email = newEmail(`role-${role}`);
    const page = await (await newVisitor(browser)).newPage();
    await register(page, email, `Synthetic ${role}`);
    await grantRole(email, role);

    for (const path of paths) {
      const response = await page.goto(path);
      expect(response?.status(), `${role} ${path}`).toBe(200);
      await expect(page, `${role} ${path}`).toHaveURL((url) => url.pathname === path);
    }

    const menu = page.getByRole("navigation", { name: "Member" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("link", { name: "Brands", exact: true }), `${role} brands menu`).toHaveAttribute("href", "/app/brands");
    await page.context().close();
  }
});

test("an approved unpaid member is sent to membership from gated lists while the public summary stays readable", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("unpaid-member");
  await register(page, email, "Synthetic Unpaid Member");
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'represented_model', 'browser test' from users where email = ${email}`;
  const model = await sampleModelProfile((await person("unpaid-listed-model")).email);

  for (const path of ["/app/agencies", "/app/models", "/app/photographers", "/app/brands"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL((url) => url.pathname === "/app/membership");
  }

  const summary = await page.goto(`/models/${model.slug}`);
  expect(summary?.status(), "public summary").toBe(200);
  await expect(page).toHaveURL((url) => url.pathname === `/models/${model.slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(model.name);
  await expect(page.getByText("Full profile for members", { exact: true })).toBeVisible();
});

test("member detail pages show gated fields, link back to lists and are linked from the lists", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("detail-viewer");
  await register(page, email, "Synthetic Detail Viewer");
  await grantRole(email, "mother_agency");

  const model = await sampleModelProfile((await person("relationship-model")).email);

  const photographerOwner = await person("detail-photographer");
  const photographer = await samplePhotographerProfile(photographerOwner.email);
  await grantRole(photographerOwner.email, "photographer");
  const city = `City ${randomUUID().slice(0, 6)}`;
  const portfolio = `https://portfolio-${randomUUID().slice(0, 6)}.example.test`;
  const photographerImage = await imageFile(photographerOwner.id, "profile_image");
  await sql`update photographer_profiles set city = ${city}, portfolio_url = ${portfolio}, profile_image_file_id = ${photographerImage} where user_id = ${photographer.userId}`;
  await sampleRelationship(photographerOwner.email, model.id, "verified");

  const brandOwner = await person("detail-brand");
  const website = `https://website-${randomUUID().slice(0, 6)}.example.test`;
  const representativeName = `Representative ${randomUUID().slice(0, 6)}`;
  const position = `Position ${randomUUID().slice(0, 6)}`;
  const brand = await sampleBrandProfile(brandOwner.email, { website, representativeName, position });
  await grantRole(brandOwner.email, "brand_client");

  await page.goto(`/app/brands/${brand.userId}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(brand.name);
  await expect(page.getByText(representativeName, { exact: true })).toBeVisible();
  await expect(page.getByText(position, { exact: true })).toBeVisible();
  const websiteLink = page.getByRole("link", { name: new URL(website).hostname });
  await expect(websiteLink).toHaveAttribute("href", website);
  await expect(page.getByRole("link", { name: "Back to brands" })).toHaveAttribute("href", "/app/brands");

  await page.goto(`/app/photographers/${photographer.userId}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(photographer.name);
  const photo = page.getByRole("img", { name: `Portrait of ${photographer.name}` });
  await expect(photo).toBeVisible();
  await expect(photo).toHaveAttribute("src", `/api/media/${photographerImage}`);
  await expect(page.getByText(city, { exact: false }).first()).toBeVisible();
  await expect(page.getByText("Verified relationship", { exact: true })).toBeVisible();
  const portfolioLink = page.getByRole("link", { name: new URL(portfolio).hostname });
  await expect(portfolioLink).toHaveAttribute("href", portfolio);
  await expect(page.getByRole("link", { name: "Back to photographers" })).toHaveAttribute("href", "/app/photographers");

  await page.goto(`/app/brands?q=${encodeURIComponent(brand.name)}`);
  await expect(page.getByRole("link", { name: brand.name, exact: true })).toHaveAttribute("href", `/app/brands/${brand.userId}`);
  await page.goto(`/app/photographers?q=${encodeURIComponent(photographer.name)}`);
  await expect(page.getByRole("link", { name: photographer.name, exact: true })).toHaveAttribute("href", `/app/photographers/${photographer.userId}`);
});
