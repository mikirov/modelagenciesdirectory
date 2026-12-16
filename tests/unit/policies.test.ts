import { expect, test } from "bun:test";
import { legalDraft } from "@/content/legal";
import { POLICY_SLUGS } from "@/lib/domain/constants";
import { policyBlocks, tidyPolicy } from "@/lib/domain/policies";
import { defaultSettings } from "@/lib/domain/settings";
import legal from "@/messages/en/legal";

for (const slug of POLICY_SLUGS) {
  test(`${slug}: complete, well formed and kept by the admin editor`, () => {
    const text = legalDraft(slug, defaultSettings());
    const blocks = policyBlocks(text);
    expect(blocks.filter((block) => block.startsWith("## ")).length).toBeGreaterThanOrEqual(5);
    expect(text.split(/\s+/).length).toBeGreaterThan(400);
    expect(text).not.toMatch(/undefined|\{\w+\}|\*\*/);
    for (const block of blocks.filter((item) => item.startsWith("|"))) {
      const columns = block.split("\n").map((line) => line.split(/\s+\|\s+/).length);
      expect(new Set(columns).size, block.split("\n")[0]).toBe(1);
    }
    // Lines that start like a list or table have to be one completely, or they would show as plain text.
    for (const block of blocks) if (/^(- |\|)/m.test(block)) expect(block.split("\n").every((line) => line.startsWith(block.slice(0, 1))), block.slice(0, 60)).toBe(true);
    expect(tidyPolicy(text)).toBe(text);
    const { length } = legal.descriptions[slug];
    expect(length).toBeGreaterThan(110);
    expect(length).toBeLessThanOrEqual(160);
  });
}

test("the numbers in the review policy and the payment terms follow the settings", () => {
  const settings = { ...defaultSettings(), "reviews.reply_window_days": 10, "reputation.minimum_reviews": 5, "billing.grace_days": 4 };
  expect(legalDraft("reviews", settings)).toContain("has 10 days to reply before it appears");
  expect(legalDraft("reviews", settings)).toContain("only from 5 reviews on");
  expect(legalDraft("subscriptions", settings)).toContain("you keep access for 4 days");
  expect(legalDraft("subscriptions", defaultSettings())).toContain("member features pause until it succeeds");
});
