import { createCipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { SERVER_SECRETS } from "../../playwright.config";
import { MEMBER_ROLES } from "../../lib/domain/constants";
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

test("a member of every role can open every member list and detail page and sees the brands menu item", async ({ browser }) => {
  test.setTimeout(300_000);
  const agency = await sampleAgency("local", `Synthetic Agency ${randomUUID().slice(0, 6)}`);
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
  await grantRole(email, "local_agency");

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
