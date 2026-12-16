import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

/** Paying must not be able to influence what is published, scored or listed first. */
const INDEPENDENT = ["reputation", "published-reviews", "content-check", "reviews", "cases", "agencies"];
const BILLING = ["memberships", "subscriptionRecords", "stripeEvents", "stripeCustomers", "subscription_records", "stripe_", "./billing", "domain/billing", "lib/stripe"];

const code = (name: string) => readFileSync(`lib/domain/${name}.ts`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

for (const name of INDEPENDENT) {
  test(`${name} reads no billing data`, () => {
    const text = code(name);
    expect(BILLING.filter((word) => text.includes(word))).toEqual([]);
  });
}

test("the words this test looks for are the ones the schema uses", () => {
  const schema = readFileSync("lib/db/schema/platform.ts", "utf8");
  const tables = [...schema.matchAll(/export const (\w+) = pgTable\("(\w+)"/g)].filter((match) => /member|subscri|stripe|pay/.test(match[2]!)).map((match) => match[1]!);
  expect(tables).toHaveLength(4);
  expect(tables.filter((table) => !BILLING.includes(table))).toEqual([]);
});
