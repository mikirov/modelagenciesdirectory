# Public directory, symmetric gated access, combined auth and multi-role entry — design

Date: 2026-12-16
Status: approved approach, builder review complete, pending user approval
Workstreams: public directory and member access, auth entry, member applications

## Intent

Make the directory a public front door for all four member types — agencies, models, photographers and brands — with tabs for each. Public visitors see only a summary for every member: logo/profile image, full public name and country. Every approved member with an active membership can open the full details of every other member type, regardless of their own role. Signed-out visitors, approved-but-unpaid accounts and public visitors see the summary plus a paywall prompt.

The agency directory currently publishes city, type, description, website, markets, reputation and sometimes reviews. Those details become gated too, leaving only logo, name and country in public HTML. Model and photographer directories, currently member-only and role-gated, become public summary views led by gated detail pages; brands get their first directory and profile surface. The permission matrix becomes symmetric for browsing and reading profiles.

The header gets a single auth entry: a new combined `/auth` page for signing in and creating an account, replacing the separate Apply and Sign in buttons. Logos in both the public and member shells go to the directory (`/agencies`), and `/app` gets an explicit way to reach the directory. A separate small fix adds visible entry points in the member app for starting applications for additional roles (one application per role remains the data model).

## Why now

- The public agency pages expose details that should be behind the paywall, while model, photographer and brand profiles have no public summary surface; photographers and brands have no detail pages at all.
- Browsing capabilities are asymmetric: model accounts cannot open model/photographer lists, and photographer/brand roles depend on entitlement settings; there is no brand directory.
- The header shows two auth actions (Apply and Sign in) instead of one flow, and role landing pages/header links split users between `/sign-in` and `/sign-up`.
- Once a user has an application, `/app` and `/app/application` offer no visible route back to `/app/apply` to start another role's application, even though the schema allows one per role.

## Goals

1. Public directory tabs at `/agencies`, `/models`, `/photographers` and `/brands`, using one shared tab strip, with simple name + country search, pagination and summary cards only:
   - agency: logo, name, country;
   - model: profile photo, full `professionalName`, country;
   - photographer: profile photo, full `professionalName`, country;
   - brand: profile image, `companyName`, country.
2. Public summary profile pages for all four types, showing only those fields and a paywall/sign-in prompt:
   - `/agencies/[slug]` (existing route, reduced content);
   - `/models/[slug]` (new);
   - `/photographers/[userId]` (new);
   - `/brands/[userId]` (new).
   Active members visiting a summary profile are redirected to the corresponding full member page.
   Under-18 model profiles are excluded from public summaries and public media entirely (existing guardian `profile_visibility` consent does not cover public exposure); they remain visible to active members in the gated member views.
3. Every approved member with an active membership can browse and open full details for every member type. Models are no longer excluded; photographer/brand entitlement gates are removed from browse/read capabilities; a new `browse_brands` capability exists. Existing review visibility settings and write/review permissions remain unchanged.
4. New gated member detail pages `/app/photographers/[userId]` and `/app/brands/[userId]`, plus a member `/app/brands` list, alongside the existing member agency/model pages.
5. Public agency surface is stripped to summary only: `/agencies` and country place pages show summary cards with name + country search; city place pages are removed from the public site, sitemap and links; agency details, reviews and reputation are visible only in the gated member pages. The public REST API (`GET /api/v1/agencies` and `GET /api/v1/agencies/:slug`) is reduced to the same summary projection and simple name/country search so it cannot bypass the paywall.
6. Profile images/logos for visible profiles are readable through the public media route; private, suspended and revoked profiles are never exposed.
7. Brand new single combined auth page `/auth` with `mode=sign-in|sign-up`, preserving `next`, social sign-in, verification, errors and two-factor flows. `/sign-in` and `/sign-up` redirect to it with the same query. The public header (desktop/mobile/drawer) shows one "Sign in or apply" CTA to `/auth`.
8. Public and member shell logos link to `/agencies`; the `/app` dashboard has a visible Directory link/button to `/agencies`.
9. `/app` and `/app/application` include an "Apply for another account type" link to `/app/apply`, so a signed-in user can start another role's application without losing an existing one.
10. Public pages keep the SEO contract (unique title/description/OG image, canonical, one `h1`, JSON-LD, working internal links), sitemap/llms and tests are updated for the reduced public surface.

## Non-goals

- Changing application form fields, validation, statuses, admin review or adding multiple concurrent applications for the same role.
- Removing or changing the member-side save, review, report, claim or dispute flows on existing member pages.
- Adding a public visibility toggle for brands (all approved, non-suspended brands have a public summary; existing `members`/`private` model/photographer visibility remains).
- Publishing reviews, reputation, descriptions, cities, websites, portfolios, campaigns or representative details on public pages.
- Changing review authorship rules, relationship verification, or write/review capabilities (`review_agency`, `review_model`, `submit_report`, `insights`, `claim_agency`).
- New database migrations or schema changes.
- A new public review page or restoring public agency review content behind the summary.
- Redesigning the member app shell beyond adding the directory link and brands navigation item.
- Removing existing `/sign-in` and `/sign-up` URLs as legitimate entry points.

## Anti-goals

- Leaking gated fields through public HTML, metadata, Open Graph titles/descriptions, structured data, image alt text or share cards. Summary pages must not render/select fields that are gated.
- Serving profile images for private, suspended, role-revoked or under-18 profiles through the public media route.
- Leaving rich agency data readable through the unauthenticated public API after stripping it from public pages.
- Keeping the old public agency facets (city, type, market, booking, state, reviewed, reputation sort) or rich public agency profile content on public pages.
- Leaving `browse_models` / `browse_photographers` asymmetric or still dependent on entitlement settings after this change.
- Losing `next`, error, verified or sign-up Vercel/social behavior when folding `/sign-in` and `/sign-up` into `/auth`; open redirects must remain impossible via `safeNext`.
- Revealing a second application path that bypasses the one-application-per-role unique constraint or overwrites an existing application.

## Constraints

- **Next.js:** read the relevant guides in `node_modules/next/dist/docs/` before page/route code (see `AGENTS.md`); `params`/`searchParams` are Promises.
- **Public/private shells:** public pages live under `app/(public)` and are indexable by default; `app/(auth)` layout is `noindex`; `/app` layout is `noindex`; `robots.ts` disallows `/app/`, `/admin`, `/guardian`, `/api/`, `/design`, and allows `/apply` and the new public directory paths (only `/app` prefix disallow exists; new `/models`, `/photographers`, `/brands` are allowed by default, but add explicit tests).
- **SEO test contract:** `tests/e2e/seo.spec.ts` enforces one `h1`, title 13–75 chars, description 71–170 chars, self canonical, unique title/description/share image across tested public pages, 1200×630 PNG share card, JSON-LD with schema.org context, and internal links returning <400. Public list pages remain indexable. Individual summary profile pages carry `robots: { index: false, follow: true }` because the page is summary-only/paywalled; their metadata/description must still satisfy the contract if listed in the SEO test.
- **Summary projection:** public summary queries return only `{ id/slug/userId, name, country, imageFileId, type }`; no gated columns are selected or passed to public views. Public profile `generateMetadata`/JSON-LD/OG use only summary fields (agency name/logo/country; model/photographer full professional name/country; brand company name/country).
- **Visibility rules:** agency summaries include `listed = true` agencies; model summaries include `visibility = "members"`, non-suspended owners **and exclude under-18 models** (derive age from `model_private.date_of_birth` using the existing age/date helpers; minors remain visible in member-gated views where they qualify today); photographer summaries include `visibility = "members"`, non-suspended owners and an active `photographer` role; brand summaries include non-suspended owners with an active `brand_client` role. Synthetic fixtures remain visible in local tests but are not indexable/sitemapped where excluded today.
- **Paywall prompt targets:** signed-out visitor → `/auth?next=<encoded summary path>`; signed-in account with an approved role whose membership is inactive → `/app/membership`; signed-in account with applications but no approved role → `/app/application`; signed-in account with no role or application → `/app/apply`. Active members are redirected to the gated detail page before any prompt renders.
- **Place pages:** `/agencies/in/<country>` remains public with summary cards; `/agencies/in/<country>/<city>` returns 404 publicly and is removed from sitemap, place links, canonical/share trails and tests. Country lists paginate. A country page is indexable/sitemapped when it has at least `PLACE_MINIMUM` indexed agencies, without the old `cities.length > 1` condition (city pages no longer exist to duplicate it). Existing individual agency profile URLs are removed from `sitemap.xml` along with the now-noindex summary pages.
- **Media:** `openImage` in `lib/domain/files.ts` may return a profile image/logo without an actor only when the corresponding profile satisfies the public visibility rule above (including excluding under-18 models); private/suspended/revoked remain refused. Existing member access via `browse_*` capabilities and private-file access rules/logging remain unchanged.
- **Permissions:** `lib/permissions/matrix.ts` is the single authority; `browse_directory`, `read_agency_reviews`, `browse_models`, `browse_photographers` and new `browse_brands` are `"yes"` for all six member roles (active membership required by `decide`). `save_and_compare` and all write/review capabilities keep their existing rules/settings. `modelFacetKeys`/`photographerFacetKeys` must return usable base facets for model roles now that they can browse; role-specific extras (e.g. `workedWithMe` for photographers) may remain role-aware.
- **Auth:** use `safeNext` for `next`; preserve existing `/sign-in` and `/sign-up` query behavior (`next`, `error`, `verified`); `/auth` lives under `app/(auth)` so it stays noindex; social `errorCallbackURL` points at `/auth?mode=sign-in&next=...`; sign-up mode keeps terms checkbox and `requestSignUp` social flow; two-factor redirect keeps `next`.
- **No schema changes:** photographer and brand public URLs use existing `userId` UUIDs; agency/model public URLs use existing unique slugs. Model slug already reflects the public professional name; no new migration.
- **Translations:** English only (`messages/en`), existing keys preserved unless explicitly replaced; new copy in existing namespaces (`public`, `directory`, `profile`, `site`, `auth`, `member`, `labels`). No comments unless genuinely non-obvious.

## Approaches considered

### Directory and paywall

1. **Public summary surface + gated member detail pages (chosen).** Public `/agencies`, `/models`, `/photographers`, `/brands` lists and summary profile pages query only public columns; active members redirect from summary profiles to existing/new `/app` detail pages. Keeps the privacy boundary in the data layer, reuses existing member detail/actions, and requires only photographer/brand detail additions. Trade-off: two profile surfaces and redirects.
2. **Inline gating in public profile pages.** Render full member details directly on public pages for eligible visitors. Fewer redirects but moves save/review/report/member actions and member layout into public routes, duplicating member screens and increasing leak risk.
3. **Public cards only, no public profile pages.** Smallest surface but contradicts the requested clickable public profile with paywall prompt. Rejected.

### Public agency strip

1. **Separate public summary list/profile components; keep member `AgencySearch`/`AgencyProfileView` gated (chosen).** Public pages no longer render `AgencySearch`/`AgencyProfileView`; member pages keep rich filters/details. Country pages use summary cards; city pages 404. Cleanest privacy boundary.
2. **Add a `public` mode to existing AgencySearch/AgencyProfileView.** Fewer files but risks leaking facets/fields and entangles gated and public behavior. Rejected.
3. **Keep public agency pages as-is and only gate new types.** Rejected by requirement.

### Combined auth

1. **New `/auth` page + thin redirects on `/sign-in` and `/sign-up` (chosen).** One server-rendered page with `mode` query/mode switch links, reusing `AuthForm`, `SocialButtons`, existing notices and `safeNext`; old routes preserve compatibility and forward query. Header gets one CTA. Trade-off: update internal links/tests to `/auth` URLs.
2. **Merge sign-up into `/sign-in?mode=...` and drop `/sign-up`.** Fewer routes but `/sign-in` naming is confusing for new users and existing mail/tests expect `/sign-up`. Rejected.
3. **Client-only modal auth.** No new route but loses server-rendered noindex layout, direct links, verification/error states and `next` handling. Rejected.

### Multi-role entry

1. **Entry links on `/app` and `/app/application` to `/app/apply` (chosen).** No schema change; the chooser already lists every role and shows per-role status/actions.
2. **Add a separate "Apply for another role" wizard.** Unnecessary; existing `/app/apply` chooser already does this. Rejected.

## Deliverables

### Public summary domain and components

- Add a focused server-only module (e.g. `lib/domain/public-directory.ts` or split `public-models.ts`/`public-photographers.ts`/`public-brands.ts`) with:
  - summary row types for all four types: `{ type, id, slugOrUserId, name, country, imageFileId }` (agency name from `agencyProfiles.name`, logo from `logoFileId`; model/photographer name from `professionalName`, image from `profileImageFileId`; brand name from `companyName`, image from `profileImageFileId`);
  - `searchPublicAgencies/Models/Photographers/Brands(db, { q?, country?, page })` returning `{ rows, total }` with public visibility conditions and name/country search only (case-insensitive name match; country code exact), sorted by name ascending, paginated;
  - `publicProfileSummary(db, type, identifier)` for the four summary pages (agency by slug, model by slug, photographer/brand by userId) returning only summary fields or null;
  - country option lists for the public search selects per type (distinct countries of visible profiles).
- Add a shared `DirectoryTabs` component (links `/agencies`, `/models`, `/photographers`, `/brands`, with active state) and a shared public summary list/search/pagination component. Keep the public search simple: `q` name input, country select, submit; no facet folds.
- Add a shared public summary profile view showing only the image, name, country and a paywall/sign-in panel. CTA targets follow the Constraints: signed-out → `/auth?next=<encoded current path>` ("Sign in or apply"); signed-in with an approved role but inactive membership → `/app/membership`; signed-in with applications but no approved role → `/app/application`; signed-in with no role/application → `/app/apply`. A small "back to <type> directory" link returning to the corresponding tab.

### Public directory pages

- `/agencies` (modify): replace `AgencySearch` with the public summary list + tabs; remove public rich filters/rows/reputation; keep `pageMetadata` (admin SEO title/description lengths, canonical, share `page` card). Metadata may keep "agency directory" wording; content shows name + country search and summary cards. The public page no longer reads `visibility.public_agency_reviews` (leave the setting definition/admin form in place to avoid unrelated churn; it has no public effect after this change). `isConfigured()` guard continues to show `NotOpen` when unconfigured.
- `/models`, `/photographers`, `/brands` (new): public summary list pages with tabs, metadata via `pageMetadata` (unique titles/descriptions, canonical, share card `page` slugs or new summary kinds; all within SEO length limits), breadcrumbs WebPage JSON-LD, `isConfigured()` handling. Public `/brands` is the fourth tab.
- `/agencies/[slug]` (modify): load visible listed agency summary; active member redirect `/app/agencies/[slug]`; otherwise render summary profile view. Remove description/city/kind/website/socials/markets/arrangements/status/reputation/reviews/claim/founder from public output and JSON-LD Organization (keep name, logo, address country only); metadata description uses a generic summary sentence with name/country and must satisfy 70–170 chars; set `robots: { index: false, follow: true }` for the summary profile (or keep existing index logic? see Goals/Constraints: summary profiles noindex).
- `/models/[slug]` (new): visible model summary by slug; active member redirect `/app/models/[slug]`; public summary profile; metadata/JSON-LD/OG use only full `professionalName` + `country`; unknown/hidden 404.
- `/photographers/[userId]` (new): visible photographer summary by `userId`; active member redirect `/app/photographers/[userId]`; public summary; unknown/hidden 404.
- `/brands/[userId]` (new): visible brand summary by `userId`; active member redirect `/app/brands/[userId]`; public summary; unknown/hidden 404.
- Place pages `/agencies/in/[...place]` (modify): accept only country-depth paths; render public summary rows with tabs/list styling consistent with `/agencies`; reject city-depth paths with 404; link only countries/country pages, not cities. Metadata/canonical/share stays for country pages; update `lib/domain/places.ts`/sitemap so city pages and links are omitted from public output and sitemap (keep member/all data helpers not needed publicly; remove or isolate city place generation from public sitemap/links). `findPlace` public path should not resolve city segments for public pages.
- OG route (`app/og/[kind]/[...slug]/route.tsx`) and `lib/seo.ts`:
  - agency card line changes from kind/city/country to country only (no gated city/type); unknown still 404.
  - add share kinds for model/photographer/brand summary profiles (title uses full professional name/company name, line uses country only; look up visible public summary by slug/userId; hidden/unknown 404). Public summary pages use unique card URLs under their kind so SEO `seen` uniqueness passes.
  - `place` cards/title should only be country-level; city share slugs not generated publicly.
- `app/sitemap.ts` / `app/llms.txt/route.ts`:
  - keep public list pages and country place pages; remove city place URLs; add `/models`, `/photographers`, `/brands` list pages; do not add individual summary profiles (noindex) unless product approves later; update llms pages/links for the four directory tabs.
  - public pages link among tabs and back to directory; ensure no link to gated `/app/...` from public summary views.

### Public API summary projection

- `lib/domain/agencies.ts`: replace the public `GET /agencies` and `GET /agencies/:slug` operations so they use a public summary filter/schema (`q` name, `country`, `page`) and return only the shared public agency summary (`id`, `slug`, `name`, `country`, `logoFileId`) / paged summary rows; rich fields (`city`, `kind`, `description`, `website`, `markets`, `booking`, `status`, `reputation`, `founderAffiliated`, etc.) disappear from public API responses. Public `GET /agencies/:slug` returns the summary or `not_found`; hidden/private/unlisted agencies stay `not_found`. Internal/member-only rich API operations, if needed by the report picker, should not re-expose these fields publicly — the picker can use the summary endpoint.
- `lib/api/dto.ts`/`lib/api/openapi.ts`: add/replace the public agency summary DTO(s), update the OpenAPI schema expectations in `tests/unit/openapi.test.ts`; keep the documented public operations list unchanged (`GET /agencies`, `GET /agencies/:slug`, `POST /withdrawals`).
- `components/finance/report-form.tsx`: update the agency picker to consume the summary (`id`, `name`, `country`), display name + country name instead of city, and keep the selected `{ id, name }` value shape compatible with reports.
- Update `tests/integration/directory.test.ts`, `tests/e2e/exposure.spec.ts` and any public API tests for summary-only output, summary filters, and paywall non-leakage.

### Public media access

- Modify `openImage` (`lib/domain/files.ts`):
  - agency logo: public when agency is `listed` (existing).
  - model image: public when model profile has `visibility = "members"`, owner is not suspended **and the model is not under 18** (no `browse_models` requirement for public visibility; member access via `browse_models` remains for visible minors/adults).
  - photographer image: public when profile is visible (`visibility = "members"`, owner not suspended, active `photographer` user role).
  - brand image: public when owner is not suspended and has active `brand_client` user role.
  - All other file access remains through existing actor/access-basis rules; private/suspended/revoked return null as before. Update the media route headers/isPublic handling so public profile images can be cached/read publicly without allowing private files.
- Update privacy/exposure tests that assert public refusal for visible profile images; add cases for private/suspended/revoked profiles staying refused.

### Symmetric permissions and member lists

- `lib/permissions/matrix.ts`:
  - set `browse_directory`, `read_agency_reviews`, `browse_models`, `browse_photographers` to `"yes"` for all six roles;
  - add `browse_brands: "yes"` for all six roles;
  - leave `save_and_compare`, review/write/claim/report/insights capabilities and their settings untouched.
- `tests/unit/permissions.test.ts` updated expected matrix; add assertions that every role can browse/read every type and that unpaid approved accounts still get `membership_inactive`.
- `lib/ui/facets.ts`: ensure `modelFacetKeys` and `photographerFacetKeys` give model roles usable base facets now that they can access lists (model roles get `MODEL_FACET_KEYS` / `PHOTOGRAPHER_FACET_KEYS`; preserve existing photographer `workedWithMe` extra); add/update unit tests in `tests/unit/facets.test.ts`/filters behavior. Existing member list facet UI remains role-aware.
- Existing `/app/agencies`, `/app/models` and `/app/photographers` access now works for all roles with active memberships; no content reduction in member pages (under-18 models remain visible to active members as today). Member toolbars/menus already key off capabilities so they become symmetric automatically (check `member-shell.tsx`/`side-nav` and tests).
- New `/app/brands` list: `requireCapability("browse_brands")`; simple search by company name/country, pagination, summary rows showing brand image, companyName, country, website/representative details or link to detail; add nav item under research group (label `Brands`) and ensure tab bar/menu logic includes where appropriate. New domain module `lib/domain/brands.ts` with `brandFilterSchema`, `searchBrands`, `brandByUserId`, `brandCountries`, visibility/public helpers consistent with the public summary rule (owner not suspended + active brand role) for member list/detail; staff search can be deferred.
- New `/app/photographers/[userId]` detail page: `requireCapability("browse_photographers")`, load visible photographer (existing visibility rule) with full details (photo, professionalName, country, city, portfolio link, verified relationship indicator if present); linked from `/app/photographers` rows. Add metadata/title, back link.
- New `/app/brands/[userId]` detail page: `requireCapability("browse_brands")`, load visible brand with full details (image, companyName, country, website, representativeName, position); linked from `/app/brands` rows.
- Public summary profile pages redirect active members using `can(actor, "browse_directory"|"browse_models"|"browse_photographers"|"browse_brands", settings)`; signed-in ineligible members see summary + `/membership` prompt.

### Combined auth page and header/logo/navigation

- New `app/(auth)/auth/page.tsx` (noindex via auth layout):
  - accepts `mode` (`sign-in` default, `sign-up`), `next` via `safeNext` with defaults (`/app` sign-in, `/app/apply` sign-up), `error`, `verified`;
  - if `getActor()` exists redirect to `next`;
  - renders one `h1` ("Sign in or apply" / appropriate copy), mode switch links preserving `next`, social buttons (`signUp` + terms in sign-up mode; sign-in mode as before), sign-in form (email/password, callbackURL `/app`, forgot password link) or sign-up form (name, email, password, acceptTerms, terms/privacy links, minors note, done verification notice);
  - preserves existing error/verified notices, social error handling, 2FA redirect (`/two-factor?next=...`), and `safeNext` open-redirect protections.
- `app/(auth)/sign-in/page.tsx` and `app/(auth)/sign-up/page.tsx`: redirect to `/auth?mode=sign-in|sign-up` with `next` and applicable `error`/`verified` query preserved (noindex layout remains; tests/bookmarks/emails keep working). Update metadata if needed.
- `components/auth/social-buttons.tsx`: `errorCallbackURL` points to `/auth?mode=sign-in&next=...` (or current mode equivalent), preserving error handling.
- `components/site/chrome.tsx`:
  - logo link href `/agencies` (directory);
  - signed-out desktop: one `ButtonLink` to `/auth` with a single label (e.g. `site.nav.auth` = "Sign in or apply"); remove separate Sign in link and Apply button;
  - signed-out mobile: one link/button to `/auth` with the same label;
  - nav drawer signed-out account group: one item to `/auth` with the same label;
  - signed-in links unchanged (`My MAD.` → `/app`).
- Update all public/internal links that expect the combined auth flow (role landing page primary/sign-in CTAs currently `/sign-up`/`/sign-in`: with redirects they still work; optionally point them at `/auth?mode=...&next=...` and update tests accordingly; keep `next` correct). Existing home hero Apply `/apply` remains the application flow chooser; header single CTA is `/auth`.
- `components/site/member-shell.tsx`: logo link href `/agencies` (or `/app/agencies`? decision: `/agencies` public directory with tabs per approved approach); keep side nav/section links working.
- `app/app/page.tsx`: add a visible Directory link/button (in `PageHeader` actions or a dedicated panel/link near the top) to `/agencies` for every signed-in account; update tests for accessibility/layout.

### Multi-role application entry

- `app/app/page.tsx`: add a visible "Apply for another account type" link/button to `/app/apply` for every signed-in account (including users with existing applications and approved roles), alongside the dashboard content; keep existing Start panel for unattached accounts.
- `app/app/application/page.tsx`: add the same entry link/button to `/app/apply` when applications exist (EmptyState already links there when none).
- Copy in `messages/en/member.ts`/`apply.ts`; keep one application per `(user, role)` unique constraint and chooser behavior unchanged.
- Tests: e2e user submits/starts one role application, reaches `/app/apply` from `/app` and `/app/application`, starts a second role's form; both rows remain visible on `/app/application`; existing first application is not overwritten.

### Tests and verification

- Unit: permissions matrix/symmetry; public summary visibility/projection (no gated fields, minors excluded); places country-only/city filtering and country indexability; openImage public/private/minor rules; facets for model roles; OpenAPI summary schema/public operation list.
- Integration: public summary queries for four types; public agency API returns summary only and never gated fields; media access for visible adult/private/suspended/revoked/minor; brand/photographer lookup; permissions decisions.
- E2E:
  - public directory tabs and search on all four tabs; summary cards show only allowed fields (assert gated text absent in HTML for agency/models/photographers/brands); summary profile paywall prompt and redirect for active members; paywall CTA targets by account state; unknown/hidden/minor model profile 404/absent; public agency details/city/description/reviews absent and city place 404; country page still works with summary rows; existing agency profile URLs absent from sitemap and country pages indexable by the new rule;
  - public API summary responses have no gated fields;
  - media images for visible adult profiles render publicly; private/suspended/minor not;
  - symmetric member access: each role can open `/app/agencies`, `/app/models`, `/app/photographers`, `/app/brands` and detail pages for agency/model/photographer/brand; unpaid approved member gets paywall prompt/public summary or capability error as designed; review/write permissions unchanged;
  - combined auth `/auth`: both modes, mode switching, sign-up verification, sign-in redirect with `next`, social error param, old `/sign-in` and `/sign-up` redirects preserving query; header single CTA on desktop/mobile/drawer; logo links to `/agencies` in public and member shells; `/app` Directory link;
  - multi-role: second role application entry points and preserved existing application;
  - update `seo.spec.ts`, `public.spec.ts`, `filters.spec.ts`, `auth.spec.ts`, `member.spec.ts`, `exposure.spec.ts`, `pictures.test.ts`, `helpers.ts` expectations as needed; keep SEO metadata constraints passing for all public pages.
- Run `bun test tests/unit`, `bun run typecheck`, `bun run build`, and affected Playwright suites on a freshly migrated temporary/private Postgres (shared `mad_test` must not be modified; note local migration 0004 gap) and report results.
