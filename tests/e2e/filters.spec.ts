import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  grantRole, grantStaff, sampleCampaign, sampleModelProfile, samplePhotographerProfile, sampleRelationship, setSetting, sql,
} from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

async function person(label: string) {
  const email = newEmail(label);
  await sql`insert into users (id, name, email, email_verified) values (${randomUUID()}, ${`Synthetic ${label}`}, ${email}, true)`;
  return email;
}

const link = (page: Page, name: string) => page.getByRole("link", { name });

test("agency filters models by verified work, city and review visibility", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("agency");
  await register(page, email, "Synthetic Agency Member");
  await grantRole(email, "mother_agency");

  const withVerifiedWork = await sampleModelProfile(await person("verified-model"));
  await sampleCampaign(withVerifiedWork.id, "verified");
  const withPendingWork = await sampleModelProfile(await person("pending-model"));
  await sampleCampaign(withPendingWork.id, "pending");
  const inParis = await sampleModelProfile(await person("paris-model"), { city: "Paris", showCity: true });

  await page.goto("/app/models");
  await expect(page.getByText("Filters and order")).toBeAttached();
  await expect(page.getByRole("checkbox", { name: "Has verified work" })).toBeVisible();

  await page.goto("/app/models?verifiedWork=1&sort=newest");
  await expect(link(page, withVerifiedWork.name)).toBeVisible();
  await expect(link(page, withPendingWork.name)).toHaveCount(0);
  await expect(link(page, inParis.name)).toHaveCount(0);

  await page.goto("/app/models?city=Paris&sort=newest");
  await expect(link(page, inParis.name)).toBeVisible();
  await expect(link(page, withVerifiedWork.name)).toHaveCount(0);
  await expect(link(page, withPendingWork.name)).toHaveCount(0);

  try {
    await setSetting("visibility.model_reviews", "eligible_members");
    await page.goto("/app/models?sort=newest");
    await expect(page.getByRole("checkbox", { name: "Has verified work" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Has published reviews" })).toBeVisible();
    await expect(page.getByRole("option", { name: "Average review score" })).toHaveCount(1);

    await setSetting("visibility.model_reviews", "subject_only");
    await page.goto("/app/models?sort=newest");
    await expect(page.getByText("Filters and order")).toBeAttached();
    await expect(page.getByRole("checkbox", { name: "Has verified work" })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Has published reviews" })).toHaveCount(0);
    await expect(page.getByRole("option", { name: "Average review score" })).toHaveCount(0);

    await page.goto("/app/models?reviewed=1&sort=newest");
    await expect(link(page, withVerifiedWork.name)).toBeVisible();
    await expect(link(page, withPendingWork.name)).toBeVisible();
    await expect(link(page, inParis.name)).toBeVisible();
  } finally {
    await setSetting("visibility.model_reviews", "eligible_members");
  }
});

test("a photographer finds models they have worked with", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("photographer");
  await register(page, email, "Synthetic Photographer");
  await grantRole(email, "photographer");

  const workedWith = await sampleModelProfile(await person("worked-with"));
  const onlyPending = await sampleModelProfile(await person("pending-with"));
  await sampleRelationship(email, workedWith.id, "verified");
  await sampleRelationship(email, onlyPending.id, "pending");

  await page.goto("/app/models?workedWithMe=1&sort=newest");
  await expect(link(page, workedWith.name)).toBeVisible();
  await expect(link(page, onlyPending.name)).toHaveCount(0);
});

test("a model can open both lists", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("model");
  await register(page, email, "Synthetic Represented Model");
  await grantRole(email, "represented_model");

  const listedModel = await sampleModelProfile(await person("listed-model"));
  const photographerEmail = await person("listed-photographer");
  const listedPhotographer = await samplePhotographerProfile(photographerEmail);
  await grantRole(photographerEmail, "photographer");

  await page.goto("/app/models?sort=newest");
  await expect(page).toHaveURL((url) => url.pathname === "/app/models");
  await expect(link(page, listedModel.name)).toBeVisible();

  await page.goto("/app/photographers?sort=newest");
  await expect(page).toHaveURL((url) => url.pathname === "/app/photographers");
  await expect(page.getByRole("heading", { name: listedPhotographer.name })).toBeVisible();

  const menu = page.getByRole("navigation", { name: "Member" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("link", { name: "Models" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Photographers" })).toBeVisible();
});

test("the photographers list respects visibility, role and relationship", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("agency");
  await register(page, email, "Synthetic Agency Member");
  await grantRole(email, "mother_agency");

  const target = await sampleModelProfile(await person("photoshoot-model"));

  const verifiedEmail = await person("photographer-verified");
  const verified = await samplePhotographerProfile(verifiedEmail);
  await grantRole(verifiedEmail, "photographer");
  await sampleRelationship(verifiedEmail, target.id, "verified");

  const pendingEmail = await person("photographer-pending");
  const pending = await samplePhotographerProfile(pendingEmail);
  await grantRole(pendingEmail, "photographer");
  await sampleRelationship(pendingEmail, target.id, "pending");

  const privateEmail = await person("photographer-private");
  const hidden = await samplePhotographerProfile(privateEmail, { visibility: "private" });
  await grantRole(privateEmail, "photographer");

  const suspendedEmail = await person("photographer-suspended");
  const suspended = await samplePhotographerProfile(suspendedEmail);
  await grantRole(suspendedEmail, "photographer");
  await sql`update users set suspended_at = now() where email = ${suspendedEmail}`;

  const revokedEmail = await person("photographer-revoked");
  const revoked = await samplePhotographerProfile(revokedEmail);
  await grantRole(revokedEmail, "photographer");
  await sql`update user_roles set revoked_at = now() where role = 'photographer' and user_id = (select id from users where email = ${revokedEmail})`;

  await page.goto("/app/photographers?sort=newest");
  await expect(page.getByRole("heading", { name: verified.name })).toBeVisible();
  await expect(page.getByRole("heading", { name: pending.name })).toBeVisible();
  await expect(page.getByRole("heading", { name: hidden.name })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: suspended.name })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: revoked.name })).toHaveCount(0);

  await page.goto("/app/photographers?relationship=verified&sort=newest");
  await expect(page.getByRole("heading", { name: verified.name })).toBeVisible();
  await expect(page.getByRole("heading", { name: pending.name })).toHaveCount(0);
});

test("staff see private and suspended records in admin", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("staff");
  await register(page, email, "Synthetic Membership Reviewer");
  await grantStaff(email, "membership_reviewer");
  await turnOnTwoFactor(page);

  const privateModel = await sampleModelProfile(await person("private-model"), { visibility: "private" });
  const suspendedModelOwner = await person("suspended-model");
  const suspendedModel = await sampleModelProfile(suspendedModelOwner);
  await sql`update users set suspended_at = now() where email = ${suspendedModelOwner}`;

  const privatePhotographer = await samplePhotographerProfile(await person("private-photographer"), { visibility: "private" });
  const suspendedPhotographerOwner = await person("suspended-photographer");
  const suspendedPhotographer = await samplePhotographerProfile(suspendedPhotographerOwner);
  await sql`update users set suspended_at = now() where email = ${suspendedPhotographerOwner}`;

  await page.goto("/admin/models?sort=newest");
  await expect(page.getByRole("cell", { name: privateModel.name })).toBeVisible();
  await expect(page.getByRole("cell", { name: suspendedModel.name })).toBeVisible();
  await page.getByLabel("Visibility").selectOption("private");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/visibility=private/);
  await expect(page.getByRole("cell", { name: privateModel.name })).toBeVisible();
  await expect(page.getByRole("cell", { name: suspendedModel.name })).toHaveCount(0);

  await page.goto("/admin/photographers?sort=newest");
  await expect(page.getByRole("cell", { name: privatePhotographer.name })).toBeVisible();
  await expect(page.getByRole("cell", { name: suspendedPhotographer.name })).toBeVisible();
  await page.getByLabel("Visibility").selectOption("private");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/visibility=private/);
  await expect(page.getByRole("cell", { name: privatePhotographer.name })).toBeVisible();
  await expect(page.getByRole("cell", { name: suspendedPhotographer.name })).toHaveCount(0);
});
