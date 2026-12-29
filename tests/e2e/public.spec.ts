import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { sampleAgency } from "./fixtures";
import { newVisitor } from "./helpers";

const PAGES = ["/", "/apply", "/apply/freelance_model", "/apply/photographer", "/apply/brand_client", "/agencies", "/models", "/photographers", "/brands", "/how-it-works", "/membership", "/withdraw", "/trust", "/about", "/guides", "/guides/how-to-check-a-modelling-agency", "/legal/privacy", "/auth", "/auth?mode=sign-up", "/sign-in", "/sign-up", "/forgot-password", "/no-such-page"];

async function problems(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  return violations.map((item) => `${item.id}: ${item.nodes.map((node) => node.target.join(" ")).slice(0, 4).join(" | ")}`);
}

for (const theme of ["light", "dark"]) {
  test(`public pages are accessible and fit a phone (${theme})`, async ({ browser, baseURL }) => {
    const agency = await sampleAgency();
    const context = await newVisitor(browser, { viewport: { width: 360, height: 740 } });
    await context.addCookies([{ name: "mad-theme", value: theme, url: baseURL! }]);
    const page = await context.newPage();
    for (const path of [...PAGES, `/agencies/${agency.slug}`, "/agencies/in/italy"]) {
      await page.goto(path);
      expect.soft(await problems(page), path).toEqual([]);
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(360);
      expect.soft(await page.locator("h1").count(), `${path} needs one main heading`).toBe(1);
    }
  });
}

test("the signed-out header has a single auth action and a logo that opens the directory", async ({ browser }) => {
  const desktop = await (await newVisitor(browser)).newPage();
  await desktop.goto("/");
  const desktopHeader = desktop.getByRole("banner");
  await expect(desktopHeader.getByRole("link", { name: "MAD. Model Agencies Directory", exact: true })).toHaveAttribute("href", "/agencies");
  await expect(desktopHeader.getByRole("link", { name: "Sign in or apply", exact: true })).toHaveAttribute("href", "/auth");
  await expect(desktopHeader.getByRole("link", { name: "Sign in or apply", exact: true })).toHaveCount(1);
  await expect(desktopHeader.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
  await expect(desktopHeader.getByRole("link", { name: "Apply", exact: true })).toHaveCount(0);

  const phone = await (await newVisitor(browser, { viewport: { width: 360, height: 740 } })).newPage();
  await phone.goto("/");
  const phoneHeader = phone.getByRole("banner");
  await expect(phoneHeader.getByRole("link", { name: "MAD. Model Agencies Directory", exact: true })).toHaveAttribute("href", "/agencies");
  await expect(phoneHeader.getByRole("link", { name: "Sign in or apply", exact: true })).toHaveAttribute("href", "/auth");
  await expect(phoneHeader.getByRole("link", { name: "Sign in or apply", exact: true })).toHaveCount(1);
  await expect(phoneHeader.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
  await expect(phoneHeader.getByRole("link", { name: "Apply", exact: true })).toHaveCount(0);
  await phone.getByRole("button", { name: "Menu" }).click();
  const dialog = phone.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Sign in or apply", exact: true })).toHaveAttribute("href", "/auth");
  await expect(dialog.getByRole("link", { name: "Sign in or apply", exact: true })).toHaveCount(1);
  await expect(dialog.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: "Apply", exact: true })).toHaveCount(0);
});

test("the phone menu works with the keyboard", async ({ browser }) => {
  const page = await (await newVisitor(browser, { viewport: { width: 360, height: 740 } })).newPage();
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  const menu = page.getByRole("button", { name: "Menu" });
  await menu.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Directory" })).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(menu).toBeFocused();
});

test("the public directory searches by name and country", async ({ browser }) => {
  const agency = await sampleAgency();
  const page = await (await newVisitor(browser, { viewport: { width: 360, height: 740 } })).newPage();
  await page.goto("/agencies");
  await expect(page.getByLabel("Country")).toBeVisible();
  await expect(page.getByText("Filters and order")).toHaveCount(0);
  await page.getByLabel("Country").selectOption("IT");
  await page.getByLabel("Name").fill(agency.name);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("status")).toHaveText("1 result");
  await expect(page.getByLabel("Country")).toHaveValue("IT");
  await expect(page.getByLabel("Name")).toHaveValue(agency.name);
});

test("the home search asks for an agency name and matches names only", async ({ browser }) => {
  const agency = await sampleAgency();
  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/");
  const form = page.getByRole("search");
  const input = form.getByRole("searchbox", { name: "Find an agency by name" });
  await expect(input).toHaveAttribute("placeholder", "Agency name");
  await input.fill(agency.name);
  await form.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/agencies" && url.searchParams.get("q") === agency.name);
  await expect(page.locator(`a[href="/agencies/${agency.slug}"]`)).toBeVisible();
});

test("a local address stays out of search engines, and private areas send their own refusal", async ({ request }) => {
  expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /");
  const agency = await sampleAgency();
  const map = await (await request.get("/sitemap.xml")).text();
  expect(map, "the local build publishes no sitemap addresses").not.toContain("<loc>");
  expect(map, "invented listings are never offered to search engines").not.toContain(agency.slug);
  const country = await request.get("/agencies/in/italy");
  expect(country.status()).toBe(200);
  const countryHtml = await country.text();
  const found = await (await request.get(`/agencies/in/italy?q=${encodeURIComponent(agency.name)}`)).text();
  expect(found).toContain(agency.name);
  const description = /name="description" content="([^"]*)"/.exec(countryHtml)?.[1] ?? "";
  expect(description, "country meta description").toContain("Browse agency names and countries.");
  expect(description.length, "country meta description length").toBeGreaterThanOrEqual(71);
  expect(description.length, "country meta description length").toBeLessThanOrEqual(170);
  expect(countryHtml, "country page and JSON-LD do not advertise removed details").not.toMatch(/type, markets|listing status|review scores/);
  expect(countryHtml.match(/Browse agency names and countries\./g)?.length ?? 0, "country meta and JSON-LD descriptions").toBeGreaterThanOrEqual(2);
  expect(countryHtml).not.toContain("Synthetic listing used by automated tests.");
  expect((await request.get("/agencies/in/italy/milan")).status(), "city place page").toBe(404);
  const page = await (await request.get(`/agencies/${agency.slug}`)).text();
  const picture = /property="og:image" content="([^"]+)"/.exec(page)?.[1];
  expect((await request.get(picture!)).headers()["content-type"]).toBe("image/png");
  expect((await request.get("/app", { maxRedirects: 0 })).headers()["x-robots-tag"]).toContain("noindex");
});
