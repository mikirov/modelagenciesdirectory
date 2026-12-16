import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { MEMBER_ROLES } from "../../lib/domain/constants";
import {
  grantRole, sampleAgency, sampleBrandProfile, sampleModelProfile, samplePhotographerProfile, sampleRelationship, sql,
} from "./fixtures";
import { newEmail, newVisitor, register } from "./helpers";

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
  await sql`update photographer_profiles set city = ${city}, portfolio_url = ${portfolio} where user_id = ${photographer.userId}`;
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
