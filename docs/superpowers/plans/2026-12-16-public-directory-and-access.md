# Public Directory, Gated Access, Combined Auth and Multi-Role Entry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make agencies, models, photographers and brands publicly browsable through four summary-only directory tabs, gate every other profile detail behind active membership for all roles symmetrically, add a single combined `/auth` page and header CTA, point logos and `/app` to the directory, and expose a way to start another role's application.

**Architecture:** Public summary queries select only public columns (name, country, image, path key) and drive `/agencies`, `/models`, `/photographers`, `/brands`, their summary profile pages, public agency country pages and the reduced public agency API. Active members are redirected to gated `/app` detail pages; permission matrix browse/read rows become `"yes"` for all six roles, with new brand account and brand/photographer detail pages. `/auth` folds sign-in and sign-up into one page while `/sign-in` and `/sign-up` redirect to it. `/app` and `/app/application` gain links to `/app/apply`.

**Tech Stack:** Next.js 16 App Router, React server components, next-intl, Drizzle/Postgres, Zod, Playwright e2e, Bun unit/integration tests, existing Tailwind design system.

**Spec:** `docs/superpowers/specs/2026-12-16-public-directory-and-access-design.md`

## Global Constraints

- Public summary fields: agency logo (`logoFileId`), `name`, `country`; model profile photo (`profileImageFileId`), full `professionalName`, `country`; photographer profile photo, full `professionalName`, `country`; brand profile image (`profileImageFileId`), `companyName`, `country`. No other member fields in public HTML, metadata, Open Graph, JSON-LD, API responses or share cards.
- Public visibility: agency `listed = true`; model `visibility = "members"`, owner not suspended, **not under 18** (age from `model_private.date_of_birth` with existing `ageOn`/`today` in `lib/domain/dates.ts`); photographer `visibility = "members"`, owner not suspended, active `photographer` user role; brand owner not suspended, active `brand_client` user role. Private/suspended/revoked/minor profiles are hidden from public summaries and public media (minors remain member-visible where they qualify today).
- Public routes: lists `/agencies`, `/models`, `/photographers`, `/brands`; summary profiles `/agencies/[slug]`, `/models/[slug]`, `/photographers/[userId]`, `/brands/[userId]`; country place pages `/agencies/in/<country>` only (city depth 404). Public API: `GET /api/v1/agencies` and `GET /api/v1/agencies/:slug` return summary only with `q` name + `country` + `page` filters.
- Active members with any role and active membership see full details of every type; paywall targets: signed-out → `/auth?next=<encoded path>`; signed-in with approved role but inactive membership → `/app/membership`; signed-in with applications but no approved role → `/app/application`; signed-in with no role or application → `/app/apply`.
- Permission matrix: `browse_directory`, `read_agency_reviews`, `browse_models`, `browse_photographers` and new `browse_brands` are `"yes"` for all six roles; `save_and_compare`, `review_agency`, `review_model`, `submit_report`, `view_insights`, `claim_agency` keep existing rules/settings. `authorize`/`decide` already require `activeRoles` for `"yes"` rows.
- Summary profile pages carry `robots: { index: false, follow: true }` (via `pageMetadata({ index: false })`); list pages and country pages are indexable. City place pages and existing agency profile URLs are removed from `sitemap.xml`; country pages are indexable when `country.indexed >= PLACE_MINIMUM` (drop the old `cities.length > 1` condition).
- SEO test contract for listed public pages: one `h1`; title 13–75 chars after the root `%s | MAD.` template; one description 71–170 chars; self canonical; unique title/description/og:image; share image 1200×630 PNG; one+ JSON-LD with `https://schema.org` context; every internal link status <400.
- Public list copy (use verbatim): tab labels `Agencies`, `Models`, `Photographers`, `Brands`; page headings `Agency directory`, `Model directory`, `Photographer directory`, `Brand directory`; meta titles `Model agency directory: search by name and country`, `Model directory: search models by name and country`, `Photographer directory: search photographers by name and country`, `Brand directory: search brands and clients by name and country`. Paywall title `Full profile for members`. Paywall CTA labels: `Sign in or apply` (auth), `View membership` (membership), `View application` (application), `Apply for membership` (apply). Shared search labels: `Name`, `Country`, `Any country`, `Search`, `Clear search`. Section/paywall copy must stay within SEO description lengths (71–170 chars) and be unique per page.
- Auth `/auth` lives under `app/(auth)` (inherits noindex), uses `safeNext` for `next` (sign-in default `/app`, sign-up default `/app/apply`), preserves `error` and `verified` notices on sign-in, keeps social sign-in (`requestSignUp` + terms in sign-up), terms checkbox, verification done notice, and 2FA redirect (`/two-factor?next=...`). `/sign-in` and `/sign-up` redirect to `/auth` preserving query. Header signed-out CTA: single button/link with label `Sign in or apply` → `/auth` (desktop, mobile, drawer). Logos in `components/site/chrome.tsx` and `components/site/member-shell.tsx` link to `/agencies`.
- Media: `openImage` may serve agency logos for listed agencies, adult visible model photos, visible photographer photos and visible brand photos publicly (`isPublic: true`); member `browse_*` access and private-file logging/rules stay; minors never public.
- No database migrations/schema changes. No changes to application forms/statuses/unique `(user_id, role)` constraint. Code comment-free unless genuinely non-obvious; English messages only in `messages/en`.
- Local e2e needs a migrated private/temporary Postgres (shared `mad_test` lacks migration 0004); existing pre-known local `public.spec.ts` sitemap assertion from the previous environment may be superseded by Task 6’s updated sitemap tests. Run focused tests while iterating; typecheck and unit suite before each commit.

## Review Focus

- Gated data must never leak in public summary pages/API/media/metadata (including description/city/reviews/representative/portfolio/campaigns/minor names). Pinned by Task 2 integration/unit tests, Task 3/4 e2e HTML assertions, Task 5 API tests and Task 6 media/SEO tests.
- Under-18 models must be absent from public lists, public summary profiles, public API/media and sitemap-facing data while staying visible to active members. Pinned in Task 2, Task 4 and Task 6 tests.
- Active member redirects vs signed-in paywall destinations must match account state (active/unpaid/applicant/no-account) and never loop. Pinned in Task 4 e2e tests.
- City place URLs must 404, agency profile URLs vanish from sitemap, country pages index by the new threshold, and existing internal links still resolve. Pinned in Task 6 SEO/public tests.
- `/auth` must not lose `next`, error/verified query, social error callback, sign-up verification notice or 2FA flow when `/sign-in`/`/sign-up` redirect; open redirects must remain blocked. Pinned in Task 8 auth/apply-flow tests.
- Starting a second role application must not overwrite the first. Pinned in Task 10 e2e test.

---

### Task 1: Symmetric permission matrix and facets

**Files:**
- Modify: `lib/permissions/matrix.ts`
- Modify: `lib/ui/facets.ts`
- Test: `tests/unit/permissions.test.ts`
- Test: `tests/unit/facets.test.ts`
- Test: `tests/e2e/filters.spec.ts` (update role-exclusion expectations; full e2e run deferred to Task 7)

**Interfaces:**
- Consumes: `CAPABILITIES`, `MATRIX`, `decide`, `actor()` test helper.
- Produces: `browse_brands` capability (`"yes"` for all roles); `browse_directory`, `read_agency_reviews`, `browse_models`, `browse_photographers` all `"yes"` for all six roles; `modelFacetKeys` returns `MODEL_FACET_KEYS` for model roles and existing role variants otherwise; `photographerFacetKeys` returns `PHOTOGRAPHER_FACET_KEYS` for model roles.

- [ ] **Step 1: Write failing unit tests**

In `tests/unit/permissions.test.ts`, update `EXPECTED` so:
```
browse_directory:      "Y Y Y Y Y Y",
read_agency_reviews:   "Y Y Y Y Y Y",
save_and_compare:      "Y Y Y Y C C",
browse_models:         "Y Y Y Y Y Y",
browse_photographers:  "Y Y Y Y Y Y",
browse_brands:         "Y Y Y Y Y Y",
```
(keep other rows unchanged) and add a test that all six roles can `browse_brands`, `browse_models`, `browse_photographers`, `browse_directory`, `read_agency_reviews`; keep the existing unpaid gate test (`activeRoles: []` → `membership_inactive`).

In `tests/unit/facets.test.ts`, add:
```ts
import { MODEL_ROLES } from "../../lib/domain/constants";
import { modelFacetKeys, photographerFacetKeys } from "../../lib/ui/facets";
test("model roles get usable model and photographer facets", () => {
  for (const role of MODEL_ROLES) {
    expect(modelFacetKeys([role])).toContain("country");
    expect(photographerFacetKeys([role])).toContain("country");
  }
  expect(modelFacetKeys(["photographer"])).toContain("workedWithMe");
});
```

- [ ] **Step 2: Run unit tests to confirm failure**

Run: `bun test tests/unit/permissions.test.ts tests/unit/facets.test.ts`
Expected: FAIL on matrix rows/new capability and model-role facets.

- [ ] **Step 3: Implement matrix and facet changes**

In `lib/permissions/matrix.ts`, add `"browse_brands"` to `CAPABILITIES`, set the five browse/read rows to `"yes"` for every role, and leave other capabilities/settings untouched. In `lib/ui/facets.ts`, change `modelFacetKeys` so model roles return `MODEL_FACET_KEYS` (photographer keeps `MODEL_FACET_KEYS_FOR_PHOTOGRAPHER`, others `MODEL_FACET_KEYS`), and `photographerFacetKeys` returns `PHOTOGRAPHER_FACET_KEYS` for every role.

Update `tests/e2e/filters.spec.ts` test "a model cannot open either list" to reflect that model roles can now open both lists (check visible rows/menu links instead of redirects to `/app`).

- [ ] **Step 4: Run unit tests to confirm pass**

Run: `bun test tests/unit/permissions.test.ts tests/unit/facets.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/permissions/matrix.ts lib/ui/facets.ts tests/unit/permissions.test.ts tests/unit/facets.test.ts tests/e2e/filters.spec.ts
git commit -m "feat: make profile browsing capabilities symmetric for all roles"
```

---

### Task 2: Public summary domain queries and public media access

**Files:**
- Create: `lib/domain/public-directory.ts`
- Modify: `lib/domain/files.ts`
- Test: `tests/integration/public-directory.test.ts` (new)
- Test: `tests/integration/pictures.test.ts` (update media expectations)
- Test: `tests/e2e/fixtures.ts` (extend/add member fixtures: `sampleBrandProfile`, optional `dateOfBirth` in `sampleModelProfile`)

**Interfaces:**
- `PUBLIC_MEMBER_TYPES = ["agency", "model", "photographer", "brand"] as const`; `PublicMemberType`; `PUBLIC_DIRECTORY_PAGE_SIZE = 24`.
- `PublicSummary { type: PublicMemberType; id: string; slug: string | null; key: string; name: string; country: string; imageFileId: string | null }`.
- `publicSummaryFilterSchema = z.object({ q: z.string().trim().max(100).optional(), country: z.string().length(2).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1) })`.
- `searchPublicDirectory(db: Db, type: PublicMemberType, filter: PublicSummaryFilter): Promise<{ rows: PublicSummary[]; total: number }>`.
- `publicSummary(db: Db, type: PublicMemberType, key: string): Promise<PublicSummary | null>`.
- `publicDirectoryCountries(db: Db, type: PublicMemberType): Promise<string[]>`.
- `publicSummaryPath(summary: Pick<PublicSummary, "type" | "key">): string` → `/agencies/<key>`, `/models/<key>`, `/photographers/<key>`, `/brands/<key>`.
- `publicDirectoryPath(type: PublicMemberType): string` → `/agencies`, `/models`, `/photographers`, `/brands`.
- `memberProfilePath(type: PublicMemberType, key: string): string` → `/app/agencies/<key>`, `/app/models/<key>`, `/app/photographers/<key>`, `/app/brands/<key>`.
- `summaryCapability(type): Capability` (agency → `browse_directory`, model → `browse_models`, photographer → `browse_photographers`, brand → `browse_brands`).
- `paywallTarget(actor: Actor | null, hasApplications: boolean, path: string): { href: string; kind: "auth" | "membership" | "application" | "apply" }` implementing the Global Constraints targets.

- [ ] **Step 1: Write failing integration tests**

Create `tests/integration/public-directory.test.ts` using `tests/integration/setup.ts` (`makeUser`, `makeModel`, `makeAgency`, `db`, etc.) and `schema`:
- creates visible adult model (`visibility: "members"`, DOB `1990-01-01`), private model, suspended model, minor model (`dateOfBirth` under 18), photographer with active role + visible, private photographer, brand with active role, unlisted agency;
- asserts `searchPublicDirectory` returns only visible summaries, excludes private/suspended/minors/unlisted, respects `q`/`country`/`page`, `publicSummary` returns null for hidden keys, `publicSummaryPath`/`publicDirectoryPath`/`memberProfilePath` mappings;
- asserts every returned summary row has only the keys `{ type, id, slug, key, name, country, imageFileId }` (no gated fields);
- asserts `paywallTarget` outputs for null actor, approved-inactive actor, applicant, and roleless actor.
Update/extend `tests/integration/pictures.test.ts`: visible adult model photo returns `isPublic: true` without actor; private/suspended/minor model photo returns `null` without actor (member with `browse_models` can still open model photos per existing rule); visible photographer/brand photos return `isPublic: true`; private/hidden return null.

In `tests/e2e/fixtures.ts`, add `sampleBrandProfile(ownerEmail, options?)` and allow `dateOfBirth` in `sampleModelProfile`.

- [ ] **Step 2: Run integration tests to confirm failure**

Run: `bun test tests/integration/public-directory.test.ts tests/integration/pictures.test.ts`
Expected: FAIL (module/functions missing; media public expectations fail).

- [ ] **Step 3: Implement `lib/domain/public-directory.ts` and `openImage`**

Implement summary selects/queries with the visibility rules from Global Constraints, name/country search and pagination. For models, join `modelPrivate` and filter `lte(modelPrivate.dateOfBirth, cutoff)` where `cutoff = `${Number(today().slice(0, 4)) - 18}${today().slice(4)}`` (matches `ageOn(dateOfBirth, today()) >= ADULT_AGE`). For photographers/brands, join `users`/`userRoles` and require `revokedAt is null`, `suspendedAt is null`; photographer also `visibility = "members"`. Never select gated columns.

Update `openImage` in `lib/domain/files.ts`: agency logo public when listed (existing); model image public when visible adult (visibility members, not suspended, not minor); photographer image public when visible rule holds; brand image public when active role + not suspended; `isPublic: true` for these. Preserve member `browse_*` access for model/photographer images (including visible minors, with `isPublic: false`) and existing actor/accessBasis fallback. Update integration expectations.

- [ ] **Step 4: Run integration tests to confirm pass**

Run: `bun test tests/integration/public-directory.test.ts tests/integration/pictures.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/public-directory.ts lib/domain/files.ts tests/integration/public-directory.test.ts tests/integration/pictures.test.ts tests/e2e/fixtures.ts
git commit -m "feat: add public summary directory queries and public profile media access"
```

---

### Task 3: Shared public directory components, translations and four public list tabs

**Files:**
- Create: `components/directory/public-directory-tabs.tsx`
- Create: `components/directory/public-directory-list.tsx`
- Create: `app/(public)/models/page.tsx`, `app/(public)/photographers/page.tsx`, `app/(public)/brands/page.tsx`
- Modify: `app/(public)/agencies/page.tsx`
- Modify: `messages/en/directory.ts`
- Test: `tests/e2e/public-directory.spec.ts` (new)
- Test: `tests/e2e/public.spec.ts` (add list pages; update phone filter test later in Task 6/7)

**Interfaces:**
- Consumes: `searchPublicDirectory`, `publicDirectoryCountries`, `publicDirectoryPath`, `publicSummaryPath`, `PublicSummary`, `PublicMemberType`, `publicSummaryFilterSchema`.
- Produces: `DirectoryTabs({ active }: { active: PublicMemberType })`; `PublicDirectoryList({ type, query }: { type: PublicMemberType; query: Query })`; `PublicDirectoryTabs`/list used by list pages, place pages (Task 6) and summary profile back-link.
- Translations: add `directory.public` namespace with `shared` (`tabs.{agencies,models,photographers,brands}`, `search`, `name`, `country`, `any`, `results`, `clear`, `emptyTitle`, `emptyBody`, `paywallTitle`, `paywallBody`, CTA labels from Global Constraints, `back`) and per-type keys `agencies`, `models`, `photographers`, `brands` each with `{ title, intro, metaTitle, metaDescription, searchPlaceholder, emptyTitle, emptyBody }` using the verbatim values in Global Constraints.

- [ ] **Step 1: Write failing e2e test**

Create `tests/e2e/public-directory.spec.ts`:
- public `/agencies`, `/models`, `/photographers`, `/brands` are 200; each has one `h1` matching the Global Constraints headings; all four tab links (`Agencies`, `Models`, `Photographers`, `Brands`) are present and link to `/agencies`, `/models`, `/photographers`, `/brands`; active tab has `aria-current="page"`.
- using fixtures create one visible agency, one adult visible model, one photographer (with active role), one brand; assert each tab search shows a card with the expected image/name/country and that gated text (e.g. agency description/city, model bio/city, photographer portfolio, brand website/representative) is absent from the public HTML; search by `q` and `country` filters results.
- assert a private model, minor model, suspended member, and brand without role do not appear.

- [ ] **Step 2: Run e2e test and confirm failure**

Run: `E2E_DATABASE_URL=<fresh-migrated-temp-db> bun run build && E2E_DATABASE_URL=<fresh-migrated-temp-db> bunx playwright test tests/e2e/public-directory.spec.ts`
Expected: FAIL (new routes 404, `/agencies` still shows rich content/facets).

- [ ] **Step 3: Implement components, translations and pages**

Build `DirectoryTabs` with semantic nav/links and `aria-current`; `PublicDirectoryList` with a simple GET search form (`q`, country select, submit), result status, summary cards (`img` with alt/width/height only when image exists, name, country name), `Pagination` using `withQuery`; `isConfigured()` guard renders `NotOpen` when unconfigured; pages use `pageMetadata` with `path`, unique `metaTitle`/`metaDescription` from `directory.public.<type>`, share `{ kind: "page", slug: type, title: metaTitle }` (update OG PAGES in Task 5 or this task: add `models`/`photographers`/`brands`/`agencies` mapping to `directory.public.<type>` namespaces so `/og/page/<type>` works; `/og/page/agencies` remains valid). Render breadcrumbs + `webPage` JSON-LD, `PublicTitle`, `DirectoryTabs`, list. Update `/agencies` page to use the new public copy/list instead of `AgencySearch`/rich `PlaceLinks` (keep country links only if needed; Task 6 finalizes places). In this task update the OG route `PAGES` map so `agencies`, `models`, `photographers`, `brands` resolve to `directory.public.<type>` namespaces (`/og/page/<type>` returns the page title). Add pages to `public.spec.ts` PAGES; update the old public phone filter test expectation to the new simple name/country search (no folded filters).

- [ ] **Step 4: Run tests to confirm pass**

Run: `E2E_DATABASE_URL=<fresh-migrated-temp-db> bun run build && E2E_DATABASE_URL=<fresh-migrated-temp-db> bunx playwright test tests/e2e/public-directory.spec.ts tests/e2e/public.spec.ts`
Expected: PASS for new directory tests; update any old assertion tied to rich `/agencies` filters as part of this task.

- [ ] **Step 5: Commit**

```bash
git add components/directory/public-directory-tabs.tsx components/directory/public-directory-list.tsx "app/(public)/models/page.tsx" "app/(public)/photographers/page.tsx" "app/(public)/brands/page.tsx" "app/(public)/agencies/page.tsx" messages/en/directory.ts tests/e2e/public-directory.spec.ts tests/e2e/public.spec.ts
git commit -m "feat: add public directory tabs with summary-only listings"
```

---

### Task 4: Public summary profile pages, paywall prompts and OG share cards

**Files:**
- Create: `components/directory/public-member-summary.tsx`
- Create: `app/(public)/models/[slug]/page.tsx`, `app/(public)/photographers/[userId]/page.tsx`, `app/(public)/brands/[userId]/page.tsx`
- Modify: `app/(public)/agencies/[slug]/page.tsx`
- Modify: `lib/seo.ts` (`ShareCard` kinds)
- Modify: `app/og/[kind]/[...slug]/route.tsx`
- Test: `tests/e2e/public-directory.spec.ts` (profile/paywall/redirect tests)
- Test: `tests/e2e/seo.spec.ts` (add sample summary profiles/cards in Task 6 or here)

**Interfaces:**
- Consumes: `publicSummary`, `publicSummaryPath`, `memberProfilePath`, `summaryCapability`, `paywallTarget`, `can`, `getActor`, `getSettings`, `myApplications`, `countryName`, `pageMetadata`, `breadcrumbs`, `webPage`, `ShareCard`.
- Produces: `PublicMemberSummary({ summary, paywall, backHref })` rendering only image/name/country plus paywall title/body/ButtonLink; summary profile pages; share card kinds `"model" | "photographer" | "brand"` plus changed agency/place lines.

- [ ] **Step 1: Write failing e2e tests**

Extend `tests/e2e/public-directory.spec.ts`:
- signed-out visits each summary profile (`/agencies/<slug>`, `/models/<slug>`, `/photographers/<userId>`, `/brands/<userId>`): 200, `<h1>` is public name, country visible, image rendered if present, paywall title `Full profile for members` visible, CTA `Sign in or apply` href `/auth?next=<encoded path>`, and gated fixture strings are absent from raw HTML (description/city/bio/portfolio/website/representative).
- signed-in active member of a different role (e.g. model viewing agency or brand viewing model) is redirected to the `/app/...` detail path for that summary profile; verify with one cross-role case.
- signed-in approved-but-unpaid account sees paywall CTA `View membership` href `/app/membership`; signed-in applicant/no-role account sees `/app/application` or `/app/apply` as appropriate; hidden/private/minor profile returns 404.
- metadata: rendered `<title>` has single brand suffix, description length 71–170, canonical matches path, noindex robots present; unknown profile 404.

- [ ] **Step 2: Run tests to confirm failure**

Run: `bun run build && bunx playwright test tests/e2e/public-directory.spec.ts`
Expected: FAIL (new routes missing, agency page still rich).

- [ ] **Step 3: Implement summary profile pages, component, OG changes**

Implement shared view and four pages using only `publicSummary` data plus actor; redirect active members via `can(actor, summaryCapability(type), settings)` to `memberProfilePath(type, key)`; compute `paywallTarget` (load `myApplications` only when actor exists and `actor.roles.length === 0`); metadata with restricted title/description templates using only name/country, `index: false`, unique share card; JSON-LD breadcrumbs + `webPage`; no rich agency JSON-LD/Organization rating/description; agency page keeps `isConfigured`/404, redirects active members to `/app/agencies/[slug]`.

Update `lib/seo.ts` `ShareCard` kind union and `app/og/[kind]/[...slug]/route.tsx`: agency card uses `publicSummary` name + country only; add model/photographer/brand kinds resolved through `publicSummary` with title = public name and line = country name; place kind accepts only one segment (country); keep unknown/invalid paths 404.

- [ ] **Step 4: Run tests to confirm pass**

Run: `bun run build && bunx playwright test tests/e2e/public-directory.spec.ts tests/e2e/seo.spec.ts`
Expected: PASS (update SEO test fixtures/pages if needed for new share cards; Task 6 covers final SEO list).

- [ ] **Step 5: Commit**

```bash
git add components/directory/public-member-summary.tsx "app/(public)/models/[slug]/page.tsx" "app/(public)/photographers/[userId]/page.tsx" "app/(public)/brands/[userId]/page.tsx" "app/(public)/agencies/[slug]/page.tsx" lib/seo.ts "app/og/[kind]/[...slug]/route.tsx" tests/e2e/public-directory.spec.ts tests/e2e/seo.spec.ts
git commit -m "feat: add public summary profiles with paywall and share cards"
```

---

### Task 5: Reduce public agency API to summary and update report picker

**Files:**
- Modify: `lib/domain/agencies.ts`
- Modify: `lib/api/dto.ts`
- Modify: `components/finance/report-form.tsx`
- Test: `tests/unit/openapi.test.ts`
- Test: `tests/integration/directory.test.ts`
- Test: `tests/e2e/exposure.spec.ts`

**Interfaces:**
- Consumes: `searchPublicDirectory`, `publicSummary`, `publicSummaryFilterSchema`, `PublicSummary`.
- Produces: public agency DTOs `publicAgencySummaryDto = named("PublicAgency", z.object({ id, slug: text, name: text, country: text, logoFileId: n(id) }))` and `publicAgencyPageDto = named("PublicAgencyPage", z.object({ rows: z.array(publicAgencySummaryDto), total: z.number().int() }))`; public ops `GET /agencies` input `publicSummaryFilterSchema` output `publicAgencyPageDto`; `GET /agencies/:slug` output `publicAgencySummaryDto`.

- [ ] **Step 1: Write failing tests**

Update `tests/integration/directory.test.ts`: create a public summary test asserting `GET /agencies` and `GET /agencies/:slug` expose only `{ id, slug, name, country, logoFileId }` rows/counts, support `q` name + `country` + `page`, never include description/city/kind/markets/website/instagram/reputation/founder/booking fields, and hidden/unlisted agencies are not_found. Move rich search behavior tests (reputation sort, booking verification, facets, exposure) that call public API to call `searchAgencies`/`agencyBySlug` directly from `lib/domain/agencies` (or remove/adjust to member domain behavior); keep write operations tests. Update `tests/unit/openapi.test.ts` to expect public agency schema `PublicAgency` properties only and public operation list unchanged. Update `tests/e2e/exposure.spec.ts` to check no gated agency fields in public API response.

- [ ] **Step 2: Run focused tests to confirm failure**

Run: `bun test tests/unit/openapi.test.ts tests/integration/directory.test.ts`
Expected: FAIL (rich fields still returned/DTO mismatch).

- [ ] **Step 3: Implement summary API and picker**

Replace public agency API ops in `lib/domain/agencies.ts` with summary filter/DTO mapping from `public-directory.ts`; keep rich `searchAgencies`/`agencyBySlug` functions for member pages/tests. Update `lib/api/dto.ts`; check `lib/api/types.ts`/registry derives types. Update `components/finance/report-form.tsx` agency picker type to `Pick<PublicAgencyDto, "id" | "name" | "country">` (or import public type), display name + `countryName(country)` and retain selected `{ id, name }`. Update tests for new contract.

- [ ] **Step 4: Run focused tests to confirm pass**

Run: `bun test tests/unit/openapi.test.ts tests/integration/directory.test.ts && bun run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/agencies.ts lib/api/dto.ts components/finance/report-form.tsx tests/unit/openapi.test.ts tests/integration/directory.test.ts tests/e2e/exposure.spec.ts
git commit -m "feat: restrict public agency API to summary fields"
```

---

### Task 6: Country-only place pages, sitemap/llms cleanup and SEO/public tests

**Files:**
- Modify: `lib/domain/places.ts`
- Modify: `app/(public)/agencies/in/[...place]/page.tsx`
- Modify: `app/sitemap.ts`
- Modify: `app/llms.txt/route.ts`
- Test: `tests/e2e/seo.spec.ts`
- Test: `tests/e2e/public.spec.ts`

**Interfaces:**
- Consumes: `searchPublicDirectory`, `DirectoryTabs`, `PublicDirectoryList`/summary rows, `countryIndexable`, `listedPlaces`, `publicDirectoryPath`, `PUBLIC_MEMBER_TYPES`.
- Produces: country-only place pages; `countryIndexable = (country: CountryPlace) => country.indexed >= PLACE_MINIMUM`; country-level `findPlace` public lookup (city segments rejected at route level); sitemap with list pages and country pages, no city/agency-profile URLs; llms links for directory tabs.

- [ ] **Step 1: Write failing tests**

Update `tests/e2e/seo.spec.ts`:
- PAGES: remove `/agencies/in/italy/milan`; add `/models`, `/photographers`, `/brands`; add sample public summary profile URLs for visible adult model, photographer, brand and agency (create via fixture; assert metadata/canonical/unique share card/JSON-LD/internal links/noindex not required by this test); remove any old rich agency expectations.
- 404 list add `/agencies/in/italy/milan` (with sample city) and keep `/agencies/in/nowhere`; update static noindex check for `/sign-in`/`/sign-up` redirects/Task 8 or include `/auth`; add llms assertions for `/models`, `/photographers`, `/brands`; update `page two of a place` test to a country-level URL (`/agencies/in/portugal?page=2`) canonical; assert sitemap does not contain agency slug or city path when configured (if local sitemap remains empty per existing ruling, test domain helper/indexability via integration/unit; keep code review note).
- `tests/e2e/public.spec.ts`: update sitemap/local assertion for new behavior; ensure city path 404; update/remove old agency filter test; add `/models`, `/photographers`, `/brands` to accessibility PAGES.

Add integration/unit test for `countryIndexable` (drops cities.length >1) and public place lookup rejecting city segment.

- [ ] **Step 2: Run tests to confirm failure**

Run: `bun run build && bunx playwright test tests/e2e/seo.spec.ts tests/e2e/public.spec.ts`
Expected: FAIL (city page still 200, sitemap/llms lacks new pages, metadata missing).

- [ ] **Step 3: Implement place/sitemap/llms changes**

Update `places.ts` indexability and country lookup; update place page to reject `parts.length !== 1` with `notFound`, render `PublicDirectoryTabs active="agency"` + country heading + summary rows/pagination, remove city links/`AgencyRow`/rich ItemList details (names/URLs only are public); metadata/share `place` country only. Update `/agencies` page country links (only country pages). Update `sitemap.ts`: remove `indexedAgencies` and city places; include `/agencies`, `/models`, `/photographers`, `/brands` when their public list has visible profiles (or configured count >0), country places with `countryIndexable`; keep guides/policies/static pages. Update `llms.txt` pages section. Update `tests/e2e/seo.spec.ts`/`public.spec.ts` fixtures for sample profiles/summary pages and expectations. Ensure `seo.spec` internal links all resolve and metadata lengths pass.

- [ ] **Step 4: Run tests to confirm pass**

Run: `bun run build && bunx playwright test tests/e2e/seo.spec.ts tests/e2e/public.spec.ts tests/e2e/public-directory.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/places.ts "app/(public)/agencies/in/[...place]/page.tsx" app/sitemap.ts "app/llms.txt/route.ts" tests/e2e/seo.spec.ts tests/e2e/public.spec.ts tests/integration/places.test.ts
git commit -m "feat: make public place pages country-only and clean sitemap"
```

---

### Task 7: Gated member pages for brands and photographers, symmetric member access

**Files:**
- Create: `lib/domain/brands.ts`
- Create: `app/app/brands/page.tsx`, `app/app/brands/[userId]/page.tsx`, `app/app/photographers/[userId]/page.tsx`
- Modify: `lib/domain/photographers.ts` (add `photographerByUserId`)
- Modify: `app/app/photographers/page.tsx` (link rows to detail)
- Modify: `components/site/member-shell.tsx` (nav item Brands)
- Modify: `messages/en/member.ts`, `messages/en/app.ts`, `messages/en/profile.ts`
- Test: `tests/integration/public-directory.test.ts` / new `tests/integration/brands.test.ts`
- Test: `tests/e2e/member.spec.ts` / `tests/e2e/filters.spec.ts` / new `tests/e2e/member-directory.spec.ts`

**Interfaces:**
- `brandFilterSchema = z.object({ q?: string, country?: string(2), sort: z.enum(["name","newest"]).default("name"), page: coerce int default 1 })`; `PublicBrand` with `{ userId, companyName, country, website, representativeName, position, profileImageFileId, createdAt }`; `searchBrands(db, actor, settings, filter)`, `brandByUserId(db, actor, settings, userId)`, `listedBrandCountries(db)` — all require `authorize(actor, "browse_brands", settings)` and visible brand rule (owner not suspended + active `brand_client` role); `photographerByUserId(db, actor, settings, userId)` requires `browse_photographers` and `memberVisible` rule.
- Pages `/app/brands`, `/app/brands/[userId]`, `/app/photographers/[userId]` require capabilities and render gated full details.

- [ ] **Step 1: Write failing tests**

Integration tests: brand search/detail return full fields for a visible active brand and exclude suspended/revoked/no-role; unauthorized/unpaid actor gets `membership_inactive`/`role_not_allowed`; every role with active membership can call `searchBrands`/`searchPhotographers`/`searchModels`/`searchAgencies` parity test; photographerByUserId returns visible photographer and rejects private/hidden.

E2E:
- verify a member of each role (or representative role grants) can open `/app/agencies`, `/app/models`, `/app/photographers`, `/app/brands`, and detail pages `/app/agencies/<slug>`, `/app/models/<slug>`, `/app/photographers/<userId>`, `/app/brands/<userId>`; brands menu item present; model role can access model/photographer lists (update filters.spec).
- verify unpaid approved member cannot open `/app/models` (paywall/redirect state) while public summary remains accessible.
- member detail pages show gated fields (brand website/representative, photographer portfolio/city) and link back to lists.

- [ ] **Step 2: Run tests to confirm failure**

Run focused unit/integration/e2e as applicable.
Expected: FAIL (routes/domain missing).

- [ ] **Step 3: Implement domain, pages, nav, translations**

Implement `lib/domain/brands.ts`, `photographerByUserId`, pages with proper headings/nav links and visibility rules; add links from `/app/photographers` rows to detail; add member shell `Brands` nav item under research group when `can(actor, "browse_brands", settings)` (and message keys). Update `/app/models`/`/app/photographers` facet behavior tests for model roles. Ensure existing member pages still work for all roles and reviews/write permissions unchanged.

- [ ] **Step 4: Run tests to confirm pass**

Run: focused Playwright (`filters.spec.ts`, `member.spec.ts`, new member-directory spec) + unit/integration/typecheck.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/brands.ts lib/domain/photographers.ts app/app/brands "app/app/photographers/[userId]/page.tsx" app/app/photographers/page.tsx components/site/member-shell.tsx messages/en/member.ts messages/en/app.ts messages/en/profile.ts tests/integration tests/e2e/member.spec.ts tests/e2e/filters.spec.ts tests/e2e/member-directory.spec.ts
git commit -m "feat: add gated brand and photographer member pages and symmetric access"
```

---

### Task 8: Combined `/auth` page and redirects

**Files:**
- Create: `app/(auth)/auth/page.tsx`
- Modify: `app/(auth)/sign-in/page.tsx`, `app/(auth)/sign-up/page.tsx`
- Modify: `components/auth/social-buttons.tsx`
- Modify: `messages/en/auth.ts` (add combined heading/switch keys if needed)
- Modify: `app/(public)/apply/[role]/page.tsx` (role CTA targets `/auth?mode=...`)
- Test: `tests/e2e/auth.spec.ts`
- Test: `tests/e2e/apply-flow.spec.ts`
- Test: `tests/e2e/public.spec.ts`/`seo.spec.ts` if route expectations include `/sign-in`/`/sign-up`

**Interfaces:**
- Consumes: `AuthForm`, `SocialButtons`, `safeNext`, `getActor`, `getTranslations`, `enabledProviders`.
- Produces: `/auth` server page with `mode` (`sign-in` default | `sign-up`), `next` (safeNext fallback `/app` or `/app/apply`), `error`, `verified`; redirect wrappers from `/sign-in` and `/sign-up`; social `errorCallbackURL` → `/auth?mode=<mode>&next=<encoded next>`.

- [ ] **Step 1: Write failing tests**

Extend `tests/e2e/auth.spec.ts` / `apply-flow.spec.ts`:
- `/auth` defaults to sign-in form, has mode switch link to `/auth?mode=sign-up` preserving `next`; `/auth?mode=sign-up` shows Full name + terms checkbox and "Create account"; switch back preserves `next`.
- `/sign-in?next=/app/apply/photographer` and `/sign-up?next=/app/apply/photographer` redirect to `/auth` with mode and `next` preserved; existing `register`/`signIn` flows still work.
- sign-up through `/auth?mode=sign-up&next=/app/apply/photographer` lands on the role form after email confirmation; sign-in with `next` works; error/verified query notices render; open redirect `next=https://evil.example`/`//evil.example` still lands on local `/app/apply` or `/app`.
- role landing page CTAs now point to `/auth?mode=sign-up&next=...` and `/auth?mode=sign-in&next=...`; existing role-flow test updated.
- `/auth`, `/sign-in`, `/sign-up` HTML remain noindex.

- [ ] **Step 2: Run tests to confirm failure**

Run: `bun run build && bunx playwright test tests/e2e/auth.spec.ts tests/e2e/apply-flow.spec.ts`
Expected: FAIL (routes missing/redirect expectations).

- [ ] **Step 3: Implement `/auth`, redirects, social error, role links**

Create `/auth` page under `(auth)` reusing existing `AuthForm`/`SocialButtons`/notices; preserve existing behavior/error codes; redirect wrappers use `URLSearchParams` to forward `mode`, `next`, `error`, `verified` (sign-up forwards `next`). Update social buttons `errorCallbackURL`; update role landing page CTA hrefs and apply-flow tests; update auth tests URL expectations to `/auth` where needed.

- [ ] **Step 4: Run tests to confirm pass**

Run: `bun run build && bunx playwright test tests/e2e/auth.spec.ts tests/e2e/apply-flow.spec.ts tests/e2e/public.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "app/(auth)/auth/page.tsx" "app/(auth)/sign-in/page.tsx" "app/(auth)/sign-up/page.tsx" components/auth/social-buttons.tsx messages/en/auth.ts "app/(public)/apply/[role]/page.tsx" tests/e2e/auth.spec.ts tests/e2e/apply-flow.spec.ts tests/e2e/public.spec.ts
git commit -m "feat: add combined auth page and unify auth redirects"
```

---

### Task 9: Single header CTA, logo destinations and `/app` directory link

**Files:**
- Modify: `components/site/chrome.tsx`
- Modify: `components/site/member-shell.tsx`
- Modify: `app/app/page.tsx`
- Modify: `messages/en/site.ts` (add `nav.auth` = `Sign in or apply`; keep existing keys)
- Test: `tests/e2e/public.spec.ts`, `tests/e2e/member.spec.ts`, `tests/e2e/apply-flow.spec.ts`

**Interfaces:**
- Consumes: `ButtonLink`, `Mark`, `WideMark`, `PageHeader` actions.
- Produces: public header logo → `/agencies`, signed-out single CTA label `Sign in or apply` → `/auth` in desktop button/mobile header/drawer; member shell logo → `/agencies`; `/app` dashboard `PageHeader` action button/link `Directory` → `/agencies`.

- [ ] **Step 1: Write failing e2e tests**

Update/add tests:
- desktop/mobile public header signed-out shows exactly one auth action `Sign in or apply` linking `/auth` (no separate `Sign in` link or `Apply` button in header; mobile drawer account has single `/auth` item); public header logo links `/agencies`; member shell logo links `/agencies`; `/app` dashboard has visible Directory link `/agencies` and it works.
- update `apply-flow.spec.ts` header test that expected `Apply` → `/apply` to new header CTA `/auth`; keep non-header Apply CTAs unchanged.

- [ ] **Step 2: Run tests to confirm failure**

Run: `bun run build && bunx playwright test tests/e2e/public.spec.ts tests/e2e/member.spec.ts tests/e2e/apply-flow.spec.ts --grep "header|logo|directory"`
Expected: FAIL.

- [ ] **Step 3: Implement header/logo/dashboard link changes**

Update `chrome.tsx` (logo href `/agencies`; single signed-out desktop `ButtonLink href="/auth"` with `t("nav.auth")`; mobile signed-out link same; drawer account array single auth item; remove unused `UserIcon` import if no longer used), `member-shell.tsx` logo href `/agencies`, `app/app/page.tsx` PageHeader `actions={<ButtonLink variant="secondary" href="/agencies">{...}</ButtonLink>}` using new translation key `member.home.directory` or `site.nav.directory` (choose existing `t("nav.directory")` from `site`; page can fetch `site` translation). Add messages `site.nav.auth`. Update tests.

- [ ] **Step 4: Run tests to confirm pass**

Run: `bun run build && bunx playwright test tests/e2e/public.spec.ts tests/e2e/member.spec.ts tests/e2e/apply-flow.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/site/chrome.tsx components/site/member-shell.tsx app/app/page.tsx messages/en/site.ts tests/e2e/public.spec.ts tests/e2e/member.spec.ts tests/e2e/apply-flow.spec.ts
git commit -m "feat: point logos and app link to the directory and unify header auth CTA"
```

---

### Task 10: Multi-role application entry points

**Files:**
- Modify: `app/app/page.tsx`
- Modify: `app/app/application/page.tsx`
- Modify: `messages/en/member.ts`, `messages/en/apply.ts`
- Test: `tests/e2e/applications.spec.ts` or new `tests/e2e/apply-flow.spec.ts`

**Interfaces:**
- Consumes: `PageHeader` `actions`, `ButtonLink`, `myApplications`.
- Produces: visible link/button to `/app/apply` on `/app` and `/app/application`; translations `member.home.applyMore` and `apply.status.applyMore` (`Apply for another account type`).

- [ ] **Step 1: Write failing e2e test**

Add test: register a new account, start an application for one role and save a draft/submit; from `/app` click `Apply for another account type` → `/app/apply`; start a second role's application form; `/app/application` still lists both application rows and the first is unchanged. Also check `/app/application` has the entry link when rows exist.

- [ ] **Step 2: Run test to confirm failure**

Run: `bun run build && bunx playwright test tests/e2e/applications.spec.ts --grep "another account type"`
Expected: FAIL (no link).

- [ ] **Step 3: Implement entry links**

`app/app/page.tsx`: add `applyMore` `ButtonLink` in `PageHeader actions` for all rendered accounts; `app/app/application/page.tsx`: add same action link to `PageHeader` when rows exist (and keep EmptyState CTA); add message keys in `messages/en/member.ts`/`apply.ts`; ensure unique constraint/chooser behavior unchanged.

- [ ] **Step 4: Run test to confirm pass**

Run: `bun run build && bunx playwright test tests/e2e/applications.spec.ts tests/e2e/apply-flow.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/app/page.tsx app/app/application/page.tsx messages/en/member.ts messages/en/apply.ts tests/e2e/applications.spec.ts tests/e2e/apply-flow.spec.ts
git commit -m "feat: let members start applications for additional roles from the app"
```

---

## Final verification

- `bun test tests/unit && bun test tests/integration`
- `bun run typecheck && bun run build`
- Run affected Playwright suites on a freshly migrated temporary/private Postgres (never modify shared `mad_test`): `public-directory.spec.ts`, `public.spec.ts`, `seo.spec.ts`, `auth.spec.ts`, `apply-flow.spec.ts`, `member.spec.ts`, `member-directory.spec.ts`, `filters.spec.ts`, `applications.spec.ts`, `exposure.spec.ts`.
- Confirm no gated fields appear in public HTML/API/OG and minors are absent from public surfaces/media; confirm multi-role applications preserve the first row and all tests pass.
