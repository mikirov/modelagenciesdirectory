import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { grantStaff, sampleAgency, sql } from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const tabs = (page: Page) => page.getByRole("navigation", { name: "Quick navigation" });

async function activate(email: string, role: "freelance_model" | "represented_model") {
  await sql`insert into user_roles (user_id, role, granted_by) select id, ${role}, 'browser test' from users where email = ${email}`;
  await sql`insert into memberships (user_id, product, status) select id, ${role}, 'active' from users where email = ${email}`;
}

/** No sideways scrolling, and the last control can be scrolled clear of the tab bar. */
async function fitsPhone(page: Page) {
  const layout = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const bar = document.querySelector('nav[aria-label="Quick navigation"]')!.getBoundingClientRect();
    const content = [...document.querySelectorAll("main a, main button, main input, main p")].filter((node) => node.getClientRects().length > 0).map((node) => node.getBoundingClientRect().bottom);
    return { wide: document.documentElement.scrollWidth - window.innerWidth, barTop: bar.top, barBottom: bar.bottom, height: window.innerHeight, lowest: Math.max(...content) };
  });
  expect(layout.wide).toBeLessThanOrEqual(0);
  expect(layout.barBottom).toBeCloseTo(layout.height, 0);
  expect(layout.lowest).toBeLessThanOrEqual(layout.barTop);
}
const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations.map((item) => [item.id, item.nodes.map((node) => node.target)])).toEqual([]);

test("on a phone: tab bar, home, notifications, support, settings and privacy", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await newVisitor(browser, phone);
  const page = await context.newPage();
  const email = newEmail("phone");
  await register(page, email, "Synthetic Phone Member");

  // Before applying: a short set of tabs, and one clear next step.
  await page.goto("/app");
  await expect(page).toHaveURL(/\/app\/apply$/);
  await expect(tabs(page).getByRole("listitem")).toHaveText([/Explore/, /Application/, /Notifications/, /Menu/]);
  await page.getByRole("button", { name: "Model", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Continue as Model" }).click();
  await page.getByRole("button", { name: "Freelance model", exact: true }).click();
  await expect(page.getByRole("link", { name: "Start application: Freelance model", exact: true })).toBeVisible();

  await activate(email, "represented_model");
  const agency = await sampleAgency();
  await sql`insert into saved_agencies (user_id, agency_id) select id, ${agency.id} from users where email = ${email}`;
  await sql`insert into notifications (user_id, type, href) select id, 'support_reply', '/app/support' from users where email = ${email}`;
  await sql`insert into notifications (user_id, type, href) select id, 'membership_active', '/app/membership' from users where email = ${email}`;
  await page.goto("/app");
  await expect(tabs(page).getByRole("listitem")).toHaveText([/Explore/, /Directory/, /Reviews/, /Notifications/, /Menu/]);
  for (const item of await tabs(page).getByRole("listitem").all()) {
    const box = (await item.locator("a, button").boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
  await expect(tabs(page).getByRole("link", { name: "Explore" })).toHaveAttribute("aria-current", "page");
  await fitsPhone(page);
  await accessible(page);
  await page.goto("/app/account");
  await expect(page.getByRole("link", { name: agency.name })).toBeVisible();
  await fitsPhone(page);
  await accessible(page);

  // The menu opens above the tab bar and leads on.
  await tabs(page).getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("dialog").getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByLabel("Time zone").selectOption("Europe/Sofia");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Your details are saved")).toBeVisible();
  await fitsPhone(page);
  await accessible(page);

  // Opening a notification marks it as read.
  await tabs(page).getByRole("link", { name: "Notifications, 2 unread" }).click();
  await expect(page.getByText("Unread", { exact: true })).toHaveCount(2);
  await accessible(page);
  await page.getByRole("link", { name: /Your membership is active/ }).click();
  await expect(page).toHaveURL(/\/app\/membership/);
  await expect(tabs(page).getByRole("link", { name: "Notifications, 1 unread" })).toBeVisible();
  await page.goto("/app/notifications");
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByText("You have read everything.")).toBeVisible();

  // Offline is said out loud, and a failed send keeps the text.
  await page.goto("/app/support");
  await page.getByLabel("Topic").selectOption("other");
  await page.getByLabel("Subject").fill("Synthetic question");
  await page.getByLabel("Message").fill("Synthetic message for support.");
  await context.setOffline(true);
  await expect(page.getByText("You are offline.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The connection dropped" })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("You are offline.", { exact: false })).toBeHidden();
  // Two presses in the same moment send one message.
  await page.getByRole("button", { name: "Send" }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page).toHaveURL(/\/app\/support\/[0-9a-f-]{36}$/);
  expect(await sql`select 1 from support_cases c join users u on u.id = c.user_id where u.email = ${email}`).toHaveLength(1);
  await fitsPhone(page);
  await accessible(page);

  await page.goto("/app/settings/privacy");
  await accessible(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download a copy" }).click()]);
  const copy = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(copy.account).toMatchObject({ name: "Synthetic Phone Member", email, timeZone: "Europe/Sofia" });
  await page.getByLabel("Delete the account and data").check();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Your request has been sent")).toBeVisible();
  await fitsPhone(page);

  // Staff answer the question and carry out the deletion.
  const staff = await (await newVisitor(browser)).newPage();
  const staffEmail = newEmail("staff");
  await register(staff, staffEmail, "Synthetic Administrator");
  await grantStaff(staffEmail, "super_admin");
  await turnOnTwoFactor(staff);
  await staff.goto(`/admin/support?q=${encodeURIComponent(email)}`);
  await staff.getByRole("link", { name: "Synthetic question" }).click();
  await staff.getByRole("textbox", { name: "Message to the member", exact: true }).fill("Synthetic answer from support.");
  await staff.getByRole("button", { name: "Reply" }).click();
  await expect(staff.getByText("Reply sent")).toBeVisible();
  await page.goto("/app/notifications");
  await page.getByRole("link", { name: /Support has replied.*Unread/ }).click();
  await expect(page.getByText("Synthetic answer from support.")).toBeVisible();

  await staff.goto("/admin/privacy?kind=deletion&status=open");
  const request = staff.locator("section").filter({ hasText: email });
  await expect(request.getByText("A membership is still running", { exact: false })).toBeVisible();
  await sql`update memberships set status = 'cancelled' where user_id = (select id from users where email = ${email})`;
  await staff.reload();
  await request.getByRole("button", { name: "Delete account" }).click();
  const dialog = staff.getByRole("dialog");
  await dialog.getByLabel("Closing note").fill("Synthetic deletion, checked by an automated test.");
  await dialog.getByLabel(/I have checked who is asking/).check();
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(dialog).toBeHidden();
  await page.goto("/app");
  await expect(page).toHaveURL(/\/auth\?mode=sign-in/);
});

test("the member shell logo opens explore and the account directory link opens the public directory", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("member-directory-link");
  await register(page, email, "Synthetic Directory Member");
  await activate(email, "represented_model");
  await page.goto("/app/account");
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "MAD. Model Agencies Directory", exact: true })).toHaveAttribute("href", "/app");
  const directory = page.locator("main").getByRole("link", { name: "Directory", exact: true });
  await expect(directory).toBeVisible();
  await expect(directory).toHaveAttribute("href", "/agencies");
  await directory.click();
  await expect(page).toHaveURL(/\/agencies$/);
  await expect(page.getByRole("heading", { level: 1, name: "Agency directory" })).toBeVisible();
  await page.goto("/app/account");
  await header.getByRole("link", { name: "MAD. Model Agencies Directory", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test("a freelance model sees the shortlist and the way to a first review, and no report controls", async ({ browser }) => {
  const page = await (await newVisitor(browser, phone)).newPage();
  const email = newEmail("freelance-home");
  await register(page, email, "Synthetic Freelance Member");
  await activate(email, "freelance_model");
  await page.goto("/app");
  await expect(tabs(page).getByRole("listitem")).toHaveText([/Explore/, /Directory/, /Saved/, /Notifications/, /Menu/]);

  await tabs(page).getByRole("link", { name: "Directory" }).click();
  const sections = page.getByRole("navigation", { name: "Directory" });
  await expect(sections.getByRole("link")).toHaveText(["Agencies", "Models", "Photographers", "Brands"]);
  for (const [name, path] of [["Models", "models"], ["Photographers", "photographers"], ["Brands", "brands"], ["Agencies", "agencies"]] as const) {
    await sections.getByRole("link", { name }).click();
    await expect(page).toHaveURL(new RegExp(`/app/${path}$`));
    await expect(sections.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
    await expect(tabs(page).getByRole("link", { name: "Directory" })).toHaveAttribute("aria-current", "page");
    await fitsPhone(page);
    await expect(sections).toBeInViewport();
    await accessible(page);
  }

  await page.goto("/app/account");
  await expect(page.getByRole("heading", { name: "Saved agencies" })).toBeVisible();
  const links = await page.locator("a").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  expect(links).toContain("/app/relationships");
  expect(links.filter((href) => href?.startsWith("/app/reports"))).toEqual([]);
});
