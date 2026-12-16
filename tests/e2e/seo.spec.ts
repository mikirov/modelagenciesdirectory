import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { POLICY_SLUGS } from "../../lib/domain/constants";
import { grantRole, sampleAgency, sampleBrandProfile, sampleModelProfile, samplePhotographerProfile, sql } from "./fixtures";
import { newEmail, newVisitor } from "./helpers";

async function person(label: string) {
  const id = randomUUID();
  const email = newEmail(label);
  await sql`insert into users (id, name, email, email_verified) values (${id}, ${`Synthetic ${label}`}, ${email}, true)`;
  return { id, email };
}

/** What a search engine and a link preview need from each public page, read from the HTML as it arrives. */
test("every public page has its title, description, address, share picture and structured data", async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const agency = await sampleAgency();
  const modelOwner = await person("model");
  const model = await sampleModelProfile(modelOwner.email);
  const photographerOwner = await person("photographer");
  await grantRole(photographerOwner.email, "photographer");
  const photographer = await samplePhotographerProfile(photographerOwner.email);
  const brandOwner = await person("brand");
  await grantRole(brandOwner.email, "brand_client");
  const brand = await sampleBrandProfile(brandOwner.email);
  const PAGES = [
    "/", "/apply", "/apply/freelance_model", "/apply/represented_model", "/apply/mother_agency", "/apply/local_agency", "/apply/photographer", "/apply/brand_client",
    "/agencies", "/models", "/photographers", "/brands", "/how-it-works", "/membership", "/trust", "/about", "/guides", "/withdraw", "/guides/how-to-check-a-modelling-agency",
    `/agencies/${agency.slug}`, `/models/${model.slug}`, `/photographers/${photographer.userId}`, `/brands/${brand.userId}`, "/agencies/in/italy",
    ...POLICY_SLUGS.map((slug) => `/legal/${slug}`),
  ];
  const context = await newVisitor(browser, { javaScriptEnabled: false });
  const page = await context.newPage();
  const seen = { title: new Map<string, string>(), description: new Map<string, string>(), image: new Map<string, string>() };
  for (const path of PAGES) {
    expect((await page.goto(path))!.status(), path).toBe(200);
    const facts = await page.evaluate(() => {
      const meta = (name: string) => [...document.querySelectorAll(`meta[name="${name}"],meta[property="${name}"]`)].map((node) => node.getAttribute("content") ?? "");
      return {
        title: document.title, description: meta("description"), canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href"), lang: document.documentElement.lang,
        og: Object.fromEntries(["title", "description", "url", "type", "site_name", "image", "image:alt", "image:width", "image:height", "image:type"].map((name) => [name, meta(`og:${name}`)])),
        twitter: Object.fromEntries(["card", "title", "description", "image", "image:alt"].map((name) => [name, meta(`twitter:${name}`)])),
        headings: document.querySelectorAll("h1").length, data: [...document.querySelectorAll('script[type="application/ld+json"]')].map((node) => node.textContent ?? ""),
        images: [...document.querySelectorAll("main img, header img, footer img")].filter((node) => !node.getAttribute("alt") || !node.getAttribute("width") || !node.getAttribute("height")).map((node) => node.getAttribute("src")),
        links: [...document.querySelectorAll<HTMLAnchorElement>("a[href^='/']")].map((node) => node.getAttribute("href")!.split("#")[0]!).filter(Boolean),
      };
    });
    const label = (what: string) => `${path}: ${what}`;
    expect.soft(facts.title.length, label("title length")).toBeGreaterThan(12);
    expect.soft(facts.title.length, label("title length")).toBeLessThanOrEqual(75);
    expect.soft(facts.description, label("one description")).toHaveLength(1);
    expect.soft(facts.description[0]!.length, label("description length")).toBeGreaterThan(70);
    expect.soft(facts.description[0]!.length, label("description length")).toBeLessThanOrEqual(170);
    expect.soft(facts.canonical?.replace(/\/$/, ""), label("canonical")).toBe(`${baseURL}${path}`.replace(/\/$/, ""));
    expect.soft(facts.lang, label("language")).toBe("en");
    expect.soft(facts.headings, label("one main heading")).toBe(1);
    expect.soft(facts.images, label("images without description or size")).toEqual([]);
    for (const [group, values] of [["og", facts.og], ["twitter", facts.twitter]] as const) for (const [name, value] of Object.entries(values)) expect.soft(value, label(`${group}:${name}`)).toHaveLength(1);
    expect.soft(facts.og.url![0]!.replace(/\/$/, ""), label("og:url")).toBe(facts.canonical?.replace(/\/$/, ""));
    expect.soft(facts.og["image:alt"]![0]!.length, label("picture description")).toBeGreaterThan(25);
    expect.soft(facts.twitter["image:alt"], label("same picture description")).toEqual(facts.og["image:alt"]);
    expect.soft(facts.data.length, label("structured data")).toBeGreaterThan(0);
    for (const item of facts.data) expect.soft(JSON.parse(item)["@context"], label("structured data")).toBe("https://schema.org");
    for (const [key, value] of [["title", facts.title], ["description", facts.description[0]!], ["image", facts.og.image![0]!]] as const) {
      expect.soft(seen[key].get(value), label(`${key} already used by another page`)).toBeUndefined();
      seen[key].set(value, path);
    }
    const picture = await page.request.get(facts.og.image![0]!);
    expect.soft([picture.status(), picture.headers()["content-type"]], label("picture")).toEqual([200, "image/png"]);
    const bytes = await picture.body();
    expect.soft([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], label("picture size")).toEqual([1200, 630]);
    // No link on a public page may lead nowhere. Summary profiles already point at the combined /auth page.
    for (const href of new Set(facts.links)) {
      if (checked.has(href) || href.split("?")[0] === "/auth") continue;
      checked.add(href);
      const { status } = await page.request.get(href, { maxRedirects: 0 }).then((response) => ({ status: response.status() }));
      expect.soft(status, `${path} links to ${href}`).toBeLessThan(400);
    }
  }
});
const checked = new Set<string>();

test("share pictures exist only for real pages, and addresses that do not exist say so", async ({ request }) => {
  await sampleAgency();
  for (const path of ["/og/page/nothing", "/og/page/apply/nothing", "/og/page/apply/freelance_model/extra", "/og/guide/nothing", "/og/agency/nothing", "/og/place/nowhere", "/og/place/italy/milan/extra", "/og/other/about", "/og/page/constructor"]) expect((await request.get(path)).status(), path).toBe(404);
  for (const path of ["/no-such-page", "/legal/nothing", "/guides/nothing", "/agencies/nothing", "/agencies/in/nowhere", "/agencies/in/italy/milan", "/apply/nothing"]) expect((await request.get(path)).status(), path).toBe(404);
  for (const path of ["/favicon.ico", "/icon.svg", "/apple-icon.png", "/manifest.webmanifest", "/llms.txt", "/brand/share.png", "/brand/icon-512.png"]) expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(200);
  const llms = await (await request.get("/llms.txt")).text();
  expect(llms).toContain("/apply)");
  expect(llms).toContain("/apply/freelance_model");
  expect(llms).toContain("/apply/brand_client");
  for (const path of ["/agencies", "/models", "/photographers", "/brands"]) expect(llms, path).toContain(`${path})`);
  for (const path of ["/sign-in", "/sign-up", "/forgot-password"]) expect(await (await request.get(path)).text(), path).toMatch(/name="robots" content="noindex/);
});

test("page two of a place is its own address", async ({ request, baseURL }) => {
  const city = `Testville ${Math.random().toString(36).slice(2, 8)}`;
  await sql`insert into agency_profiles (slug, name, kind, country, city, listed, synthetic) select 'page-' || ${city.slice(-6)} || '-' || n, 'Sample ' || n, 'local', 'PT', ${city}, true, true from generate_series(1, 25) n`;
  expect((await request.get(`/agencies/in/portugal/${city.toLowerCase().replace(" ", "-")}`)).status(), "city place page").toBe(404);
  const html = await (await request.get("/agencies/in/portugal?page=2")).text();
  expect(html).toContain(`<link rel="canonical" href="${baseURL}/agencies/in/portugal?page=2"`);
});
