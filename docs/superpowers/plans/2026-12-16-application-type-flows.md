# Application Type Flows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each application type (model, agency, photographer, brand) its own indexable public landing page and entry flow, carry the chosen role through auth straight to its form, group the in-app chooser by type, and put a prominent mobile Apply CTA on the home page.

**Architecture:** Six existing member roles stay canonical; four presentation groups (`model`, `agency`, `photographer`, `brand`) are defined once in `lib/domain/constants.ts`. New public pages under `app/(public)/apply` reuse `pageMetadata`, `livePrices`, the public components and the existing `/app/apply/[role]` forms. Role intent travels as an encoded `next=/app/apply/<role>` through the existing auth pages, and `/app` redirects accounts with no roles, applications, wards or staff roles to `/app/apply`.

**Tech Stack:** Next.js 16 App Router, React server components, next-intl, Drizzle/Postgres, Playwright e2e, Bun unit tests, existing Tailwind design system.

**Spec:** `docs/superpowers/specs/2026-12-16-application-type-flows-design.md`

## Global Constraints

- Role keys: `freelance_model`, `represented_model`, `mother_agency`, `local_agency`, `photographer`, `brand_client`; groups: `model` (`freelance_model`, `represented_model`), `agency` (`mother_agency`, `local_agency`), `photographer` (`photographer`), `brand` (`brand_client`), in that order.
- Public URLs: `/apply` and `/apply/<role>`; in-app form URLs unchanged at `/app/apply/<role>`.
- SEO test contract for every public page: exactly one `h1`; title 13–75 chars; one description 71–170 chars; self canonical; unique title/description/og:image; share image is a 1200×630 PNG; at least one JSON-LD block with `@context: "https://schema.org"`; every internal link returns status < 400.
- Role metadata values (use verbatim):
  - `/apply` metaTitle: `Apply for membership: model, photographer or agency`; metaDescription: `Apply for membership on MAD. as a model, photographer, agency or brand: compare what reviewers need and start the right application.`
  - `freelance_model` title/H1/cta: `Apply as a freelance model`; metaTitle: `Apply as a freelance model — MAD. Model Agencies Directory`; metaDescription: `Apply as a freelance model on MAD. Not represented by a mother agency? Here is what you need and how a reviewer checks your application.`
  - `represented_model` title/H1/cta: `Apply as a represented model`; metaTitle: `Apply as a represented model — MAD. Model Agencies Directory`; metaDescription: `Apply as a represented model on MAD. Show your mother agency and representation, then review agencies and track bookings and payments.`
  - `mother_agency` title/H1/cta: `Apply as a mother agency`; metaTitle: `Apply as a mother agency — MAD. Model Agencies Directory`; metaDescription: `Apply as a mother agency on MAD. Tell us about your agency, its markets and your authority to represent models.`
  - `local_agency` title/H1/cta: `Apply as a local agency`; metaTitle: `Apply as a local agency — MAD. Model Agencies Directory`; metaDescription: `Apply as a local agency on MAD. Claim an existing listing or create one, show your business details, and join the directory.`
  - `photographer` title/H1/cta: `Apply as a photographer`; metaTitle: `Apply as a photographer — MAD. Model Agencies Directory`; metaDescription: `Apply as a photographer on MAD. Share your portfolio, experience with models and proof of professional work for review.`
  - `brand_client` title/H1/cta: `Apply as a brand or client`; metaTitle: `Apply as a brand or client — MAD. Model Agencies Directory`; metaDescription: `Apply as a brand or client on MAD. Share your company details, website and proof of business to review models’ conduct.`
- Group titles: `model` = `Model`, `agency` = `Agency`, `photographer` = `Photographer`, `brand` = `Brand or client`.
- Group intros (`apply.groups`): `model`: `You want to research agencies, read reviews and keep track of bookings and payments.`; `agency`: `You run or represent an agency that works with models.`; `photographer`: `You work with models and want to document their professional conduct.`; `brand`: `You book models for campaigns, shoots or other commercial work.`
- Guardian note copy: `If you are under 18, a parent or legal guardian has to agree first. We check their identity and they become the main contact for your account.`
- Format and inspect every internal `next` value with `encodeURIComponent`; `safeNext` remains the validator for incoming `next`.
- Never hard-code prices; use `livePrices(settings)` and `ROLE_PRODUCT[role]` with the existing `apply` price strings.
- Do not change `lib/auth/*`, OAuth providers, form fields, APIs, application statuses or admin pages.
- No new UI libraries or design components; reuse `PublicTitle`, `Split`, `Paragraphs`, `WRAP`, `ButtonLink`, `Notice`, `JsonLd`, `Badge`, `PageHeader`, `Panel`.
- Read `node_modules/next/dist/docs/` for anything unfamiliar before writing page code (see `AGENTS.md`). Keep code comment-free unless a comment is genuinely non-obvious.
- Translations live in `messages/en/apply.ts` and `messages/en/public.ts`; existing keys used by `/app/apply`, home and membership must keep their current text and accessible names.
- Run commands from the repo root. Unit tests: `bun test tests/unit`. Typecheck: `bun run typecheck`. E2E requires a production build: `bun run build && bunx playwright test <spec>`. Postgres must be running for e2e.

## Review Focus

- A crawler must not have `/apply` or `/apply/<role>` blocked by the `"/app"` prefix rule in `robots.ts`; `/app/` stays disallowed. Pinned by Task 2's unit test.
- A signed-in applicant whose application is already submitted or approved must get "View application" → `/app/application` from a role landing page, not the form. Pinned in Task 4 by extending `applications.spec.ts`.
- The `/app` redirect must only move unattached accounts (no roles, applications, wards or staff roles); applicants, active members, guardians and staff must still reach `/app`. Pinned in Task 8 (`applications.spec.ts` assertion after submit; existing member/filter tests must stay green).
- Unknown role paths and malformed share-card paths (`/apply/nothing`, `/og/page/apply/nothing`, `/og/page/apply/<role>/extra`) must return 404, not 500 or a fallback card. Pinned in Task 4's `seo.spec.ts` additions.
- Role intent must survive sign-up ↔ sign-in switching and direct email-verification links; `/sign-up?next=<role form>` must land on that form after registration, and a fresh sign-in must land on `/app/apply`. Pinned in Task 8's `apply-flow.spec.ts`.

---

### Task 1: Shared application-type grouping

**Files:**
- Modify: `lib/domain/constants.ts`
- Test: `tests/unit/application-types.test.ts`

**Interfaces:**
- Produces: `APPLICATION_TYPES: readonly [{ key: "model" | "agency" | "photographer" | "brand"; roles: readonly MemberRole[] }]` in this order; `ApplicationType` union; `APPLICATION_PATHS: readonly string[]` = `["/apply", "/apply/freelance_model", ...]` covering all six roles.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from "bun:test";
import { APPLICATION_PATHS, APPLICATION_TYPES, MEMBER_ROLES } from "../../lib/domain/constants";

test("every member role has exactly one application type", () => {
  expect(APPLICATION_TYPES.map((type) => type.key)).toEqual(["model", "agency", "photographer", "brand"]);
  expect(APPLICATION_TYPES.flatMap((type) => [...type.roles])).toEqual([...MEMBER_ROLES]);
});

test("application paths cover the chooser and every role", () => {
  expect(APPLICATION_PATHS).toHaveLength(7);
  expect(APPLICATION_PATHS[0]).toBe("/apply");
  expect(APPLICATION_PATHS).toContain("/apply/photographer");
  expect(APPLICATION_PATHS).toContain("/apply/brand_client");
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bun test tests/unit/application-types.test.ts`
Expected: FAIL because `APPLICATION_TYPES` and `APPLICATION_PATHS` are not exported.

- [ ] **Step 3: Add the constants to `lib/domain/constants.ts`**

```ts
export const APPLICATION_TYPES = [
  { key: "model", roles: ["freelance_model", "represented_model"] },
  { key: "agency", roles: ["mother_agency", "local_agency"] },
  { key: "photographer", roles: ["photographer"] },
  { key: "brand", roles: ["brand_client"] },
] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number]["key"];
export const APPLICATION_PATHS: readonly string[] = ["/apply", ...MEMBER_ROLES.map((role) => `/apply/${role}`)];
```

Place after `MEMBER_ROLES`/`MemberRole` so the roles type is available.

- [ ] **Step 4: Run the test to confirm it passes**

Run: `bun test tests/unit/application-types.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/domain/constants.ts tests/unit/application-types.test.ts
git commit -m "feat: group member roles into application types"
```

---

### Task 2: Allow `/apply` in robots.txt

**Files:**
- Modify: `app/robots.ts`
- Test: `tests/unit/robots.test.ts`

**Interfaces:**
- Consumes: `isIndexable()`, `absolute()` (unchanged).
- Produces: indexable robots rules with `allow: ["/", "/api/media/", "/apply"]` and `disallow: ["/app/", "/admin", "/guardian", "/api/", "/design"]`.

- [ ] **Step 1: Write the failing test**

```ts
import { afterEach, expect, test } from "bun:test";
import robots from "../../app/robots";

const saved = {
  SITE_URL: process.env.SITE_URL,
  VERCEL: process.env.VERCEL,
  VERCEL_ENV: process.env.VERCEL_ENV,
};
afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("the public apply pages are allowed while the member app stays disallowed", () => {
  process.env.SITE_URL = "https://modelagenciesdirectory.com";
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  const result = robots();
  const rules = result.rules as { allow: string[]; disallow: string[]; sitemap: string };
  const blocks = (path: string) => rules.disallow.some((prefix) => path.startsWith(prefix));
  expect(blocks("/apply")).toBe(false);
  expect(blocks("/apply/freelance_model")).toBe(false);
  expect(blocks("/app/apply")).toBe(true);
  expect(rules.allow).toContain("/apply");
  expect(rules.sitemap).toBe("https://modelagenciesdirectory.com/sitemap.xml");
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bun test tests/unit/robots.test.ts`
Expected: FAIL because `"/apply"` starts with the `"/app"` disallow prefix.

- [ ] **Step 3: Narrow the disallow rule in `app/robots.ts`**

Change the indexable return to:

```ts
return { rules: { userAgent: "*", allow: ["/", "/api/media/", "/apply"], disallow: ["/app/", "/admin", "/guardian", "/api/", "/design"], sitemap: absolute("/sitemap.xml") } };
```

Leave the `!isIndexable()` branch (`Disallow: /`) unchanged. The `/app` root keeps its `X-Robots-Tag: noindex` header from `next.config.ts`.

- [ ] **Step 4: Run the test to confirm it passes**

Run: `bun test tests/unit/robots.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/robots.ts tests/unit/robots.test.ts
git commit -m "fix: stop robots rules from blocking /apply"
```

---

### Task 3: Public `/apply` chooser and translation copy

**Files:**
- Modify: `messages/en/apply.ts`
- Modify: `messages/en/public.ts`
- Modify: `lib/seo.ts`
- Modify: `app/og/[kind]/[...slug]/route.tsx`
- Create: `app/(public)/apply/page.tsx`
- Test: `tests/e2e/apply-flow.spec.ts` (new file)
- Test: `tests/e2e/public.spec.ts` (add `/apply` to `PAGES`)

**Interfaces:**
- Consumes: `APPLICATION_TYPES` (Task 1), `pageMetadata`, `breadcrumbs`, `livePrices`, `ROLE_PRODUCT`, `formatPrice`, `labels.role.<role>`, `apply.choose.<role>`, `apply.title`, `apply.intro`, `apply.start`, `apply.priceMonthly/priceFree/priceUnconfirmed`.
- Produces:
  - `messages/en/apply.ts` adds `groups.<key>.{ title, intro }`.
  - `messages/en/public.ts` adds `apply` with the global-constraint metadata values plus `whoTitle`, `needTitle`, `nextTitle`, `priceTitle`, `nothingYet`, `otherTitle`, `allTypes`, `signInPrompt`, `signIn`, `guardianNote`, and `roles.<role>.{ metaTitle, metaDescription, title, cta, lead, who: string[], need: string[] }`. The chooser reuses the existing `apply.title` and `apply.intro` strings rather than duplicating them. `cta` equals the role's title per global constraints. `who` is 2–3 sentences; `need` is 4–6 bullets matching the role's actual fields in `lib/forms/application-fields.ts`.
  - `lib/seo.ts` adds `webPage(name: string, description: string, path: string)` returning `{ "@context": "https://schema.org", "@type": "WebPage", name, description, url: absolute(path), inLanguage: "en" }`.
  - `/og/page/apply` returns 200 with title = `apply.title`; other segment counts for `page` remain 404 until Task 4.

- [ ] **Step 1: Write the failing e2e test**

Create `tests/e2e/apply-flow.spec.ts`:

```ts
import { expect, test } from "@playwright/test";
import { newVisitor } from "./helpers";

const ROLE_LINKS: Array<[role: string, name: string]> = [
  ["freelance_model", "Apply as a freelance model"],
  ["represented_model", "Apply as a represented model"],
  ["mother_agency", "Apply as a mother agency"],
  ["local_agency", "Apply as a local agency"],
  ["photographer", "Apply as a photographer"],
  ["brand_client", "Apply as a brand or client"],
];

test("the public apply page groups account types and links each role", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const response = await page.goto("/apply");
  expect(response!.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Apply for membership" })).toBeVisible();
  for (const name of ["Model", "Agency", "Photographer", "Brand or client"]) {
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
  }
  for (const [role, name] of ROLE_LINKS) {
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("href", `/apply/${role}`);
  }
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts`
Expected: 404 on `/apply`.

- [ ] **Step 3: Add translations and the `webPage` helper**

Add `groups` and all `public.apply` keys/role copy from Global Constraints. Keep existing keys in both files unchanged. Add `webPage` in `lib/seo.ts` next to `breadcrumbs`. Add `apply: "apply"` to `PAGES` in `app/og/[kind]/[...slug]/route.tsx` (the existing `page` length check of 1 still rejects `apply/<role>` until Task 4).

- [ ] **Step 4: Create `app/(public)/apply/page.tsx`**

Server component modelled on `app/(public)/about/page.tsx` + `app/(public)/membership/page.tsx`:

- `generateMetadata`: `pageMetadata({ title: publicT("metaTitle"), description: publicT("metaDescription"), path: "/apply", share: { kind: "page", slug: "apply", title: applyT("title") } })`.
- Fetch `apply` (title, intro, choose, start, price strings), `public.apply`, `labels.role`, `settings`; compute `livePrices(settings)`.
- Render `WRAP` container, `JsonLd` for `breadcrumbs` Home → Apply and `JsonLd` for `webPage(applyT("title"), publicT("metaDescription"), "/apply")`, then `PublicTitle` with `applyT("title")` and `applyT("intro")`.
- Render one `<section aria-labelledby={`group-${type.key}`}>` per `APPLICATION_TYPES`: `h2` group title, group intro paragraph, then a `<ul>` of role rows.
- Each row: `h3` role label, `applyT(`choose.${role}`)`, price (`null` → `priceUnconfirmed`; `0` → `priceFree`; else `priceMonthly` with `formatPrice`), and `ButtonLink variant="secondary" href={`/apply/${role}`}` labelled `public.apply.roles.<role>.cta`.
- End with links to `/membership` and `/how-it-works` using existing site nav labels.

- [ ] **Step 5: Update public accessibility test and run tests**

Add `"/apply"` to `PAGES` in `tests/e2e/public.spec.ts`.

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts tests/e2e/public.spec.ts`
Expected: PASS (accessibility scan of `/apply` in both themes passes; chooser test passes).

- [ ] **Step 6: Commit**

```bash
git add messages/en/apply.ts messages/en/public.ts lib/seo.ts "app/og/[kind]/[...slug]/route.tsx" "app/(public)/apply/page.tsx" tests/e2e/apply-flow.spec.ts tests/e2e/public.spec.ts
git commit -m "feat: add public apply chooser grouped by account type"
```

---

### Task 4: Public role landing pages and role share cards

**Files:**
- Create: `app/(public)/apply/[role]/page.tsx`
- Modify: `app/og/[kind]/[...slug]/route.tsx`
- Modify: `messages/en/public.ts` only if any role copy from Task 3 is missing
- Test: `tests/e2e/apply-flow.spec.ts`
- Test: `tests/e2e/seo.spec.ts`
- Test: `tests/e2e/public.spec.ts`
- Test: `tests/e2e/applications.spec.ts` (one assertion for submitted application state)

**Interfaces:**
- Consumes: `MEMBER_ROLES`, `MODEL_ROLES`, `ApplicationType`, `APPLICATION_PATHS`, `applicationFields` field knowledge, `getActor`, `getDb`, `myApplications`, `livePrices`, `ROLE_PRODUCT`, `formatPrice`, `safeNext`-validated paths, `public.apply`, `apply`, `public.how.join`, `MODEL_ROLES.includes(role)`.
- Produces: `app/(public)/apply/[role]/page.tsx`; OG route serves `/og/page/apply` and `/og/page/apply/<role>` and 404s everything else.

- [ ] **Step 1: Write the failing tests**

Append to `tests/e2e/apply-flow.spec.ts`:

```ts
test("role landing pages explain the role and send signed-out visitors to sign-up with the role", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/apply/photographer");
  await expect(page.getByRole("heading", { level: 1, name: "Apply as a photographer", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Start application", exact: true })).toHaveAttribute(
    "href",
    `/sign-up?next=${encodeURIComponent("/app/apply/photographer")}`,
  );
  await expect(page.getByRole("link", { name: "Sign in to continue your application", exact: true })).toHaveAttribute(
    "href",
    `/sign-in?next=${encodeURIComponent("/app/apply/photographer")}`,
  );
  await page.goto("/apply/freelance_model");
  await expect(page.getByText(/parent or legal guardian/)).toBeVisible();
});

test("an unknown role landing page is not found", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  expect((await page.goto("/apply/nothing"))!.status()).toBe(404);
});
```

Add a signed-in state test:

```ts
test("a signed-in visitor without an application goes to the role form", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await register(page, newEmail("signed-in-landing"), "Synthetic Applicant");
  await page.goto("/apply/freelance_model");
  await expect(page.getByRole("link", { name: "Start application", exact: true })).toHaveAttribute("href", "/app/apply/freelance_model");
});
```

Import `register` and `newEmail` from `./helpers`.

In `tests/e2e/seo.spec.ts`:
- Add `"/apply"` and all six `"/apply/<role>"` paths to `PAGES`.
- Add `"/apply/nothing"`, `"/og/page/apply/nothing"` and `"/og/page/apply/freelance_model/extra"` to the 404 assertions.

In `tests/e2e/public.spec.ts`, add `"/apply/freelance_model"`, `"/apply/photographer"` and `"/apply/brand_client"` to `PAGES` (representative role layouts).

In `tests/e2e/applications.spec.ts`, after the first application submission reaches `/app/application`, add:

```ts
await page.goto("/apply/freelance_model");
await expect(page.getByRole("link", { name: "View application", exact: true })).toHaveAttribute("href", "/app/application");
await page.goto("/app/application");
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts tests/e2e/seo.spec.ts`
Expected: FAIL — role pages 404.

- [ ] **Step 3: Implement `app/(public)/apply/[role]/page.tsx`**

- Validate role with `(MEMBER_ROLES as readonly string[]).includes(role)`; call `notFound()` otherwise. In `generateMetadata`, return `{}` for invalid roles; otherwise `pageMetadata` with `path: \`/apply/${role}\``, `public.apply.roles.<role>.metaTitle/metaDescription`, and `share: { kind: "page", slug: \`apply/${role}\`, title: t("title") }`.
- Page: fetch `public.apply`, `public.apply.roles.<role>`, `labels.role`, `apply`, `settings`, `site.nav`, `labels` (or `legal.titles`), `public.how`, and `getActor()` in parallel; then `livePrices(settings)`.
- Auth-dependent primary action: signed out → `/sign-up?next=${encodeURIComponent(`/app/apply/${role}`)}` with `apply.start`, plus sign-in link `/sign-in?next=...` labelled `public.apply.signIn`; signed in → load `myApplications(getDb(), actor.userId)` and find this role: if absent or status in `draft`, `info_requested`, `rejected`, `withdrawn` link `/app/apply/${role}` with `apply.start` (or `apply.continue` when a draft/editable application exists); otherwise link `/app/application` with `apply.view`.
- Render `WRAP`, two `JsonLd` blocks (breadcrumbs Home → Apply → role label; `webPage(title, lead, path)`), `PublicTitle` (role `title`, `lead`), primary `ButtonLink` and signed-out sign-in link. Signed-in users also get a link to `/membership#${role}`.
- Sections using `Split` + `Paragraphs`/`ul`: `whoTitle` + `who`, `needTitle` + `need`, `priceTitle` + price using the same `null`/`0`/monthly wording + `nothingYet` and `/membership#${role}` link, `nextTitle` + the `public.how.join` steps (`t.raw("public.how.join")` or `how.raw("join")` as `Array<{ title: string; body: string }>`) with a link to `/how-it-works`, and `otherTitle` with links `/apply` (`allTypes`), `/trust`, `/legal/privacy`.
- Model roles (`MODEL_ROLES.includes(role)`): render a `Notice` with `guardianNote`, or `apply.form.minorsClosed` when `!settings["minors.registration_open"] || settings["minors.minimum_age"] === null`. Photographer/agency/brand roles must not show it.
- No client components, no forms; signed-out rendering must not call `getDb()`.

- [ ] **Step 4: Extend the OG route**

In `app/og/[kind]/[...slug]/route.tsx`:
- Allow `slug.length <= 2` for `kind === "page"` only when `first === "apply"` (keep `place` at 2, others at 1).
- For `page` first `"apply"`: one segment → `[(await getTranslations("apply"))("title"), SITE]`; two segments → return `null` unless `MEMBER_ROLES.includes(second as MemberRole)`, else `[(await getTranslations(\`public.apply.roles.${second}\`))("title"), SITE]`.
- Unknown role, extra segments and `/og/page/nothing` keep returning 404.

- [ ] **Step 5: Run the tests to confirm they pass**

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts tests/e2e/seo.spec.ts tests/e2e/public.spec.ts`
Expected: PASS. Confirm the SEO test covers metadata lengths, unique images, canonical, JSON-LD and internal links for `/apply` and all six role pages.

- [ ] **Step 6: Commit**

```bash
git add "app/(public)/apply/[role]/page.tsx" "app/og/[kind]/[...slug]/route.tsx" messages/en/public.ts tests/e2e/apply-flow.spec.ts tests/e2e/seo.spec.ts tests/e2e/public.spec.ts tests/e2e/applications.spec.ts
git commit -m "feat: add public role landing pages for applications"
```

---

### Task 5: Sitemap and llms.txt coverage

**Files:**
- Modify: `app/sitemap.ts`
- Modify: `app/llms.txt/route.ts`
- Test: `tests/e2e/seo.spec.ts`

**Interfaces:**
- Consumes: `APPLICATION_PATHS` (Task 1), `MEMBER_ROLES`, `absolute`, `labels.role`, `apply.choose`.
- Produces: `/llms.txt` lists `/apply` and each `/apply/<role>`; sitemap includes `APPLICATION_PATHS` in both configured and unconfigured branches.

- [ ] **Step 1: Write the failing test**

In `tests/e2e/seo.spec.ts`, extend the static-files test:

```ts
const llms = await (await request.get("/llms.txt")).text();
expect(llms).toContain("(/apply)");
expect(llms).toContain("/apply/freelance_model");
expect(llms).toContain("/apply/brand_client");
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bun run build && bunx playwright test tests/e2e/seo.spec.ts --grep "share pictures exist"`
Expected: FAIL — `/llms.txt` has no apply links.

- [ ] **Step 3: Update `app/sitemap.ts`**

Import `APPLICATION_PATHS`. In `isConfigured()` branch, spread `APPLICATION_PATHS.map((path) => ({ url: absolute(path) }))` into the returned sitemap. In the not-configured branch, spread the same paths into the returned `pages` list.

- [ ] **Step 4: Update `app/llms.txt/route.ts`**

Fetch `apply` (`getTranslations("apply")`), `labels` (`getTranslations("labels")`), and existing translations in parallel. Add after `## Pages`:

```ts
"## Apply", "",
link(applyT("title"), "/apply"),
...MEMBER_ROLES.map((role) => `${link(labels(`role.${role}`), `/apply/${role}`)}: ${applyT(`choose.${role}`)}`),
"",
```

Import `MEMBER_ROLES` from `lib/domain/constants`.

- [ ] **Step 5: Run the test to confirm it passes**

Run: `bun run build && bunx playwright test tests/e2e/seo.spec.ts --grep "share pictures exist"`
Expected: PASS. Then run `bun run typecheck`.

Note: local e2e uses a non-indexable host, so `/sitemap.xml` intentionally returns an empty list there; do not assert sitemap contents in local e2e. Verify the sitemap branch by code review/typecheck.

- [ ] **Step 6: Commit**

```bash
git add app/sitemap.ts "app/llms.txt/route.ts" tests/e2e/seo.spec.ts
git commit -m "feat: list application landing pages in sitemap and llms.txt"
```

---

### Task 6: Entry points — home mobile CTA, role links, header and membership

**Files:**
- Modify: `app/(public)/page.tsx`
- Modify: `components/site/chrome.tsx`
- Modify: `app/(public)/membership/page.tsx`
- Test: `tests/e2e/apply-flow.spec.ts`

**Interfaces:**
- Consumes: `public.apply.roles.<role>.cta`, existing `public.home.apply`, `site.nav.apply`, `ButtonLink`.
- Produces: home hero primary Apply button to `/apply`; home role rows link to `/apply/<role>` with accessible names `Apply as a <role>`; header/nav Apply links to `/apply`; membership Apply buttons to `/apply/<role>`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/e2e/apply-flow.spec.ts`:

```ts
test("home shows a primary apply button above the fold on a phone and links roles to landing pages", async ({ browser }) => {
  const page = await (await newVisitor(browser, { viewport: { width: 360, height: 740 } })).newPage();
  await page.goto("/");
  const apply = page.locator("main").getByRole("link", { name: "Apply for membership", exact: true });
  await expect(apply).toHaveAttribute("href", "/apply");
  const box = (await apply.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(740);
  await expect(page.locator("main").getByRole("link", { name: "Apply as a freelance model", exact: true })).toHaveAttribute("href", "/apply/freelance_model");
  await expect(page.locator("main").getByRole("link", { name: "Apply as a photographer", exact: true })).toHaveAttribute("href", "/apply/photographer");
});

test("header and membership apply links point at the role-first flow", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/membership");
  await expect(page.getByRole("link", { name: "Apply as freelance model", exact: true })).toHaveAttribute("href", "/apply/freelance_model");
  await expect(page.getByRole("banner").getByRole("link", { name: "Apply", exact: true })).toHaveAttribute("href", "/apply");
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts --grep "home shows|header and membership"`
Expected: FAIL — links point to `/sign-up` and role rows are not links.

- [ ] **Step 3: Update the home page**

In `app/(public)/page.tsx`:
- Fetch translations for role CTAs (`getTranslations("public.apply.roles")`) alongside existing translations.
- In the hero, directly under the intro and before the search form, place a primary `ButtonLink href="/apply"` with existing `t("apply")` ("Apply for membership", full-width on small screens via `w-full sm:w-auto`) and the existing "How it works" link beside it; remove the old small text-link row below the search form.
- In the roles section list, make each role heading a `Link` to `/apply/<role>` with `aria-label={roleCta(`${role}.cta`)}` (visible text stays `labels(role)`), keeping description and price unchanged.
- Change the closing section Apply `ButtonLink` href from `/sign-up` to `/apply`.

- [ ] **Step 4: Update header/nav and membership**

- `components/site/chrome.tsx`: replace the three signed-out `"/sign-up"` hrefs (desktop nav account item, desktop `ButtonLink`, mobile header `Link`) with `"/apply"`; leave signed-in `/app` links unchanged.
- `app/(public)/membership/page.tsx`: change each role's Apply button `href` from `/sign-up?next=...` to `/apply/${role}`; keep its aria-label.

- [ ] **Step 5: Run the tests to confirm they pass**

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts tests/e2e/public.spec.ts tests/e2e/seo.spec.ts`
Expected: PASS (including accessibility and no-dead-link checks on `/` and `/membership`).

- [ ] **Step 6: Commit**

```bash
git add "app/(public)/page.tsx" components/site/chrome.tsx "app/(public)/membership/page.tsx" tests/e2e/apply-flow.spec.ts
git commit -m "feat: route public apply CTAs into the role-first flow"
```

---

### Task 7: Group the in-app chooser by application type

**Files:**
- Modify: `app/app/apply/page.tsx`
- Test: `tests/e2e/apply-flow.spec.ts`
- Test: `tests/e2e/applications.spec.ts` (existing flow must keep passing)

**Interfaces:**
- Consumes: `APPLICATION_TYPES` (Task 1), `apply.groups`, existing per-role `myApplications`/`livePrices`/status/editable logic.
- Produces: `/app/apply` renders group sections with `h2` headings and intro paragraphs, preserving existing role row content and aria-labels (`Start application: Freelance model`, etc.).

- [ ] **Step 1: Write the failing test**

Append to `tests/e2e/apply-flow.spec.ts`:

```ts
test("the in-app chooser groups roles by application type", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await register(page, newEmail("chooser"), "Synthetic Chooser");
  await page.goto("/app/apply");
  for (const name of ["Model", "Agency", "Photographer", "Brand or client"]) {
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Start application: Freelance model", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Start application: Photographer", exact: true })).toBeVisible();
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts --grep "in-app chooser"`
Expected: FAIL — no group headings.

- [ ] **Step 3: Update `app/app/apply/page.tsx`**

Replace the flat `MEMBER_ROLES.map` list with `APPLICATION_TYPES.map`: each type renders a `<section aria-labelledby={`group-${type.key}`}>` with an `h2` (`t(`groups.${type.key}.title`)`) and intro paragraph (`t(`groups.${type.key}.intro`)`), then the existing role `<ul>` with rows unchanged (same status/price/editable/action logic and aria-label expressions). Keep the page's single `h1` from `PageHeader`.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts tests/e2e/applications.spec.ts`
Expected: PASS; existing "freelance model: apply, answer a question, get approved" flow still finds `Start application: Freelance model`.

- [ ] **Step 5: Commit**

```bash
git add app/app/apply/page.tsx tests/e2e/apply-flow.spec.ts
git commit -m "feat: group the in-app application chooser by account type"
```

---

### Task 8: Auth hand-off, post-login redirect and fallbacks

**Files:**
- Modify: `app/app/page.tsx`
- Modify: `app/(auth)/sign-up/page.tsx`
- Modify: `app/(auth)/verify-email/page.tsx`
- Modify: `components/auth/social-buttons.tsx`
- Test: `tests/e2e/apply-flow.spec.ts`
- Test: `tests/e2e/auth.spec.ts`
- Test: `tests/e2e/policies.spec.ts`
- Test: `tests/e2e/member.spec.ts`
- Test: `tests/e2e/applications.spec.ts`
- Test: `tests/staging/auth-links.spec.ts`

**Interfaces:**
- Consumes: `safeNext`, `getActor`, `myApplications`, `wardsOf`, `actor.staffRoles`, `encodeURIComponent`.
- Produces: `/app` redirects to `/app/apply` only when `actor.roles.length === 0 && applications.length === 0 && wards.length === 0 && actor.staffRoles.length === 0`; sign-up ↔ sign-in links keep `next`; verify-email resend uses `callbackURL: safeNext(query.next, "/app/apply")`; social `errorCallbackURL` is `/sign-in?next=${encodeURIComponent(next)}`.

- [ ] **Step 1: Write the failing tests**

Extend the import in `tests/e2e/apply-flow.spec.ts` to `import { newEmail, newVisitor, register, signIn } from "./helpers";`, then append:

```ts
test("a role landing page carries the chosen role through sign-up to its form", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  await page.goto("/apply/photographer");
  await page.getByRole("link", { name: "Start application", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-up\?next=%2Fapp%2Fapply%2Fphotographer/);
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute(
    "href",
    `/sign-in?next=${encodeURIComponent("/app/apply/photographer")}`,
  );
  await register(page, newEmail("role-flow"), "Synthetic Photographer", "/app/apply/photographer");
  await expect(page).toHaveURL(/\/app\/apply\/photographer$/);
  await expect(page.getByRole("button", { name: "Submit application" })).toBeVisible();
});

test("signing in without an application opens the application chooser", async ({ browser }) => {
  const page = await (await newVisitor(browser)).newPage();
  const email = newEmail("fresh-login");
  await register(page, email, "Synthetic Fresh Applicant");
  const other = await (await newVisitor(browser)).newPage();
  await signIn(other, email);
  await expect(other).toHaveURL(/\/app\/apply$/);
});
```

Update existing tests for the new post-login destination of accounts with no application/role:
- `tests/e2e/auth.spec.ts`: the final assertions in the two-factor test and the two `sign-in never sends people to another site` assertions change from `/app$` / `pathname === "/app"` to `/app/apply$` / `pathname === "/app/apply"`.
- `tests/e2e/policies.spec.ts`: the post-two-factor URL expectation becomes `/\/app\/apply$/`.
- `tests/e2e/member.spec.ts`: the pre-application section that `page.goto("/app")` now expects `/\/app\/apply$/`, the same tab list (`Home`, `Application`, `Notifications`, `Menu`), and a visible `Start application: Freelance model` link instead of `Choose account type`.
- `tests/staging/auth-links.spec.ts`: update the two `/\/app$/` assertions after password/backup-code sign-in to `/\/app\/apply$/`.
- `tests/e2e/applications.spec.ts`: after the first successful submission, add `await page.goto("/app"); await expect(page).toHaveURL(/\/app$/);` (an account with an application is not redirected), then continue the flow.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts tests/e2e/auth.spec.ts`
Expected: FAIL — sign-up→sign-in link loses `next`, `/app` does not redirect, existing tests see `/app` instead of `/app/apply`.

- [ ] **Step 3: Implement the changes**

- `app/app/page.tsx`: import `redirect` from `next/navigation`; immediately after `wards`/`applications` are loaded (before rendering), add:
  ```ts
  if (actor.roles.length === 0 && applications.length === 0 && wards.length === 0 && actor.staffRoles.length === 0) redirect("/app/apply");
  ```
- `app/(auth)/sign-up/page.tsx`: keep `query` from `await searchParams`; keep `next = safeNext(query.next, "/app/apply")`; change the bottom sign-in link to `href={query.next ? \`/sign-in?next=${encodeURIComponent(next)}\` : "/sign-in"}`.
- `app/(auth)/verify-email/page.tsx`: accept `{ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }`, compute `const next = safeNext((await searchParams).next, "/app/apply")`, and pass `extra={{ callbackURL: next }}`.
- `components/auth/social-buttons.tsx`: change `errorCallbackURL: "/sign-in"` to ``errorCallbackURL: `/sign-in?next=${encodeURIComponent(next)}` ``.
- Do not change `lib/auth/*` or the sign-in default destination.

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts tests/e2e/auth.spec.ts tests/e2e/policies.spec.ts tests/e2e/member.spec.ts tests/e2e/applications.spec.ts`
Expected: PASS.

- [ ] **Step 5: Run the full unit tests and typecheck**

Run: `bun test tests/unit && bun run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add app/app/page.tsx "app/(auth)/sign-up/page.tsx" "app/(auth)/verify-email/page.tsx" components/auth/social-buttons.tsx tests/e2e/apply-flow.spec.ts tests/e2e/auth.spec.ts tests/e2e/policies.spec.ts tests/e2e/member.spec.ts tests/e2e/applications.spec.ts tests/staging/auth-links.spec.ts
git commit -m "feat: carry application role through auth and land new accounts in apply"
```

---

## Final verification

- `bun test tests/unit && bun run typecheck`
- `bun run build && bunx playwright test tests/e2e/apply-flow.spec.ts tests/e2e/applications.spec.ts tests/e2e/public.spec.ts tests/e2e/seo.spec.ts tests/e2e/auth.spec.ts tests/e2e/policies.spec.ts tests/e2e/member.spec.ts`
- Confirm no diff in `app/api/files/[id]/route.ts` (pre-existing local modification) or any auth/OAuth configuration.
