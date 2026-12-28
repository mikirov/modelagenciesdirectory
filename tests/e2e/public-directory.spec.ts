import { createCipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { SERVER_SECRETS } from "../../playwright.config";
import { countryName } from "../../lib/domain/countries";
import {
  grantRole, sampleAgency, sampleBrandProfile, sampleModelProfile, samplePhotographerProfile, sql,
} from "./fixtures";
import { newEmail, newVisitor, register } from "./helpers";
import { onStaging } from "../staging/target";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

function seal(key: Buffer, data: Buffer, context: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

async function person(label: string) {
  const id = randomUUID();
  const email = newEmail(label);
  await sql`insert into users (id, name, email, email_verified) values (${id}, ${`Synthetic ${label}`}, ${email}, true)`;
  return { id, email };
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

const mark = (label: string) => `SECRET-${label}-${randomUUID().slice(0, 8)}`;

let visible: Array<{ path: string; href: string; name: string; country: string; imageId: string }>;
let gated: string[];
let agencyCity: string;
let hidden: Array<{ path: string; name: string; href: string; emptyTitle: string }>;
let archived: Array<{ path: string; href: string; name: string; imageId: string }>;
let privateBrand: { href: string; name: string; imageId: string };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const agencyOwner = await person("agency-owner");
  const agencyName = `Synthetic Agency ${randomUUID().slice(0, 6)}`;
  const agency = await sampleAgency("mother", agencyName);
  const agencyImage = await imageFile(agencyOwner.id, "agency_logo");
  agencyCity = `Synthetic City ${randomUUID().slice(0, 8)}`;
  const agencyDescription = mark("DESCRIPTION-AGENCY");
  await sql`update agency_profiles set logo_file_id = ${agencyImage}, city = ${agencyCity}, description = ${agencyDescription}, country = 'IT' where id = ${agency.id}`;

  const modelOwner = await person("model");
  const modelImage = await imageFile(modelOwner.id, "profile_image");
  const modelCity = mark("CITY-MODEL");
  const modelBio = mark("BIO-MODEL");
  const model = await sampleModelProfile(modelOwner.email);
  await sql`update model_profiles set profile_image_file_id = ${modelImage}, city = ${modelCity}, bio = ${modelBio} where id = ${model.id}`;

  const photographerOwner = await person("photographer");
  const photographerImage = await imageFile(photographerOwner.id, "profile_image");
  const photographer = await samplePhotographerProfile(photographerOwner.email);
  await grantRole(photographerOwner.email, "photographer");
  const portfolio = `https://${mark("PORTFOLIO")}.example.test`;
  const photographerCity = mark("CITY-PHOTOGRAPHER");
  await sql`update photographer_profiles set profile_image_file_id = ${photographerImage}, portfolio_url = ${portfolio}, city = ${photographerCity} where user_id = ${photographer.userId}`;

  const brandOwner = await person("brand");
  const brandImage = await imageFile(brandOwner.id, "profile_image");
  const website = `https://${mark("WEBSITE")}.example.test`;
  const representative = mark("REPRESENTATIVE");
  const position = mark("POSITION");
  const brand = await sampleBrandProfile(brandOwner.email, { country: "DE", website, representativeName: representative, position });
  await grantRole(brandOwner.email, "brand_client");
  await sql`update brand_client_profiles set profile_image_file_id = ${brandImage} where user_id = ${brand.userId}`;

  visible = [
    { path: "/agencies", href: `/agencies/${agency.slug}`, name: agency.name, country: "IT", imageId: agencyImage },
    { path: "/models", href: `/models/${model.slug}`, name: model.name, country: "FR", imageId: modelImage },
    { path: "/photographers", href: `/photographers/${photographer.userId}`, name: photographer.name, country: "FR", imageId: photographerImage },
    { path: "/brands", href: `/brands/${brand.userId}`, name: brand.name, country: "DE", imageId: brandImage },
  ];
  gated = [agencyDescription, modelCity, modelBio, portfolio, photographerCity, website, representative, position];

  const privateOwner = await person("private-model");
  const privateModel = await sampleModelProfile(privateOwner.email, { visibility: "private" });
  const minorOwner = await person("minor-model");
  const minorModel = await sampleModelProfile(minorOwner.email, { dateOfBirth: `${new Date().getUTCFullYear() - 12}-01-01` });
  const suspendedOwner = await person("suspended-model");
  const suspendedModel = await sampleModelProfile(suspendedOwner.email);
  await sql`update users set suspended_at = now() where id = ${suspendedOwner.id}`;
  const rolelessOwner = await person("roleless-model");
  const rolelessModel = await sampleModelProfile(rolelessOwner.email, { withRole: false });
  const rolelessBrandOwner = await person("roleless-brand");
  const rolelessBrand = await sampleBrandProfile(rolelessBrandOwner.email);

  const privateBrandOwner = await person("private-brand");
  const privateBrandProfile = await sampleBrandProfile(privateBrandOwner.email);
  await grantRole(privateBrandOwner.email, "brand_client");
  const privateBrandImage = await imageFile(privateBrandOwner.id, "profile_image");
  await sql`update brand_client_profiles set visibility = 'private', profile_image_file_id = ${privateBrandImage} where user_id = ${privateBrandProfile.userId}`;
  privateBrand = { href: `/brands/${privateBrandProfile.userId}`, name: privateBrandProfile.name, imageId: privateBrandImage };

  const archivedAgencyOwner = await person("archived-agency");
  const archivedAgency = await sampleAgency("mother", `Synthetic Archived Agency ${randomUUID().slice(0, 6)}`);
  const archivedAgencyImage = await imageFile(archivedAgencyOwner.id, "agency_logo");
  await sql`update agency_profiles set archived_at = now(), logo_file_id = ${archivedAgencyImage} where id = ${archivedAgency.id}`;

  const archivedModelOwner = await person("archived-model");
  const archivedModel = await sampleModelProfile(archivedModelOwner.email);
  const archivedModelImage = await imageFile(archivedModelOwner.id, "profile_image");
  await sql`update model_profiles set archived_at = now(), profile_image_file_id = ${archivedModelImage} where id = ${archivedModel.id}`;

  const archivedPhotographerOwner = await person("archived-photographer");
  const archivedPhotographer = await samplePhotographerProfile(archivedPhotographerOwner.email);
  await grantRole(archivedPhotographerOwner.email, "photographer");
  const archivedPhotographerImage = await imageFile(archivedPhotographerOwner.id, "profile_image");
  await sql`update photographer_profiles set archived_at = now(), profile_image_file_id = ${archivedPhotographerImage} where user_id = ${archivedPhotographer.userId}`;

  const archivedBrandOwner = await person("archived-brand");
  const archivedBrand = await sampleBrandProfile(archivedBrandOwner.email);
  await grantRole(archivedBrandOwner.email, "brand_client");
  const archivedBrandImage = await imageFile(archivedBrandOwner.id, "profile_image");
  await sql`update brand_client_profiles set archived_at = now(), profile_image_file_id = ${archivedBrandImage} where user_id = ${archivedBrand.userId}`;

  archived = [
    { path: "/agencies", href: `/agencies/${archivedAgency.slug}`, name: archivedAgency.name, imageId: archivedAgencyImage },
    { path: "/models", href: `/models/${archivedModel.slug}`, name: archivedModel.name, imageId: archivedModelImage },
    { path: "/photographers", href: `/photographers/${archivedPhotographer.userId}`, name: archivedPhotographer.name, imageId: archivedPhotographerImage },
    { path: "/brands", href: `/brands/${archivedBrand.userId}`, name: archivedBrand.name, imageId: archivedBrandImage },
  ];

  hidden = [
    { path: "/models", name: privateModel.name, href: `/models/${privateModel.slug}`, emptyTitle: "No model matches this search" },
    { path: "/models", name: minorModel.name, href: `/models/${minorModel.slug}`, emptyTitle: "No model matches this search" },
    { path: "/models", name: suspendedModel.name, href: `/models/${suspendedModel.slug}`, emptyTitle: "No model matches this search" },
    { path: "/models", name: rolelessModel.name, href: `/models/${rolelessModel.slug}`, emptyTitle: "No model matches this search" },
    { path: "/brands", name: rolelessBrand.name, href: `/brands/${rolelessBrand.userId}`, emptyTitle: "No brand matches this search" },
    { path: "/brands", name: privateBrandProfile.name, href: privateBrand.href, emptyTitle: "No brand matches this search" },
  ];
});

const CARD_KINDS = { "/agencies": "agency", "/models": "model", "/photographers": "photographer", "/brands": "brand" } as const;
const cardPath = (directory: string, href: string) => `/og/${CARD_KINDS[directory as keyof typeof CARD_KINDS]}/${href.split("/").pop()}`;

const TABS = [
  { label: "Agencies", path: "/agencies", heading: "Agency directory", metaTitle: "Model agency directory: search by name, city and country", emptyTitle: "No agency matches this search" },
  { label: "Models", path: "/models", heading: "Model directory", metaTitle: "Model directory: search models by name and country", emptyTitle: "No model matches this search" },
  { label: "Photographers", path: "/photographers", heading: "Photographer directory", metaTitle: "Photographer directory: search photographers by name and country", emptyTitle: "No photographer matches this search" },
  { label: "Brands", path: "/brands", heading: "Brand directory", metaTitle: "Brand directory: search brands and clients by name and country", emptyTitle: "No brand matches this search" },
];

async function expectSummaryCard(page: Page, item: { href: string; name: string; country: string; imageId: string }) {
  const card = page.locator(`a[href="${item.href}"]`);
  await expect(card).toBeVisible();
  await expect(card).toContainText(item.name);
  await expect(card).toContainText(countryName(item.country));
  const image = card.locator("img");
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute("src", `/api/media/${item.imageId}`);
  await expect(image).toHaveAttribute("alt", item.name);
  expect(await image.getAttribute("width")).toMatch(/^\d+$/);
  expect(await image.getAttribute("height")).toMatch(/^\d+$/);
}

test("the four public directory tabs render summary cards without gated details", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  for (const tab of TABS) {
    const response = await page.goto(tab.path);
    expect(response!.status(), tab.path).toBe(200);
    await expect(page).toHaveTitle(`${tab.metaTitle} | MAD.`);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(tab.heading);
    const share = await request.get(`/og/page/${tab.path.slice(1)}`);
    expect([share.status(), share.headers()["content-type"]], `${tab.path} share card`).toEqual([200, "image/png"]);
    for (const link of TABS) {
      const anchor = page.getByRole("link", { name: link.label, exact: true });
      await expect(anchor).toHaveAttribute("href", link.path);
      if (link.path === tab.path) await expect(anchor).toHaveAttribute("aria-current", "page");
      else await expect(anchor).not.toHaveAttribute("aria-current", "page");
    }
    await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Country")).toBeVisible();
    await expect(page.getByRole("button", { name: "Search", exact: true })).toBeVisible();

    const item = visible.find((entry) => entry.path === tab.path)!;
    const html = await (await request.get(`${tab.path}?q=${encodeURIComponent(item.name)}`)).text();
    expect(html).toContain(item.name);
    expect(html).toContain(`/api/media/${item.imageId}`);
    expect(html).toContain(countryName(item.country));
    if (tab.path === "/agencies") expect(html).toContain(agencyCity);
    for (const marker of gated) expect.soft(html, `${tab.path} leaked ${marker}`).not.toContain(marker);

    if (onStaging) continue;
    const image = await request.get(`/api/media/${item.imageId}`);
    expect([image.status(), image.headers()["content-type"]]).toEqual([200, "image/png"]);
  }
});

test("search by name and country filters each tab", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  for (const item of visible) {
    const tab = TABS.find((entry) => entry.path === item.path)!;
    await page.goto(`${item.path}?q=${encodeURIComponent(item.name)}`);
    await expectSummaryCard(page, item);
    await expect(page.getByRole("status")).toHaveText("1 result");

    // Staging holds other listings from the same country, so this one may be on a later page there.
    if (!onStaging) {
      await page.goto(`${item.path}?country=${item.country}`);
      await expectSummaryCard(page, item);
    }

    await page.goto(item.path);
    await page.getByLabel("Name", { exact: true }).fill(item.name);
    await page.getByLabel("Country").selectOption(item.country);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === item.path && url.searchParams.get("q") === item.name && url.searchParams.get("country") === item.country);
    await expect(page.getByRole("status")).toHaveText("1 result");
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(item.name);
    await expect(page.getByLabel("Country")).toHaveValue(item.country);
    await expectSummaryCard(page, item);

    const other = item.country === "FR" ? "IT" : "FR";
    await page.goto(`${item.path}?q=${encodeURIComponent(item.name)}&country=${other}`);
    await expect(page.getByRole("status")).toHaveText("No results");
    await expect(page.getByText(tab.emptyTitle)).toBeVisible();
    await expect(page.locator(`a[href="${item.href}"]`)).toHaveCount(0);
  }
});

test("hidden profiles never appear in public lists", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  for (const item of hidden) {
    await page.goto(`${item.path}?q=${encodeURIComponent(item.name)}`);
    await expect(page.getByRole("status")).toHaveText("No results");
    await expect(page.getByText(item.emptyTitle)).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(item.name) })).toHaveCount(0);
    await expect(page.locator(`a[href="${item.href}"]`)).toHaveCount(0);
  }
});

test("archived profiles never appear in public lists, but direct summaries say they are archived and keep their image", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  for (const item of archived) {
    await page.goto(`${item.path}?q=${encodeURIComponent(item.name)}`);
    await expect(page.getByRole("status")).toHaveText("No results");
    await expect(page.locator(`a[href="${item.href}"]`)).toHaveCount(0);
    const response = await page.goto(item.href);
    expect(response!.status(), item.href).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(item.name);
    await expect(page.getByText("Archived profile", { exact: true })).toBeVisible();
    const image = page.locator(`main img[src="/api/media/${item.imageId}"]`);
    await expect(image).toHaveCount(1);
    await expect(image).toBeVisible();
    const media = await request.get(`/api/media/${item.imageId}`);
    if (!onStaging) expect([media.status(), media.headers()["content-type"]], `${item.href} media`).toEqual([200, "image/png"]);
  }
});

test("private brand media is not public", async ({ request }) => {
  expect((await request.get(`/api/media/${privateBrand.imageId}`)).status()).toBe(404);
});

test("summary profiles show only public fields and a sign-in prompt", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  for (const item of visible) {
    const response = await page.goto(item.href);
    expect(response!.status(), item.href).toBe(200);
    const main = page.locator("main");
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(item.name);
    await expect(main.getByText(countryName(item.country), { exact: true })).toBeVisible();
    const image = main.locator(`img[src="/api/media/${item.imageId}"]`);
    await expect(image).toHaveCount(1);
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("alt", item.name);
    expect(await image.getAttribute("width")).toMatch(/^\d+$/);
    expect(await image.getAttribute("height")).toMatch(/^\d+$/);
    await expect(main.getByText("Full profile for members", { exact: true })).toBeVisible();
    const cta = main.getByRole("link", { name: "Sign in or apply", exact: true });
    await expect(cta).toHaveAttribute("href", `/auth?next=${encodeURIComponent(item.href)}`);
    await expect(main.getByRole("link", { name: "Back to the directory", exact: true })).toHaveAttribute("href", item.path);
    const html = await (await request.get(item.href)).text();
    expect(html).toContain(item.name);
    for (const marker of gated) expect.soft(html, `${item.href} leaked ${marker}`).not.toContain(marker);
  }
});

test("signed-in active members are redirected from summary profiles to the member page", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("model-member");
  await register(page, email);
  await grantRole(email, "freelance_model");
  const agency = visible.find((item) => item.path === "/agencies")!;
  await page.goto(agency.href);
  await expect(page).toHaveURL((url) => url.pathname === `/app${agency.href}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(agency.name);
});

test("signed-in accounts without active membership get the matching paywall next step", async ({ browser }) => {
  test.setTimeout(120_000);
  const item = visible.find((entry) => entry.path === "/models")!;

  const unpaid = await (await newVisitor(browser)).newPage();
  const unpaidEmail = newEmail("unpaid");
  await register(unpaid, unpaidEmail);
  await sql`insert into user_roles (user_id, role, granted_by) select id, 'freelance_model', 'browser test' from users where email = ${unpaidEmail}`;
  await unpaid.goto(item.href);
  await expect(unpaid.getByText("Full profile for members", { exact: true })).toBeVisible();
  await expect(unpaid.getByRole("link", { name: "View membership", exact: true })).toHaveAttribute("href", "/app/membership");

  const applicant = await (await newVisitor(browser)).newPage();
  const applicantEmail = newEmail("applicant");
  await register(applicant, applicantEmail);
  await sql`insert into applications (user_id, role, status) select id, 'freelance_model', 'submitted' from users where email = ${applicantEmail}`;
  await applicant.goto(item.href);
  await expect(applicant.getByRole("link", { name: "View application", exact: true })).toHaveAttribute("href", "/app/application");

  const fresh = await (await newVisitor(browser)).newPage();
  await register(fresh, newEmail("fresh"));
  await fresh.goto(item.href);
  await expect(fresh.getByRole("link", { name: "Apply for membership", exact: true })).toHaveAttribute("href", "/app/apply");
});

test("summary profile metadata is restricted, noindex and has a unique share card", async ({ browser, request, baseURL }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser, { javaScriptEnabled: false })).newPage();
  const seen = { title: new Set<string>(), description: new Set<string>(), image: new Set<string>() };
  for (const item of visible) {
    expect((await page.goto(item.href))!.status(), item.href).toBe(200);
    const facts = await page.evaluate(() => {
      const meta = (name: string) => document.querySelector(`meta[name="${name}"],meta[property="${name}"]`)?.getAttribute("content") ?? "";
      const typesOf = (value: unknown): string[] => {
        if (Array.isArray(value)) return value.flatMap(typesOf);
        if (!value || typeof value !== "object") return [];
        const node = value as Record<string, unknown>;
        const raw = node["@type"];
        const own = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];
        return [...own, ...(node["@graph"] ? typesOf(node["@graph"]) : [])];
      };
      const data = [...document.querySelectorAll('script[type="application/ld+json"]')].map((node) => JSON.parse(node.textContent ?? "{}") as Record<string, unknown>);
      return {
        title: document.title, description: meta("description"), canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? "",
        robots: meta("robots"), image: meta("og:image"), ogTitle: meta("og:title"), alt: meta("og:image:alt"), data,
        types: data.flatMap(typesOf),
      };
    });
    expect(facts.title.endsWith(" | MAD."), `${item.href} title suffix`).toBe(true);
    expect(facts.title.match(/MAD\./g), `${item.href} title brand count`).toHaveLength(1);
    expect(facts.title.length, `${item.href} title length`).toBeLessThanOrEqual(75);
    expect(facts.description.length, `${item.href} description length`).toBeGreaterThanOrEqual(71);
    expect(facts.description.length, `${item.href} description length`).toBeLessThanOrEqual(170);
    expect(facts.canonical, item.href).toBe(`${baseURL}${item.href}`);
    expect(facts.robots, item.href).toContain("noindex");
    expect(facts.robots, item.href).toContain("follow");
    expect(facts.ogTitle, item.href).toContain(item.name);
    expect(facts.image, item.href).toBe(`${baseURL}${cardPath(item.path, item.href)}`);
    expect(facts.alt, item.href).toContain(item.name);
    expect(facts.data.length, item.href).toBeGreaterThan(0);
    for (const data of facts.data) expect(data["@context"], item.href).toBe("https://schema.org");
    expect([...new Set(facts.types)].sort(), `${item.href} structured data types`).toEqual(["BreadcrumbList", "WebPage"]);
    for (const forbidden of ["Organization", "AggregateRating", "Review"]) {
      expect(facts.types, `${item.href} forbidden type ${forbidden}`).not.toContain(forbidden);
    }
    for (const [label, value, set] of [["title", facts.title, seen.title], ["description", facts.description, seen.description], ["image", facts.image, seen.image]] as const) {
      expect(set.has(value), `${item.href} duplicate ${label}`).toBe(false);
      set.add(value);
    }
    const card = await request.get(cardPath(item.path, item.href));
    expect([card.status(), card.headers()["content-type"]], `${item.href} share card`).toEqual([200, "image/png"]);
  }
  const placeCard = await request.get("/og/place/italy");
  expect([placeCard.status(), placeCard.headers()["content-type"]], "country share card").toEqual([200, "image/png"]);
  expect((await request.get("/og/place/italy/milan")).status(), "city share card").toBe(404);
});

test("hidden and unknown summary profiles return 404", async ({ request }) => {
  for (const item of hidden) {
    expect((await request.get(item.href)).status(), item.href).toBe(404);
    expect((await request.get(cardPath(item.path, item.href))).status(), `${item.href} share card`).toBe(404);
  }
  for (const path of ["/agencies/no-such-agency", "/models/no-such-model", `/photographers/${randomUUID()}`, `/brands/${randomUUID()}`, "/agencies/in/italy/milan", "/og/agency/nothing", "/og/model/nothing", `/og/photographer/${randomUUID()}`, `/og/brand/${randomUUID()}`]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});
