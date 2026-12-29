import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { grantRole, grantStaff, sql } from "./fixtures";
import { newEmail, newVisitor, register, turnOnTwoFactor } from "./helpers";

test("imported agencies stay hidden from members until staff approve them", async ({ browser }) => {
  test.setTimeout(120_000);
  const mark = randomUUID().slice(0, 8);
  const ids: string[] = [];
  for (const name of [`Synthetic Import One ${mark}`, `Synthetic Import Two ${mark}`]) {
    const [row] = await sql<{ id: string }[]>`insert into agency_profiles (slug, name, kind, country, city, description, website) values (${randomUUID()}, ${name}, 'mother', 'IT', 'Milan', '', 'https://www.agency.example.test/') returning id`;
    await sql`insert into audit_logs (action, entity_type, entity_id, details) values ('agency.import', 'agency', ${row!.id}, ${sql.json({ sourceName: "Synthetic Register", sourceUrl: "https://register.example.test/members", checkedOn: "2026-12-29" })})`;
    ids.push(row!.id);
  }

  const admin = await (await newVisitor(browser)).newPage();
  const adminEmail = newEmail("approval-staff");
  await register(admin, adminEmail, "Synthetic Approver");
  await grantStaff(adminEmail, "super_admin");
  await turnOnTwoFactor(admin);
  const member = await (await newVisitor(browser)).newPage();
  const memberEmail = newEmail("approval-member");
  await register(member, memberEmail, "Synthetic Member");
  await grantRole(memberEmail, "mother_agency");

  const found = async () => {
    await member.goto(`/agencies?q=${mark}`);
    return member.getByRole("link", { name: new RegExp(`Synthetic Import .* ${mark}`) });
  };
  await expect(await found()).toHaveCount(0);

  await admin.goto("/admin/agencies");
  await admin.getByRole("link", { name: "Review them" }).click();
  await expect(admin).toHaveURL(/approval=waiting/);
  await admin.goto(`/admin/agencies?approval=waiting&q=${mark}`);
  await expect(admin.getByRole("link", { name: "Synthetic Register" })).toHaveCount(2);
  await expect(admin.getByRole("link", { name: "Synthetic Register" }).first()).toHaveAttribute("href", "https://register.example.test/members");
  expect((await new AxeBuilder({ page: admin }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations.map((item) => item.id)).toEqual([]);
  if (process.env.SHOTS) await admin.screenshot({ path: `${process.env.SHOTS}/list.png`, fullPage: true });

  await admin.goto(`/admin/agencies/${ids[0]}`);
  await expect(admin.getByText("This agency is waiting for approval")).toBeVisible();
  if (process.env.SHOTS) await admin.screenshot({ path: `${process.env.SHOTS}/detail.png` });
  await admin.getByRole("button", { name: /^Approve/ }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(admin.getByText("This agency is waiting for approval")).toHaveCount(0);
  await expect(await found()).toHaveCount(1);

  await admin.goto(`/admin/agencies?approval=waiting&q=${mark}`);
  await admin.getByRole("button", { name: "Approve all 1 on this page" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(admin.getByText(`Synthetic Import Two ${mark}`)).toHaveCount(0);
  await expect(await found()).toHaveCount(2);
});
