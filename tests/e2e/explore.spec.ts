import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { AGENCY_DIMENSIONS } from "../../lib/domain/constants";
import { grantRole, sampleAgency, sql } from "./fixtures";
import { newEmail, newVisitor, register, signIn } from "./helpers";

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const DIRECTORY_SECTIONS = ["Models", "Photographers", "Brands"];
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations.map((item) => [item.id, item.nodes.map((node) => node.target)])).toEqual([]);

async function publishReviews(count: number) {
  const bodies: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const agency = await sampleAgency();
    const reviewer = randomUUID();
    const body = `Synthetic explore review ${randomUUID()}`;
    await sql`insert into users (id, name, email, email_verified) values (${reviewer}, 'Synthetic Reviewer', ${`${reviewer}@example.test`}, true)`;
    const [relationship] = await sql`insert into professional_relationships (user_id, role, target_agency_id, kind, started_on, description, status)
      values (${reviewer}, 'represented_model', ${agency.id}, 'placement', '2026-01-01', 'Synthetic', 'verified') returning id`;
    const [review] = await sql`insert into agency_reviews (reviewer_id, reviewer_role, agency_id, relationship_id, title, body, status, published_at)
      values (${reviewer}, 'represented_model', ${agency.id}, ${relationship!.id}, 'Synthetic title', ${body}, 'published', now()) returning id`;
    for (const dimension of AGENCY_DIMENSIONS) await sql`insert into review_scores (agency_review_id, dimension, score) values (${review!.id}, ${dimension}, 4)`;
    bodies.push(body);
  }
  return bodies;
}

test("signing in leads to explore, and a subscription unlocks the reviews and the menu sections", async ({ browser }) => {
  test.setTimeout(120_000);
  await publishReviews(6);
  const page = await (await newVisitor(browser, phone)).newPage();
  const email = newEmail("explore");
  await register(page, email, "Synthetic Explorer");
  await grantRole(email, "represented_model", { paid: false });
  await page.context().clearCookies();
  await signIn(page, email);
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { level: 1, name: "Reviews" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(3);

  const published = (await sql<{ body: string }[]>`select r.body from agency_reviews r join agency_profiles a on a.id = r.agency_id where r.status in ('published', 'disputed') and a.listed and a.archived_at is null`).map((row) => row.body);
  const shown = await page.getByRole("article").allInnerTexts();
  for (const address of ["/app", "/app?q=Sample", "/app?city=Milan&country=IT&type=agency&show=100"]) {
    const html = await (await page.request.get(address)).text();
    for (const body of published.filter((text) => text.startsWith("Synthetic explore review"))) {
      expect(html.includes(body), `${address} holds a locked review`).toBe(shown.some((text) => text.includes(body)));
    }
  }
  await accessible(page);
  const menu = page.getByRole("dialog");
  const openMemberMenu = () => page.getByRole("navigation", { name: "Quick navigation" }).getByRole("button", { name: "Menu" }).click();
  await openMemberMenu();
  await expect(menu.getByRole("link", { name: "Your account" })).toBeVisible();
  for (const name of DIRECTORY_SECTIONS) await expect(menu.getByRole("link", { name, exact: true })).toHaveCount(0);
  await page.goto("/about");
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(menu.getByRole("link", { name: "Explore" })).toBeVisible();
  for (const name of DIRECTORY_SECTIONS) await expect(menu.getByRole("link", { name, exact: true })).toHaveCount(0);

  await page.goto("/app");
  await page.getByRole("link", { name: "Unlock more" }).click();
  await expect(page).toHaveURL(/\/app\/membership$/);

  await sql`insert into memberships (user_id, product, status) select id, 'represented_model', 'active' from users where email = ${email}`;
  await page.goto("/app");
  await expect(page.getByRole("link", { name: "Unlock more" })).toHaveCount(0);
  await expect(page.getByRole("article").nth(3)).toBeVisible();
  await accessible(page);
  const height = await page.evaluate(() => ({ page: document.documentElement.scrollHeight, view: window.innerHeight, wide: document.documentElement.scrollWidth - window.innerWidth }));
  expect(height.page).toBeGreaterThan(height.view * 1.5);
  expect(height.wide).toBeLessThanOrEqual(0);
  await page.getByRole("searchbox", { name: "Find reviews by name or place" }).fill("no agency is called this");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("No reviews match")).toBeVisible();
  await page.getByRole("link", { name: "Clear" }).click();
  await expect(page.getByRole("article").nth(3)).toBeVisible();
  await openMemberMenu();
  for (const name of DIRECTORY_SECTIONS) await expect(menu.getByRole("link", { name, exact: true })).toBeVisible();
  await page.goto("/about");
  await page.getByRole("button", { name: "Menu" }).click();
  for (const name of ["Directory", ...DIRECTORY_SECTIONS]) await expect(menu.getByRole("link", { name, exact: true })).toHaveCount(1);
});

test("the front page shows visitors locked reviews and nothing about who they are about", async ({ browser }) => {
  const bodies = await publishReviews(3);
  const page = await (await newVisitor(browser, phone)).newPage();
  const html = await (await page.goto("/"))!.text();
  const named = await sql<{ name: string }[]>`select a.name from agency_profiles a join agency_reviews r on r.agency_id = a.id`;
  for (const secret of [...bodies, "Synthetic title", ...named.map((row) => row.name)]) expect(html.includes(secret), `the front page holds ${secret}`).toBe(false);
  await expect(page.getByRole("heading", { name: "Explore reviews" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Unlock reviews" })).toHaveAttribute("href", "/auth?next=%2Fapp");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await accessible(page);
});
