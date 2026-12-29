import { expect, test } from "bun:test";
import { legalDraft } from "@/content/legal";
import { POLICY_SLUGS } from "@/lib/domain/constants";
import { openPoints, policyBlocks, tidyPolicy } from "@/lib/domain/policies";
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

test("terms name the operator, the law, reporting and what happens when payment ends", () => {
  const text = legalDraft("terms", defaultSettings());
  expect(text).toContain("Bulgarian law");
  expect(text).toContain("basic access");
  expect(text).toContain("illegal content");
  expect(text).toContain("If you use the email route");
  expect(text).toContain("Commission for Personal Data Protection");
  expect(text).not.toContain("to be confirmed");
});

test("privacy is a full GDPR notice", () => {
  const text = legalDraft("privacy", defaultSettings());
  expect(text).toContain("Article 9(2)(f)");
  expect(text).not.toContain("Article 9(2)(a)");
  expect(text).toContain("Commission for Personal Data Protection");
  expect(text).toContain("refused automatically");
  expect(text).toContain("Automatic filters refuse contact details");
  expect(text).toContain("legitimate interest");
  expect(text).toContain("legal obligation");
  expect(text).toContain("consent");
  expect(text).toContain("basic access");
  expect(text).toContain("only as long as needed for the purposes described and for any period the law requires");
  expect(text).not.toContain("to be confirmed");
});

test("privacy discloses access to, use of and sharing of Google user data", () => {
  const text = legalDraft("privacy", defaultSettings());
  expect(text).toContain("Google account ID");
  expect(text).toContain("Google API Services User Data Policy");
  expect(text).toContain("Limited Use");
  expect(text).toContain("We do not sell Google user data");
  expect(text).toContain("non-consensual intimate imagery (NCII)");
  expect(text).toContain("non-personalized or personalized AI or ML models");
  expect(text).toContain("we notify users before the change takes effect");
});

test("cookies describe the functional cookie accurately", () => {
  const text = legalDraft("cookies", defaultSettings());
  for (const name of ["mad.session_token", "mad.two_factor", "mad.state", "mad-theme", "mad-cookie-banner"]) expect(text).toContain(name);
  expect(text).toContain("SameSite=Lax");
  expect(text).toContain("not HttpOnly");
  expect(text).not.toContain("to be confirmed");
});

test("subscriptions state VAT, withdrawal and what ending means", () => {
  const text = legalDraft("subscriptions", defaultSettings());
  expect(text).toContain("include VAT where it applies");
  expect(text).toContain("the total you pay");
  expect(text).toContain("basic access");
  expect(text).toContain("14 days");
  expect(text).toContain("Confirm withdrawal here");
  expect(text).toContain("non-refundable");
  expect(text).not.toContain("to be confirmed");
});

test("subscriptions explain what a discount code changes, in both languages", async () => {
  const { legalDraftBg } = await import("@/content/legal-bg");
  const text = legalDraft("subscriptions", defaultSettings());
  expect(text).toContain("## Discount codes");
  expect(text).toContain("the membership stops by itself and nothing is charged");
  expect(text).toContain("renews every month at the full price we showed you before you confirmed");
  expect(text).toContain("not for one that is already running");
  expect(legalDraftBg("subscriptions", defaultSettings())).toContain("## Кодове за отстъпка");
});

test("reviews disclose automatic refusal before human moderation", () => {
  const text = legalDraft("reviews", defaultSettings());
  expect(text).toContain("refused automatically");
  expect(text).toContain("reply");
  expect(text).toContain("appeal");
  expect(text).toContain("payment");
  expect(text).not.toContain("to be confirmed");
});

test("conduct explains retaliation and the enforcement ladder", () => {
  const text = legalDraft("conduct", defaultSettings());
  expect(text).toContain("retaliation");
  expect(text).toContain("withholding money");
  expect(text).toContain("offering inducements");
  expect(text).toContain("| Account suspended |");
  expect(text).toContain("| Account closed |");
  expect(text).not.toContain("to be confirmed");
});

test("child safety states the age gate and reporting routes", () => {
  const text = legalDraft("child-safety", defaultSettings());
  expect(text).toContain("112");
  expect(text).toContain("116 111");
  expect(text).toContain("116 000");
  expect(text).toContain("guardian");
  expect(text).toContain("registration");
  expect(text).not.toContain("to be confirmed");
});

test("data requests explain the deadline, authority and shared retention wording", () => {
  const text = legalDraft("data-requests", defaultSettings());
  expect(text).toContain("one month");
  expect(text).toContain("We will handle it as an objection");
  expect(text).toContain("Commission for Personal Data Protection");
  expect(text).toContain("only as long as needed for the purposes described and for any period the law requires");
  expect(text).not.toContain("to be confirmed");
});

test("no public policy leaks an undecided fact or a compliance claim", () => {
  for (const slug of POLICY_SLUGS) {
    const text = legalDraft(slug, defaultSettings());
    const withoutLinks = text.replace(/\[[^\]\n]+\]\(\/[\w\-/#]*\)/g, "");
    expect(withoutLinks, slug).not.toMatch(/\[|\]|to be confirmed|TBD|GDPR compliant|certified|audited/i);
  }
});

test("privacy and data requests use the same retention wording", () => {
  const phrase = "only as long as needed for the purposes described and for any period the law requires";
  expect(legalDraft("privacy", defaultSettings())).toContain(phrase);
  expect(legalDraft("data-requests", defaultSettings())).toContain(phrase);
});

test("public text does not promise database role revocation", () => {
  for (const slug of ["terms", "subscriptions", "privacy"] as const) {
    expect(legalDraft(slug, defaultSettings()), slug).not.toMatch(/role is revoked|role is removed|user_roles/i);
  }
});

test("public text does not assert unconfirmed processor contracts or a liability cap", () => {
  const terms = legalDraft("terms", defaultSettings());
  const privacy = legalDraft("privacy", defaultSettings());
  expect(privacy).not.toContain("under a contract");
  expect(privacy).toContain("We require them to use data only on our instructions");
  expect(privacy).toContain("Where a transfer needs safeguards, we put");
  expect(terms).not.toMatch(/twelve months/i);
});

test("subscription terms include the statutory withdrawal form in both languages", async () => {
  const { legalDraftBg } = await import("@/content/legal-bg");
  expect(legalDraft("subscriptions", defaultSettings())).toContain("hereby give notice that I/We (*) withdraw");
  expect(legalDraftBg("subscriptions", defaultSettings())).toContain("С настоящото уведомявам/уведомяваме*");
});

test("public policies carry no drafting notes about legal review", async () => {
  const { BG_POLICY_SLUGS, legalDraftBg } = await import("@/content/legal-bg");
  for (const slug of POLICY_SLUGS) expect(legalDraft(slug, defaultSettings()), slug).not.toMatch(/counsel/i);
  for (const slug of BG_POLICY_SLUGS) expect(legalDraftBg(slug, defaultSettings()), slug).not.toMatch(/юрист|буква а\)/i);
});

test("internal links are not open points", () => {
  for (const slug of POLICY_SLUGS) expect(openPoints(legalDraft(slug, defaultSettings())), slug).toEqual([]);
});

test("the numbers in the review policy and the payment terms follow the settings", () => {
  const settings = { ...defaultSettings(), "reviews.reply_window_days": 10, "reputation.minimum_reviews": 5, "billing.grace_days": 4 };
  expect(legalDraft("reviews", settings)).toContain("has 10 days to reply before it appears");
  expect(legalDraft("reviews", settings)).toContain("only from 5 reviews on");
  expect(legalDraft("subscriptions", settings)).toContain("you keep access for 4 days");
  expect(legalDraft("subscriptions", defaultSettings())).toContain("member features pause until it succeeds");
});

test("Bulgarian policies are complete, well formed and name the consumer authority", async () => {
  const { BG_POLICY_SLUGS, legalDraftBg } = await import("@/content/legal-bg");
  for (const slug of BG_POLICY_SLUGS) {
    const text = legalDraftBg(slug, defaultSettings());
    const blocks = policyBlocks(text);
    const english = policyBlocks(legalDraft(slug, defaultSettings()));
    // Same structure as the English version, so the two cannot drift apart unnoticed.
    expect(blocks.filter((block) => block.startsWith("## ")).length, slug).toBe(english.filter((block) => block.startsWith("## ")).length);
    expect(text, slug).not.toMatch(/undefined|\{\w+\}|\*\*/);
    for (const block of blocks.filter((item) => item.startsWith("|"))) {
      const columns = block.split("\n").map((line) => line.split(/\s+\|\s+/).length);
      expect(new Set(columns).size, block.split("\n")[0]).toBe(1);
    }
    expect(tidyPolicy(text)).toBe(text);
  }
  expect(legalDraftBg("terms", defaultSettings())).toContain("Комисията за защита на потребителите");
  expect(legalDraftBg("subscriptions", defaultSettings())).toContain("включват ДДС");
  expect(legalDraftBg("subscriptions", defaultSettings())).toContain("[Откажете се от договора тук](/withdraw/bg)");
});

test("consumer prices are stated with VAT included", () => {
  for (const slug of ["terms", "subscriptions"] as const) {
    const text = legalDraft(slug, defaultSettings());
    expect(text, slug).toContain("include VAT");
    expect(text, slug).not.toContain("do not include VAT");
  }
});
