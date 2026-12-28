import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { removeTestAccounts } from "../../scripts/staging-data";
import { db, makeAgency, makeUser, reset } from "./setup";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
afterAll(() => sql.end());
beforeEach(reset);

const emailOf = async (id: string) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0]?.email;
async function testAccount(run: string, options: Parameters<typeof makeUser>[0] = {}) {
  const id = await makeUser(options);
  await db.update(schema.users).set({ email: `staging-e2e-${run}-${randomUUID().slice(0, 8)}@example.test` }).where(eq(schema.users.id, id));
  return id;
}

describe("removing what a staging run created", () => {
  test("removes the run's accounts with what hangs on them, and nothing else", async () => {
    const real = await makeUser({ roles: ["mother_agency"] });
    const other = await testAccount("bbbbbb", { roles: ["photographer"] });
    const member = await testAccount("aaaaaa", { roles: ["represented_model"] });
    const staff = await testAccount("aaaaaa", { staff: ["super_admin"] });
    const roster = await makeAgency("mother");
    const listing = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ synthetic: true }).where(eq(schema.agencyProfiles.id, listing.id));
    await sql`insert into applications (user_id, role, status, decided_by, assigned_to) select ${real}, 'mother_agency', 'approved', ${staff}, ${staff}`;
    await sql`insert into agency_representatives (agency_id, user_id) values (${roster.id}, ${member})`;
    await sql`insert into withdrawal_requests (name, account_email, confirmation_email, product) select name, email, email, 'represented_model' from users where id = ${member}`;

    const removed = await removeTestAccounts(sql, null, "staging-e2e-aaaaaa-%");

    expect(removed).toMatchObject({ accounts: 2, kept: 0 });
    expect(await emailOf(member)).toBeUndefined();
    expect(await emailOf(staff)).toBeUndefined();
    expect(await emailOf(real)).toBeDefined();
    expect(await emailOf(other)).toBeDefined();
    const agencies = await db.select({ id: schema.agencyProfiles.id }).from(schema.agencyProfiles);
    expect(agencies.map((agency) => agency.id)).not.toContain(listing.id);
    const [application] = await sql`select decided_by, assigned_to from applications where user_id = ${real}`;
    expect(application).toEqual({ decided_by: null, assigned_to: null });
  });

  test("removes placeholder owners a run seeded, and keeps to the given time", async () => {
    const seeded = await makeUser();
    await db.update(schema.users).set({ email: "staging-e2e-aaaaaa-owner@unclaimed.invalid" }).where(eq(schema.users.id, seeded));
    expect(await removeTestAccounts(sql, null, "%", { from: new Date(0), to: new Date(1) })).toMatchObject({ accounts: 0 });
    expect(await removeTestAccounts(sql, null, "staging-e2e-aaaaaa-%")).toMatchObject({ accounts: 1 });
  });

  test("never matches an address outside the reserved test domains", async () => {
    const id = await makeUser();
    await db.update(schema.users).set({ email: "staging-e2e-person@example.com" }).where(eq(schema.users.id, id));
    expect(await removeTestAccounts(sql, null, "%")).toMatchObject({ accounts: 0 });
    expect(await emailOf(id)).toBeDefined();
  });
});
