import { expect } from "@playwright/test";
import { MEMBER_ROLES, type MemberRole } from "../../lib/domain/constants";
import { newVisitor } from "../e2e/helpers";
import { approvedMember, expectHealthyPage, PHONE, sql, watch, test } from "./support";
import { withoutSeededPictures } from "../staging/support";
import { sandboxPrice } from "../sandbox-price";

const PUBLIC_PAGES = [
  "/", "/about", "/agencies", "/models", "/photographers", "/brands", "/apply", ...MEMBER_ROLES.map((role) => `/apply/${role}`),
  "/guides", "/how-it-works", "/membership", "/trust", "/withdraw", "/withdraw/bg", "/legal/terms", "/legal/privacy", "/legal/cookies", "/legal/subscriptions", "/auth", "/forgot-password",
];
const DIRECTORIES = ["/app/agencies", "/app/models", "/app/photographers", "/app/brands"];
const PERSONAL = ["/app", "/app/membership", "/app/notifications", "/app/support", "/app/claims", "/app/settings", "/app/settings/privacy", "/app/settings/security", "/app/reviews", "/app/relationships"];
const RESEARCH = ["/app/saved", "/app/insights"];
const EXTRA: Record<MemberRole, string[]> = {
  freelance_model: [...RESEARCH, "/app/contracts"],
  represented_model: [...RESEARCH, "/app/contracts", "/app/reports", "/app/reports/new"],
  mother_agency: [...RESEARCH, "/app/organisation"],
  photographer: [],
  brand_client: [],
};
const CLOSED: Record<MemberRole, string[]> = {
  freelance_model: ["/app/reports"],
  represented_model: [],
  mother_agency: ["/app/contracts"],
  photographer: ["/app/insights", "/app/reports", "/app/contracts"],
  brand_client: ["/app/insights", "/app/reports", "/app/contracts"],
};

for (const device of ["desktop", "phone"] as const) {
  const phone = device === "phone";

  test(`every public page loads without errors on a ${device}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const page = await (await newVisitor(browser, phone ? PHONE : {})).newPage();
    const problems = watch(page);
    for (const path of PUBLIC_PAGES) await expectHealthyPage(page, path, { phone });
    expect(await withoutSeededPictures(problems)).toEqual([]);
  });

  for (const role of MEMBER_ROLES) {
    test(`${role}: every member page loads without errors on a ${device}`, async ({ browser }) => {
      test.setTimeout(300_000);
      const { page } = await approvedMember(browser, role, { paid: true, phone });
      const problems = watch(page);
      for (const path of [...PERSONAL, ...DIRECTORIES, ...EXTRA[role]]) {
        await expectHealthyPage(page, path, { phone });
        expect.soft(new URL(page.url()).pathname, `${path} opens for ${role}`).toBe(path);
      }
      for (const path of CLOSED[role]) {
        await page.goto(path);
        expect.soft(new URL(page.url()).pathname, `${path} is closed to ${role}`).not.toBe(path);
      }
      expect(await withoutSeededPictures(problems)).toEqual([]);
    });
  }
}

test("signed-out visitors are sent to sign in from every member page", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  for (const path of [...PERSONAL, ...DIRECTORIES, ...RESEARCH]) {
    await page.goto(path);
    await expect.soft(page, path).toHaveURL(/\/auth\?|\/sign-in/);
  }
});

for (const role of MEMBER_ROLES) {
  test(`${role}: approved but unpaid, the directories lead to payment`, async ({ browser }) => {
    const { page } = await approvedMember(browser, role);
    for (const path of DIRECTORIES) {
      await page.goto(path);
      await expect.soft(page, path).toHaveURL(/\/app\/membership/);
    }
    await expect(page.getByText(`${await sandboxPrice(role)} a month`)).toBeVisible();
  });
}

/** Real listings are on staging, so a failure reports numbers only and never a name. */
test("every listed agency has a public page and a member page with its own name", async ({ browser }) => {
  test.setTimeout(600_000);
  const agencies = await sql<{ slug: string; name: string }[]>`
    select slug, name from agency_profiles where listed and archived_at is null and not synthetic order by slug limit 100`;
  const visitor = await (await newVisitor(browser)).newPage();
  const { page: member } = await approvedMember(browser, "mother_agency", { paid: true });
  let wrong = 0;
  for (const { slug, name } of agencies) {
    for (const [page, path] of [[visitor, `/agencies/${slug}`], [member, `/app/agencies/${slug}`]] as const) {
      const response = await page.goto(path, { waitUntil: "domcontentloaded" });
      const title = await page.getByRole("heading", { level: 1 }).first().textContent().catch(() => null);
      if (response?.status() !== 200 || !title?.includes(name)) wrong += 1;
    }
  }
  expect(wrong, `wrong pages among ${agencies.length} listings`).toBe(0);
});
