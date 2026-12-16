# GDPR Policy Suite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the eight public policy drafts with counsel-ready, GDPR-complete text, and add an internal GDPR compliance pack under `docs/gdpr/`.

**Architecture:** Public policies stay in `content/legal.ts` in the existing block format, so `legalDraft`, the admin policy editor and the existing publication workflow keep working. The internal pack is Markdown under `docs/gdpr/`, versioned in git and never published. Tests in `tests/unit/policies.test.ts` pin the required content and guard against placeholders and overclaims.

**Tech Stack:** TypeScript, Next.js, Bun test, Playwright, Markdown.

**Spec:** `docs/superpowers/specs/2026-12-16-gdpr-policy-suite-design.md`

## Global Constraints

- Jurisdiction: Bulgarian law, EU GDPR and EU consumer protection. Controller: `Velishe Model Management EOOD`, UIC `208665737`, registered at `Nikola Mushanov 7, bl. 7, ent. b, fl. 4, ap. 24, 1330 Sofia, Bulgaria`. Supervisory authority: Commission for Personal Data Protection (CPDP).
- Public contact: `{contact}`, which `legalDraft` resolves from `SUPPORT_EMAIL`, falling back to `entity.email`.
- Prices are in euros and **exclude VAT**. Before confirmation, any VAT that applies is shown, together with the total at that point. Never write that displayed prices include VAT, and never promise a tax-inclusive total while Stripe Tax is off.
- No public policy text may contain square brackets, `to be confirmed`, `TBD`, `GDPR compliant`, `certified`, `audited`, or the claim that software never decides anything.
- Public text must state that some text is **refused automatically** before a person sees it: contact details, and comments on a model's appearance.
- Retention wording in `privacy` and `data-requests` must both contain the exact phrase: `only as long as needed for the purposes described and for any period the law requires`.
- Do not claim that the database role is revoked at membership end. Describe what happens today: the paid membership ends and member-only features stop, while the account and basic access remain. Role revocation is a separate product workstream.
- Internal documents contain no personal data, customer names, secrets or real evidence.
- Keep the existing `content/legal.ts` format: `## ` headings, `- ` lists, `| ` tables with consistent columns, blank lines between blocks.
- Policy descriptions in `messages/en/legal.ts` stay between 110 and 160 characters.
- English only.
- Commits: make the commit steps only when the user has asked for commits. Otherwise leave the changes in the working tree and report them as uncommitted.

## Review Focus

1. **Retention contradiction.** A reader compares the privacy notice and the data-requests page and finds different retention rules. Pinned by the shared exact phrase test in Task 9.
2. **Automated refusal hidden.** The policy says software only flags text, while contact details and appearance comments are refused automatically. Pinned by the phrase tests in Tasks 2 and 5.
3. **Cookie table out of step.** The policy lists cookies or flags that the site does not set. Pinned by the existing Playwright test in Task 3.
4. **Role revocation overclaim.** The terms promise role removal that the product does not implement yet. Pinned by the forbidden-wording test in Task 9.
5. **VAT ambiguity.** A consumer cannot tell whether the displayed price is the total. Pinned by the VAT phrase test in Task 4.

---

### Task 1: Terms of use

**Files:**
- Modify: `content/legal.ts` (the `terms` entry)
- Modify: `tests/unit/policies.test.ts`

**Interfaces:**
- Consumes: `legalDraft(slug, settings)` and `defaultSettings()` from existing modules.
- Produces: the `terms` draft with the sections later cross-policy tests expect.

- [ ] **Step 1: Write the failing test**

Add to `tests/unit/policies.test.ts`:

```ts
test("terms name the operator, the law, reporting and what happens when payment ends", () => {
  const text = legalDraft("terms", defaultSettings());
  expect(text).toContain("Bulgarian law");
  expect(text).toContain("basic access");
  expect(text).toContain("illegal content");
  expect(text).toContain("Commission for Personal Data Protection");
  expect(text).not.toContain("to be confirmed");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "terms name"`
Expected: FAIL, because the current terms lack "basic access" and "Commission for Personal Data Protection".

- [ ] **Step 3: Rewrite the `terms` entry**

Use these `## ` headings in this order:

`Who we are`, `What MAD. is, and what it is not`, `Opening an account`, `Approval`, `Listings of agencies`, `What you publish`, `What is not allowed`, `How we moderate`, `Reporting content`, `Order of search results`, `Membership and payment`, `When a paid membership ends`, `Limiting or closing an account`, `What we are responsible for`, `Changes to these terms`, `Law and disputes`.

Content requirements:

- `Who we are`: use `entity.legalName`, `entity.registeredName`, `entity.uic`, `entityAddress`, `{contact}`. State that MAD. was founded by VÈLISHE Model Management and that VÈLISHE is treated like every other agency.
- `What MAD. is, and what it is not`: directory, not agency/employer/casting service/marketplace; no private messaging; no holding money.
- `Opening an account`: confirmed email, legal name, one person one account, password care, authority to act for a company, 18+ with guardian route under the child-safety policy.
- `Approval`: human approval; reasons in writing; approval is not a recommendation or licence.
- `Listings of agencies`: unclaimed listings, free claim, corrections, what "verified business" means and does not mean.
- `What you publish`: ownership, licence limited to operating and showing the directory, responsibility for truth.
- `What is not allowed`: false accounts, bought reviews, threats, contact details, bulk collection, security testing without permission, illegality.
- `How we moderate`: human decisions; software refuses contact details and appearance comments automatically before a person sees them; marks other text; reasons and appeals.
- `Reporting content`: report route, `{contact}` for non-members, DSA notice-and-action language, confirmation and outcome, emergency services first.
- `Order of search results`: name/place/reputation/last update; no paid positions; payment never affects order.
- `Membership and payment`: paid features, approval before payment, price and VAT wording per Global Constraints, free replies/disputes/appeals/claims.
- `When a paid membership ends`: cancellation at period end; member-only features stop; account and basic access remain; reviews and case history stay; the application remains so the person can subscribe again.
- `Limiting or closing an account`: proportionate steps, notice, refund of unused paid month when MAD. closes without breach.
- `What we are responsible for`: care, no guarantee of members' statements or agency conduct, availability limits, non-limitable liability, consumer rights preserved.
- `Changes to these terms`: 30 days' notice for material changes, earlier versions kept.
- `Law and disputes`: Bulgarian law; courts of the controller's seat; consumers keep mandatory protections and their local forum; for data matters, complain to the Commission for Personal Data Protection (CPDP); write to `{contact}` first.
- Use `{contact}` at least once. No square brackets.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "terms name"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts
git commit -m "docs(legal): rewrite terms of use for launch" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: Privacy notice

**Files:**
- Modify: `content/legal.ts` (the `privacy` entry)
- Modify: `tests/unit/policies.test.ts`

**Interfaces:**
- Consumes: `legalDraft("privacy", settings)`, `defaultSettings()`, `entity`, `entityAddress`.
- Produces: a privacy notice whose retention phrase and authority name Task 9 checks.

- [ ] **Step 1: Write the failing test**

```ts
test("privacy is a full GDPR notice", () => {
  const text = legalDraft("privacy", defaultSettings());
  expect(text).toContain("Article 9");
  expect(text).toContain("Commission for Personal Data Protection");
  expect(text).toContain("refused automatically");
  expect(text).toContain("legitimate interest");
  expect(text).toContain("legal obligation");
  expect(text).toContain("consent");
  expect(text).toContain("basic access");
  expect(text).toContain("only as long as needed for the purposes described and for any period the law requires");
  expect(text).not.toContain("to be confirmed");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "privacy is a full"`
Expected: FAIL, because the draft lacks "Article 9" and the CPDP name.

- [ ] **Step 3: Rewrite the `privacy` entry**

Use these `## ` headings in this order:

`The short version`, `Who is responsible`, `What we collect, and why`, `Lawful bases`, `Special categories of data`, `Where the data comes from`, `Who can see what`, `Who works for us`, `International transfers`, `How long we keep it`, `How we protect it`, `Decisions by software`, `Your rights`, `Children`, `If something goes wrong`, `Complaints`, `Changes`.

Content requirements:

- `Who is responsible`: controller identity, address, `{contact}`; state that no statutory DPO has been appointed unless counsel decides otherwise, and that privacy questions go to `{contact}`.
- `What we collect, and why`: table with Data / Purpose / Legal basis. Cover account and sign-in; applications and proof; guardian data; relationships and evidence; reviews, replies, disputes and appeals; financial reports; directory listings and claims; saved/viewed agencies; memberships and payments; notifications and email; support and abuse reports; security logs, rate limits and audit; data requests; cookies.
- `Lawful bases`: explain contract performance, legal obligation, legitimate interests and consent. Name the Article 6 bases without inventing counsel's final mapping: use "we rely on" for each category and state that the processing record has the full mapping.
- `Special categories of data`: state that reviews must not contain health, ethnicity, beliefs, sexuality, private life or similar material; that automatic filters refuse contact details and comments on a model's appearance, while other signals go to a human moderator; that some documents, evidence, abuse reports or free text may nevertheless reveal it; that MAD. uses it only for verification, moderation, disputes and legal claims, relying on Article 9(2)(f) for legal claims and Article 9(2)(a) explicit consent where sensitive information is deliberately provided for an optional purpose, with counsel confirming the mapping before publication.
- `Where the data comes from`: the person, other members, public registers, Google/Apple sign-in, guardians.
- `Who can see what`: table covering public, members, staff, guardians; state that evidence and identity documents are never shown to the other side.
- `Who works for us`: Vercel (hosting and delivery), Railway (database and encrypted files, Amsterdam), Stripe (payments; card details never reach MAD), Zoho (email), Google and Apple (optional sign-in).
- `International transfers`: state that some providers are in the United States or use worldwide networks; that where a transfer needs safeguards, an adequacy decision or the European Commission's standard contractual clauses are put in place before relying on them; that a transfer impact assessment is recorded where required; and that a copy can be requested from `{contact}`. Do not assert that a contract or mechanism is already in place when the register marks it unconfirmed.
- `How long we keep it`: table by data type; every row must end in the Global Constraints retention phrase rather than an invented number. State that exact periods are recorded in the internal retention schedule and applied once counsel confirms them.
- `How we protect it`: encryption, key separation, short-lived file links, access logging, MFA, least privilege, audit log, rate limits; no perfect security.
- `Decisions by software`: no decision with legal or similarly significant effect; contact details and appearance comments are refused automatically before a person sees them; other signals only guide a human moderator; no advertising profiles.
- `Your rights`: access, rectification, erasure, restriction, objection, portability, withdrawal of consent; in-account routes; one month, extendable by two; free of charge; complaint to the Commission for Personal Data Protection (CPDP). State that ending a paid membership stops member-only features but leaves the account and **basic access** in place.
- `Children`: guardian control under the child-safety policy; registration closed until opened.
- `If something goes wrong`: breach handling, 72-hour CPDP notification decision, notification of high-risk individuals, no detail that would compromise an investigation.
- `Complaints`: CPDP, address and website; court; write to `{contact}` first.
- `Changes`: notice before material changes; version and date.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "privacy is a full"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts
git commit -m "docs(legal): rewrite privacy notice as a full GDPR notice" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: Cookie policy

**Files:**
- Modify: `content/legal.ts` (the `cookies` entry)
- Modify: `tests/unit/policies.test.ts`
- Verify: `tests/e2e/policies.spec.ts`

**Interfaces:**
- Consumes: the four cookie names and lifetimes enforced by the existing Playwright test.
- Produces: cookie text that names all four cookies and their real flags.

- [ ] **Step 1: Write the failing test**

```ts
test("cookies describe the functional cookie accurately", () => {
  const text = legalDraft("cookies", defaultSettings());
  for (const name of ["mad.session_token", "mad.two_factor", "mad.state", "mad-theme"]) expect(text).toContain(name);
  expect(text).toContain("SameSite=Lax");
  expect(text).toContain("not HttpOnly");
  expect(text).not.toContain("to be confirmed");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "functional cookie"`
Expected: FAIL, because "SameSite=Lax" and "not HttpOnly" are absent.

- [ ] **Step 3: Rewrite the `cookies` entry**

Keep the existing structure: `Why you see no cookie banner`, `The cookies we use`, `Other companies`, `How to remove them`, `If this changes`.

Add:

- A sentence: the three sign-in/security cookies are `HttpOnly`, `SameSite`, and on the live site `Secure` with the `__Secure-` prefix.
- A sentence: `mad-theme` is `SameSite=Lax`, is **not HttpOnly** and is not Secure, because the page must be able to set it without a server round trip; it contains only `light`, `dark` or `system`.
- The table retains the four names and lifetimes: session token 14 days after last visit, two-factor 10 minutes, state 5 minutes, theme 1 year.
- The statement that no local or session storage is used, and no advertising, cross-site tracking, pixels or fingerprinting. Vercel measures aggregate page views and speed without cookies.
- The third-party redirects to Stripe and to Google/Apple.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "functional cookie"`
Expected: PASS.

Run: `bun run test:e2e -- tests/e2e/policies.spec.ts`
Expected: PASS, or note the environment prerequisite if a production build is needed.

- [ ] **Step 5: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts
git commit -m "docs(legal): make the cookie policy match the cookies actually set" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: Subscription terms

**Files:**
- Modify: `content/legal.ts` (the `subscriptions` entry)
- Modify: `tests/unit/policies.test.ts`

**Interfaces:**
- Consumes: `legalDraft("subscriptions", settings)` and the `{grace}` interpolation already supplied by `legalDraft`.
- Produces: VAT and membership-ending wording that Task 9 checks.

- [ ] **Step 1: Write the failing test**

```ts
test("subscriptions state VAT, withdrawal and what ending means", () => {
  const text = legalDraft("subscriptions", defaultSettings());
  expect(text).toContain("do not include VAT");
  expect(text).toContain("Any VAT that applies");
  expect(text).toContain("basic access");
  expect(text).toContain("14 days");
  expect(text).toContain("Confirm withdrawal here");
  expect(text).not.toContain("to be confirmed");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "state VAT"`
Expected: FAIL, because "do not include VAT" and "basic access" are absent.

- [ ] **Step 3: Rewrite the `subscriptions` entry**

Use: `What you pay for`, `Before you can pay`, `Price and VAT`, `How the agreement is made`, `Renewal`, `Cancelling`, `When a paid membership ends`, `Your right of withdrawal`, `Refunds`, `If a payment fails`, `If we change a price`, `Members under 18`, `Problems`.

Content requirements:

- `Price and VAT`: prices in euros, **do not include VAT**; any VAT that applies is shown before confirmation, together with the total at that point; no hidden fees.
- `How the agreement is made`: starts when Stripe confirms; access opens only after the verified webhook; receipts under Membership.
- `When a paid membership ends`: cancellation takes effect at period end; member-only features stop; account and **basic access** remain; reviews, replies, reports and disputes stay available; the approved application remains so the person can subscribe again without applying anew. Do not say the database role is revoked.
- `Your right of withdrawal`: 14 days for consumers; `/withdraw` and the button text **Confirm withdrawal here**; statement, confirmation email, 14-day refund; professionals such as agencies have no statutory withdrawal right but can cancel.
- `If a payment fails`: keep the existing `{grace}` interpolation; explain Stripe retries and card update; membership ends if payment does not succeed.
- `Members under 18`: verified guardian subscribes and is the contracting party.
- `Problems`: `{contact}` first; consumer forum and CPDP for data matters.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "state VAT"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts
git commit -m "docs(legal): update subscription terms for VAT and membership ending" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 5: Review policy

**Files:**
- Modify: `content/legal.ts` (the `reviews` entry)
- Modify: `tests/unit/policies.test.ts`

**Interfaces:**
- Consumes: the existing `{replyDays}` and `{minimumReviews}` interpolations.
- Produces: moderation wording that agrees with the privacy notice and terms.

- [ ] **Step 1: Write the failing test**

```ts
test("reviews disclose automatic refusal before human moderation", () => {
  const text = legalDraft("reviews", defaultSettings());
  expect(text).toContain("refused automatically");
  expect(text).toContain("reply");
  expect(text).toContain("appeal");
  expect(text).toContain("payment");
  expect(text).not.toContain("to be confirmed");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "automatic refusal"`
Expected: FAIL, because the current text says software only marks text.

- [ ] **Step 3: Rewrite the `reviews` entry**

Use: `Who may review whom`, `How we check that a review is genuine`, `What to write about`, `What is never allowed`, `Automatic checks and moderation`, `What happens before publication`, `Replies`, `How scores are calculated`, `Disputes`, `Appeals`, `Changing or withdrawing a review`, `Misuse`, `Payment has no influence`.

Content requirements:

- `Automatic checks and moderation`: contact details and comments on appearance are **refused automatically** before a person sees them; other signals only mark text for a human; a person makes every decision about publication, rejection, restriction or removal.
- `What is never allowed`: appearance, body, weight, age, ethnicity, health, beliefs, sexuality, relationships, private life, contact details, threats, discrimination, unsupported crime accusations, bought reviews.
- `What happens before publication`: every review read by a moderator; rejection reason; guardian approval for under-18 writers; reply window of `{replyDays}`; nothing published early or held back for being negative.
- `Disputes`: grounds and process, review stays visible unless serious harm, decision with reasons and policy basis.
- `Appeals`: each side once; a different reviewer; `{contact}` if something goes wrong.
- `Payment has no influence`: never pay to publish, change, hide, move or remove a review.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "automatic refusal"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts
git commit -m "docs(legal): align review policy with automatic text refusal" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 6: Conduct guidelines

**Files:**
- Modify: `content/legal.ts` (the `conduct` entry)
- Modify: `tests/unit/policies.test.ts`

**Interfaces:**
- Consumes: nothing beyond `legalDraft`.
- Produces: enforcement wording consistent with terms.

- [ ] **Step 1: Write the failing test**

```ts
test("conduct explains retaliation and the enforcement ladder", () => {
  const text = legalDraft("conduct", defaultSettings());
  expect(text).toContain("retaliation");
  expect(text).toContain("suspended");
  expect(text).toContain("closed");
  expect(text).not.toContain("to be confirmed");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "enforcement ladder"`
Expected: FAIL if the current text lacks the exact ladder wording required below.

- [ ] **Step 3: Rewrite the `conduct` entry**

Use: `Be honest`, `Be respectful`, `Protect confidences`, `No retaliation`, `What agencies commit to`, `What we commit to`, `What happens after a breach`, `Tell us`.

Content requirements:

- `No retaliation`: cancelling bookings, withholding money, spreading rumours, telling others not to work with someone, threatening a bad review, offering inducements. Report it, including outside MAD.
- `What happens after a breach`: table with Note / Content rejected or removed / Features limited / Account suspended / Account closed; serious cases can go straight to closure; reasons and a second look.
- `Tell us`: Report on the page or `{contact}`; no disclosure of the reporter; emergency services first.
- Use `{contact}` at least once.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "enforcement ladder"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts
git commit -m "docs(legal): tighten conduct guidelines and enforcement wording" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 7: Child and guardian safety policy

**Files:**
- Modify: `content/legal.ts` (the `child-safety` entry)
- Modify: `tests/unit/policies.test.ts`

**Interfaces:**
- Consumes: `legalDraft`, the `ADULT_AGE` value of 18.
- Produces: child-safety wording consistent with the privacy notice.

- [ ] **Step 1: Write the failing test**

```ts
test("child safety states the age gate and reporting routes", () => {
  const text = legalDraft("child-safety", defaultSettings());
  expect(text).toContain("112");
  expect(text).toContain("116 111");
  expect(text).toContain("guardian");
  expect(text).toContain("registration");
  expect(text).not.toContain("to be confirmed");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "age gate"`
Expected: FAIL if the exact reporting wording is absent.

- [ ] **Step 3: Rewrite the `child-safety` entry**

Keep: `When young people can join`, `A parent or guardian comes first`, `What the guardian decides`, `What others never see`, `No contact through MAD.`, `No profiling`, `At 18`, `Advice for guardians`, `Report a concern`.

Content requirements:

- State that registration for under-18s is closed until a legal review and the guardian process are approved.
- `112` emergency number; `116 111` child helpline; `116 000` missing children.
- Dedicated child-safety contact via `{contact}`; do not send abuse images; give them to the police.
- No age, date of birth, city, school, address, contact details, guardian or travel plans of a young member are shown.
- Guardian controls consents, visibility, reviews, relationships, reports and payment.
- Use `{contact}` at least once.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "age gate"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts
git commit -m "docs(legal): complete child and guardian safety policy" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 8: Data requests policy

**Files:**
- Modify: `content/legal.ts` (the `data-requests` entry)
- Modify: `tests/unit/policies.test.ts`

**Interfaces:**
- Consumes: the rights tooling documented in `lib/domain/privacy.ts`, `lib/domain/data-export.ts` and `lib/domain/erasure.ts`.
- Produces: retention wording that Task 9 compares with `privacy`.

- [ ] **Step 1: Write the failing test**

```ts
test("data requests explain the deadline, authority and shared retention wording", () => {
  const text = legalDraft("data-requests", defaultSettings());
  expect(text).toContain("one month");
  expect(text).toContain("Commission for Personal Data Protection");
  expect(text).toContain("only as long as needed for the purposes described and for any period the law requires");
  expect(text).not.toContain("to be confirmed");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "deadline, authority"`
Expected: FAIL, because the CPDP name and shared retention phrase are absent.

- [ ] **Step 3: Rewrite the `data-requests` entry**

Keep: `If you have an account`, `If you have no account`, `For someone under 18`, `What happens next`, `Before an account can be deleted`, `What we cannot delete`, `If you want removal from the directory`, `If you are not satisfied`.

Content requirements:

- Rights table mapping access, correction, deletion, restriction, consent withdrawal and portability to the in-account route, and objection to the `{contact}` route because no automatic objection request kind exists.
- One-month deadline, two-month extension with explanation, free of charge, identity checks limited to what is needed.
- Erasure blockers: running membership, open disputes/appeals, guardian of a young member.
- Records that survive erasure: reviews and decisions, submitted financial reports, consents, invoices, audit log; shared retention phrase.
- Complaint route to the Commission for Personal Data Protection (CPDP), address and website, and to the courts.
- `{contact}` for requests without an account.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "deadline, authority"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts
git commit -m "docs(legal): complete the data requests policy" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 9: Cross-policy guards and descriptions

**Files:**
- Modify: `tests/unit/policies.test.ts`
- Modify: `messages/en/legal.ts` (only if descriptions fall outside 110–160 characters)
- Verify: all eight `content/legal.ts` entries

**Interfaces:**
- Consumes: every policy rewrite from Tasks 1–8.
- Produces: the global guard tests that prevent regressions.

- [ ] **Step 1: Write the failing global tests**

```ts
test("no public policy leaks an undecided fact or a compliance claim", () => {
  for (const slug of POLICY_SLUGS) {
    const text = legalDraft(slug, defaultSettings());
    expect(text, slug).not.toMatch(/\[|\]|to be confirmed|TBD|GDPR compliant|certified|audited/i);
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/unit/policies.test.ts --test-name-pattern "no public policy|same retention|database role"`
Expected: FAIL on any policy that still contains a placeholder or forbidden phrase.

- [ ] **Step 3: Fix every remaining occurrence**

Run: `rg -n "to be confirmed|\[|\]|TBD|GDPR compliant|certified|audited|role is revoked|role is removed" content/legal.ts`
Remove or rewrite every match in public text. If a fact is undecided, use the agreed generic wording and record the fact in `docs/gdpr/decision-log.md` in Task 12.

- [ ] **Step 4: Verify descriptions**

Run: `bun test tests/unit/policies.test.ts`
Expected: PASS. If any `messages/en/legal.ts` description fails the 110–160 length check, rewrite it until it passes.

- [ ] **Step 5: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts messages/en/legal.ts
git commit -m "docs(legal): guard policies against placeholders and role overclaims" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 10: Internal pack — governance, processing record, bases and retention

**Files:**
- Create: `docs/gdpr/README.md`
- Create: `docs/gdpr/compliance-policy.md`
- Create: `docs/gdpr/record-of-processing.md`
- Create: `docs/gdpr/lawful-bases.md`
- Create: `docs/gdpr/retention-schedule.md`

**Interfaces:**
- Consumes: the schema and domain modules named in the spec.
- Produces: the documents referenced by Tasks 11 and 12.

- [ ] **Step 1: Write `README.md`**

Sections: `Purpose`, `Audience`, `Owner and review cadence`, `How this pack relates to public policies`, `No personal data`, `Document index`.

List all fifteen files, including those created in Tasks 11 and 12. State that public text is published through Admin > Policies only after counsel signs the review checklist.

- [ ] **Step 2: Write `compliance-policy.md`**

Sections: `Controller`, `Principles`, `Accountability`, `Roles and responsibilities`, `Privacy by design and by default`, `Data protection impact assessments`, `Processors`, `International transfers`, `Breach handling`, `Training`, `Monitoring and annual review`.

Map responsibilities to the six staff roles in `lib/domain/constants.ts`: `super_admin`, `membership_reviewer`, `verification_reviewer`, `content_moderator`, `case_reviewer`, `billing_admin`.

- [ ] **Step 3: Write `record-of-processing.md`**

One table row per activity: account and sign-in; applications and verification; guardian and minor data; professional relationships; reviews, replies, disputes and appeals; financial reports; directory listings and claims; saved/viewed agencies; memberships and payments; notifications and email; support and abuse reports; security logs, rate limits and audit; data subject requests; cookies and theme; aggregate page views and speed measured by Vercel without cookies; provider-held data (support inbox, Vercel/Railway logs, Stripe records, email logs, backups).

Columns: Activity / Data categories / Purpose / Lawful basis or Article 9 condition / Controller or processor / Recipients / Transfers / Retention / Security measures.

Mark every lawful basis and Article 9 condition `proposed — counsel to confirm` until the decision log records otherwise.

- [ ] **Step 4: Write `lawful-bases.md`**

Sections: `Article 6 map`, `Article 9 conditions`, `Legitimate interests assessments`, `Consent records`, `Special-category data`, `Controller and processor roles`.

Include LIAs for security and abuse prevention, trust and verification, public directory listings, review publication, aggregate statistics and directory listings built from public sources. State the working assumption that MAD. is controller for review and evidence content. Mark every conclusion for counsel confirmation.

- [ ] **Step 5: Write `retention-schedule.md`**

Columns: Data / Source table or system / Trigger / Proposed period / Status / Owner.

Use these proposals, each marked `proposed — counsel to confirm` unless the code fixes it:

- Sessions: 14 days after last use (code).
- Verification and reset links: 1 hour (code).
- Guardian invitations: 7 days (code).
- Rate-limit counters: 1 day (code).
- Identity, business and professional-proof documents: 12 months after decision or account closure.
- Rejected or withdrawn applications: 12 months after decision.
- Relationship evidence: 12 months after the review decision or relationship end.
- Review and dispute evidence: 12 months after the case closes.
- Financial reports, invoices and accounting records: 10 years under Bulgarian accounting law (proposal).
- Withdrawal requests: 10 years (proposal).
- Audit log: 24 months.
- File access log: 24 months.
- Support cases: 24 months.
- Notifications: 12 months.
- Data requests: 24 months.
- Backups: 30 days (operator to confirm).
- Stripe-held data: per Stripe agreement; customer deletion handled in Stripe (operator action).

State that erased accounts are neutralised as described in `lib/domain/erasure.ts` and that backups age out on the backup cycle.

- [ ] **Step 6: Verify the pack**

Run: `rg -n "to be confirmed|TBD" docs/gdpr`
Expected: matches only where the text explicitly says a status is proposed or counsel must confirm; no empty placeholders.

Run: `rg -n "support@|@example|example\.com" docs/gdpr`
Expected: no personal email addresses except documented role addresses such as `SUPPORT_EMAIL`.

- [ ] **Step 7: Commit**

```bash
git add docs/gdpr
git commit -m "docs(gdpr): add governance, processing record, lawful bases and retention" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 11: Internal pack — operational procedures

**Files:**
- Create: `docs/gdpr/processors-and-transfers.md`
- Create: `docs/gdpr/data-subject-rights.md`
- Create: `docs/gdpr/breach-response.md`
- Create: `docs/gdpr/dpia.md`
- Create: `docs/gdpr/children.md`
- Create: `docs/gdpr/cookies.md`
- Create: `docs/gdpr/security-measures.md`
- Create: `docs/gdpr/dsa.md`

**Interfaces:**
- Consumes: the public policies and Task 10 documents.
- Produces: the operational procedures referenced by the review checklist.

- [ ] **Step 1: Write `processors-and-transfers.md`**

Table columns: Provider / Service / Data shared / Role / DPA status / Sub-processors / Transfer mechanism / TIA / Evidence / Owner. Rows: Vercel, Railway, Stripe, Zoho, Google, Apple. Evidence field may cite `docs/DEPLOY.md`, `docs/PLAN.md` or `operator confirmation`; mark production confirmation and contract status as open.

- [ ] **Step 2: Write `data-subject-rights.md`**

Sections: `Rights and routes`, `Identity verification`, `Deadlines`, `Guardian requests`, `Erasure blockers`, `Exemptions`, `Response templates`, `Logging`.

Map each right to the operations in `lib/domain/privacy.ts` and the export/erasure modules. State the one-month deadline and two-month extension. Include a checklist for a request without an account.

- [ ] **Step 3: Write `breach-response.md`**

Sections: `What counts as a breach`, `Immediate containment`, `Assessment`, `CPDP notification within 72 hours`, `Individual notification`, `Record`, `Post-incident review`, `Contacts and roles`.

Align with `docs/SECURITY.md` incidents: leaked key, account takeover, personal data exposure. Include the decision test for whether notification is required and who approves it.

- [ ] **Step 4: Write `dpia.md`**

Sections: `Screening`, `Processing description`, `Necessity and proportionality`, `Risks to rights and freedoms`, `Safeguards`, `Residual risk`, `Decision and sign-off`, `Review date`.

Screen the review platform, evidence handling, guardian and under-18 processing, and the public directory. Record whether a DPIA is mandatory and why. Mark sign-off open until counsel decides.

- [ ] **Step 5: Write `children.md`**

Sections: `Age gate`, `Guardian verification`, `Consent matrix`, `Visibility defaults`, `No contact`, `Retention`, `Age-out`, `Reporting`, `Open decision`.

Map the consent matrix to `REQUIRED_CONSENTS` in `lib/domain/constants.ts`: `account` and `data_processing` required; `profile_visibility`, `financial_reports`, `reviews` optional. State that registration remains closed.

- [ ] **Step 6: Write `cookies.md`**

Table columns: Name / Purpose / Set by / Lifetime / Classification / Flags / Change control. Rows: `mad.session_token`, `mad.two_factor`, `mad.state`, `mad-theme`. State that no local or session storage, advertising or fingerprinting is used, and that Vercel measures aggregate page views and speed without cookies.

- [ ] **Step 7: Write `security-measures.md`**

Sections: `Access control`, `Authentication`, `Files`, `Transport and cookies`, `Logging`, `Rate limiting`, `Secrets`, `Backups`, `Monitoring`, `Gaps`.

Map each measure to repository evidence and name the gaps: no virus scanning, no error tracking, backups and monitoring to be switched on, no automated evidence-retention job.

- [ ] **Step 8: Write `dsa.md`**

Sections: `Service classification`, `Notice and action`, `Statements of reasons`, `Internal complaint handling`, `Out-of-court dispute settlement`, `Transparency reporting`, `Micro and small enterprise exemptions`, `Decision`.

Record the assessment without asserting applicability; counsel decides. Cross-reference the terms reporting section.

- [ ] **Step 9: Verify the pack**

Run: `rg -n "^## " docs/gdpr/*.md`
Expected: every file has at least the sections named above.

Run: `rg -n "to be confirmed|TBD" docs/gdpr`
Expected: matches only where the status is explicitly proposed or counsel-gated.

- [ ] **Step 10: Commit**

```bash
git add docs/gdpr
git commit -m "docs(gdpr): add processors, rights, breach, DPIA and security procedures" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 12: Decision log and review checklist

**Files:**
- Create: `docs/gdpr/decision-log.md`
- Create: `docs/gdpr/review-checklist.md`

**Interfaces:**
- Consumes: every open fact identified in the spec and Tasks 10–11.
- Produces: the sign-off gate used by the publication workflow.

- [ ] **Step 1: Write `decision-log.md`**

Table columns: # / Decision / Why it matters / Owner / Status / Target date / Resolution.

Rows, all starting `open` except where the operator has decided:

1. Statutory DPO required? Public contact remains `SUPPORT_EMAIL`.
2. EU representative required? Assumed no.
3. Email provider and DPA. `docs/PLAN.md` says Zoho; confirm production.
4. DPAs and SCCs for Vercel, Railway, Stripe, Zoho, Google, Apple.
5. Article 6 bases and Article 9 conditions.
6. Controller or processor for user content. Working assumption: controller.
7. DSA applicability.
8. VAT display. Decided: prices exclude VAT; any VAT that applies is shown before confirmation. A tax-inclusive total requires Stripe Tax to be enabled; counsel to confirm consumer-law sufficiency.
9. Retention periods in the schedule.
10. Accounting retention under Bulgarian law.
11. Liability, governing law and forum.
12. CPDP notifications before launch.
13. DPIA mandatory? Who signs?
14. Under-18 registration opening.
15. Controller name and address in each policy; founder disclosure.

- [ ] **Step 2: Write `review-checklist.md`**

Sections: `Counsel review`, `Publication`, `Product dependencies`, `Indexing`, `Record keeping`.

Checklist items: policy slug, version, reviewer, date, changes, approval; publication in Admin > Policies; `legallyReviewed` true only after approval; confirm role-lifecycle wording matches shipped behaviour; confirm no placeholders; confirm the public contact is `SUPPORT_EMAIL`.

- [ ] **Step 3: Verify**

Run: `rg -n "open|decided" docs/gdpr/decision-log.md`
Expected: every row has a status.

Run: `rg -n "\- \[ \]" docs/gdpr/review-checklist.md`
Expected: checklist boxes exist.

- [ ] **Step 4: Commit**

```bash
git add docs/gdpr
git commit -m "docs(gdpr): add decision log and counsel review checklist" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 13: Update launch and security documentation

**Files:**
- Modify: `docs/LAUNCH.md`
- Modify: `docs/SECURITY.md`

**Interfaces:**
- Consumes: the suite and decision log.
- Produces: launch gates that point at the new documents.

- [ ] **Step 1: Update `docs/LAUNCH.md`**

Replace the single "A lawyer reviews all eight policies" item with:

- `[ ] Counsel reviews the eight policies in content/legal.ts against docs/gdpr/decision-log.md.`
- `[ ] The internal GDPR pack in docs/gdpr/ is complete and the review checklist is signed.`
- `[ ] DPIA screening and any required DPIA are approved.`
- `[ ] Retention periods in docs/gdpr/retention-schedule.md are confirmed and the code's retention jobs match them.`
- `[ ] Price display states that prices exclude VAT and shows any applicable VAT before confirmation; Stripe Tax is configured if a tax-inclusive total is promised.`
- `[ ] Public contact is SUPPORT_EMAIL.`

Remove the old generic retention and legal-review bullets that these replace.

- [ ] **Step 2: Update `docs/SECURITY.md`**

In `If something goes wrong`, add: `Follow docs/gdpr/breach-response.md. Keep the time of discovery; the CPDP decision is due within 72 hours.` Add a cross-reference to `docs/gdpr/security-measures.md` in `Known limits`.

- [ ] **Step 3: Verify**

Run: `rg -n "docs/gdpr" docs/LAUNCH.md docs/SECURITY.md`
Expected: both files reference the pack.

- [ ] **Step 4: Commit**

```bash
git add docs/LAUNCH.md docs/SECURITY.md
git commit -m "docs: wire launch and security checklists to the GDPR pack" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 14: Final verification

**Files:**
- Verify: all changed files.

**Interfaces:**
- Consumes: every task.
- Produces: the evidence that the suite is ready for counsel.

- [ ] **Step 1: Run policy unit tests**

Run: `bun test tests/unit/policies.test.ts`
Expected: PASS, including the global guard tests.

- [ ] **Step 2: Run browser policy tests**

Run: `bun run test:e2e -- tests/e2e/policies.spec.ts`
Expected: PASS, or record the build/server prerequisite if the environment cannot run Playwright.

- [ ] **Step 3: Run type and lint checks**

Run: `bun run typecheck`
Expected: no errors.

Run: `bun run lint`
Expected: no errors.

- [ ] **Step 4: Run the placeholder and overclaim sweep**

Run: `rg -n "to be confirmed|\[|\]|TBD|GDPR compliant|certified|audited|role is revoked|role is removed" content/legal.ts docs/gdpr`
Expected: no matches in `content/legal.ts`; in `docs/gdpr`, only explicit status labels such as `proposed — counsel to confirm`.

- [ ] **Step 5: Manual consistency review**

Read `privacy` and `data-requests` side by side. Confirm:

- The shared retention phrase appears in both.
- The rights routes and deadlines agree.
- The CPDP name and complaint route agree.
- The account-deletion blockers agree.

Read `terms`, `subscriptions` and `privacy` side by side. Confirm:

- Basic access is described the same way.
- Member-only features stop at membership end.
- No text claims the database role is revoked.
- VAT wording is identical.

- [ ] **Step 6: Check the decision log is complete**

Open `docs/gdpr/decision-log.md` and confirm every row has an owner and a status. Confirm no public policy asserts an open item as settled.

- [ ] **Step 7: Commit any final fixes**

```bash
git add content/legal.ts messages/en/legal.ts tests/unit/policies.test.ts docs
git commit -m "docs: final GDPR suite consistency and verification" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

If there is nothing to commit, report that the tree is clean.
