# Application type flows — design

Date: 2026-12-16
Status: approved approach and user approval, builder review complete
Workstream: public acquisition pages, application entry and member app

## Intent

People applying to MAD. should see and enter a flow that matches what they are applying as — model, photographer, agency or brand — instead of one undifferentiated membership application. The chosen approach (A) puts role-first public landing pages in front of authentication, carries the chosen role through sign-up and sign-in straight into that role's existing form, groups the in-app chooser by application type, and gives the home page a prominent mobile call to action outside the header.

The six existing member roles stay the canonical application types: `freelance_model`, `represented_model`, `mother_agency`, `local_agency`, `photographer` and `brand_client`. For navigation and layout they are presented in four named groups: Model (freelance, represented), Agency (mother, local), Photographer, and Brand (brand or client).

## Why now

- Every public "Apply" link goes to the generic sign-up page, which drops everyone at `/app/apply`, a flat list of six roles. Nothing on the public site explains how to apply as a particular type.
- `/app/apply/[role]` already renders role-specific forms, but the page is behind sign-in and `/app` is disallowed in `robots.ts`, so none of that content is visible to search engines or AI answer engines.
- Sign-in defaults to `/app`, where a new account sees a generic "Start" panel and needs another click to reach the application flow.
- On phones, the home page's only visible Apply call to action is a small text link in the header (and another small link under the search form); the button-sized CTA sits far below the fold.

## Goals

1. Public `/apply` chooser groups the six roles under the four application types and links each role to its own landing page.
2. Public `/apply/<role>` pages for all six roles, each with a role-specific heading ("Apply as a freelance model" and so on), copy, requirements, price, process steps and a primary CTA.
3. Role intent travels through authentication: role CTAs link to `/sign-up?next=/app/apply/<role>` (or sign-in with the same `next`), so after sign-up, email verification or sign-in the person lands directly on that role's form. The auth fallbacks that currently drop `next` — the resend-confirmation form and the social sign-in error return — carry it too.
4. After login, accounts with no member roles, no applications, no guardian wards and no staff roles are redirected from `/app` to `/app/apply`, so a new account enters the application chooser straight away.
5. Signed-in visitors on a role landing page get the state-appropriate action: the role form when they have no application or an editable one, the application status page when their application is already submitted or approved.
6. `/app/apply` groups its role rows under the same four application types, preserving each role's status, price and action, and its existing accessible names ("Start application: Freelance model").
7. Home page on mobile places a primary "Apply for membership" button in the hero, visible before scrolling and outside the header; the roles section rows link to the role landing pages; generic Apply links point to `/apply`.
8. `/membership` per-role Apply buttons link to `/apply/<role>` so the landing page is the single entry into each flow.
9. SEO/GEO: the apply pages are indexable, have unique titles, descriptions, canonicals, share cards and structured data, appear in `sitemap.xml` and `llms.txt`, and are internally linked from public pages.
10. Existing flows and tests keep working; new tests cover the landing pages, the auth hand-off, post-login redirect and mobile CTA.

## Non-goals

- Changing application form fields, validation, file uploads, submission, review queues, statuses or the API.
- Separate database roles, a new application entity, or per-type routes inside `/app`.
- Category URLs such as `/apply/model` or `/apply/agency` — the four types are presentation grouping only; the six role URLs remain the single canonical address for each flow.
- Merging or moving `/membership`; it remains the plan comparison and pricing page.
- OAuth/Google/Apple console configuration changes, new domains, or new scopes.
- Redesigning the public site chrome, the application status page, or the member dashboard.
- New UI primitives or a new visual language; the pages reuse the existing public primitives and the existing button, badge and panel components.

## Anti-goals

- Two indexable URLs for the same role content (for example a category page and a role page competing for the same query).
- Sending signed-out public visitors into `/app` without `next` and losing which type they chose when they switch between sign-in and sign-up.
- Thin, duplicated role pages with near-identical copy or metadata.
- FAQ or HowTo structured data.
- Redirecting active members, approved members without an active role, guardians or staff away from `/app`.
- Breaking accessible names or test selectors the existing application flow depends on.
- Making the public apply pages require a database or an account: signed-out rendering must work when the site is not configured.

## Constraints

- **Next.js:** the installed version has breaking changes. Read the relevant guides in `node_modules/next/dist/docs/` before writing page code (see `AGENTS.md`). `params` is a Promise in this project's pages, and `notFound()` handles unknown roles.
- **Route groups and robots:** public pages live under `app/(public)` (public header/footer, indexable by default). `app/(auth)` and `app/app` layouts are `noindex`. `app/robots.ts` currently disallows `"/app"`, which is a prefix rule and therefore also blocks `/apply` and `/apply/<role>`; it must be narrowed to `"/app/"` (with `/apply` explicitly allowed) so the new public pages are crawlable. The `/app` root keeps its `X-Robots-Tag: noindex` header from `next.config.ts`. `isIndexable()` gates the robots rules and the sitemap.
- **SEO test contract:** `tests/e2e/seo.spec.ts` requires each listed public page to have exactly one `h1`; title 13–75 characters; one description 71–170 characters; self-referencing canonical; unique title, description and share image across pages; a 1200×630 PNG share card; at least one JSON-LD block with `@context: "https://schema.org"`; and every internal link returning a status below 400.
- **Metadata:** use `pageMetadata` from `lib/seo.ts` so title, description, canonical, Open Graph, Twitter and share image come from one place.
- **Share cards:** `app/og/[kind]/[...slug]/route.tsx` serves cards from a `PAGES` registry and 404s for unknown paths. It currently accepts one segment for `page` kind; extend it for `apply` and `apply/<role>` with unique card titles and keep unknown roles and extra segments at 404.
- **Pricing:** read prices with `livePrices(settings)` and `ROLE_PRODUCT[role]`, using the existing `apply` price strings ("{price} a month after approval", "Free after approval", "Price to be confirmed"). Never hard-code a price.
- **Minors:** model roles include a guardian note; when `minors.registration_open` is false or `minors.minimum_age` is null, show the existing closed notice instead (`apply.form.minorsClosed`). The form remains the enforcement point.
- **Auth helpers:** `safeNext` only accepts same-site paths; role `next` values are plain `/app/apply/<role>` paths encoded with `encodeURIComponent`. Social login already forwards `next` as `callbackURL` / `newUserCallbackURL`.
- **Constants:** `lib/domain/constants.ts` is client-safe shared vocabulary. The application-type grouping lives there so `/apply`, `/app/apply` and tests read one source.
- **Translations:** English only (`messages/en`), following existing namespace conventions. Role names come from `labels.role.<role>`; existing `apply` keys used by the home and membership pages stay unchanged.
- **No JavaScript:** the public apply pages are server components with links only; no client-side state.

## Approaches considered

### Public entry (chosen A)

1. **Role-first public landing pages + role through auth (chosen).** `/apply` and `/apply/<role>` are public, indexable pages; CTAs carry `next=/app/apply/<role>`; `/app` sends new accounts straight to `/app/apply`. Gives each type its own entry point, satisfies SEO/GEO, and reuses the existing role-specific forms.
2. **Differentiate only the in-app chooser.** Smallest change, but all differentiated content stays behind sign-in and behind `robots.ts`'s `/app` disallow, so it adds no search or AI-answer visibility.
3. **Four category routes (`/apply/model`, `/apply/photographer`, `/apply/agency`, `/apply/brand`).** Visibly separate, but model and agency each need a second choice, the pages are thinner and more generic, and it fights the six-role form/status model. Rejected in favour of one canonical page per role.

### Grouping versus flat list

1. **Four presentation groups over six role URLs (chosen).** Matches how people describe themselves ("apply as a model", "apply as a photographer", "apply as an agency", "apply as a brand") while keeping each role's distinct copy, requirements and price on its own page.
2. **Flat list of six role options.** Rejected: it is today's chooser and does not read as separate type flows.
3. **Four category URLs with sub-choices inside.** Rejected: competing or thin URLs, covered above.

### Carrying role intent through auth

1. **`next` query parameter (chosen).** Stateless, already supported by `safeNext`, the sign-up/sign-in forms and social login callbacks, and survives email verification.
2. **Cookie or session draft before account creation.** Rejected: more state to validate, harder to reason about across devices, and unnecessary when the role is already in the URL.
3. **Changing sign-in's default destination to `/app/apply`.** Rejected: existing members and staff would be sent to the apply chooser. Redirecting only new accounts from `/app` keeps existing behaviour.

## Deliverables

### Shared application-type grouping

Add to `lib/domain/constants.ts` (client-safe, exported):

```ts
export const APPLICATION_TYPES = [
  { key: "model", roles: ["freelance_model", "represented_model"] },
  { key: "agency", roles: ["mother_agency", "local_agency"] },
  { key: "photographer", roles: ["photographer"] },
  { key: "brand", roles: ["brand_client"] },
] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number]["key"];
```

Every member role appears exactly once, in the canonical order. Both `/apply` and `/app/apply` iterate this list; no second grouping table.

### Public chooser: `/apply`

New page `app/(public)/apply/page.tsx`:

- `generateMetadata` uses `pageMetadata` with `path: "/apply"`, title and description from `public.apply`, and `share: { kind: "page", slug: "apply", title }`.
- Renders one `h1` via `PublicTitle` (title plus intro), breadcrumbs Home → Apply and a `WebPage` JSON-LD block.
- Iterates `APPLICATION_TYPES`: each group is a labelled section with a heading and short intro (`apply.groups.<key>`), followed by its role rows.
- Each role row shows the role label (`labels.role.<role>`), the existing one-line description (`apply.choose.<role>`), the live price in the same wording as `/membership` and the home page, and a link to `/apply/<role>` whose accessible name names the role (for example "Apply as a freelance model").
- Signed-out and signed-in visitors both see this page; the role landing page decides the state-appropriate CTA.

### Public role landing page: `/apply/[role]`

New page `app/(public)/apply/[role]/page.tsx`:

- Validates `role` against `MEMBER_ROLES`; anything else calls `notFound()`.
- `generateMetadata` uses `pageMetadata` with `path: \`/apply/${role}\`` and unique `metaTitle`/`metaDescription` from `public.apply.roles.<role>`, plus `share: { kind: "page", slug: `apply/${role}`, title }`.
- JSON-LD: breadcrumbs Home → Apply → role label and a `WebPage` block (name, description, URL, language). No FAQ or HowTo.
- Content sections, all role-specific:
  - `h1` "Apply as a …" (`public.apply.roles.<role>.title`) with a lead paragraph.
  - Primary action area, resolved from the signed-in state:
    - Signed out: primary "Start application" to `/sign-up?next=<encoded /app/apply/<role>>`, plus a "Sign in" link to `/sign-in?next=<encoded /app/apply/<role>>` so existing accounts keep the role intent.
    - Signed in: look up the actor's application for this role. If there is no application or its status is `draft`, `info_requested`, `rejected` or `withdrawn`, link to `/app/apply/<role>` ("Start application" or "Continue application", matching `/app/apply`). If the application is in any other status, link to `/app/application` ("View application").
  - "Who it's for" — role-specific paragraphs.
  - "What you'll need" — role-specific bullet list aligned with the actual form fields (for example portfolio and optional identity document for a freelance model; proof of representation for a represented model; proof of professional work and identity for a photographer; company details, website and proof of authority/business for agencies and brands).
  - Price summary from `livePrices`/`ROLE_PRODUCT`, the "nothing to pay until approved" wording, and a link to `/membership#<role>`.
  - For model roles only: a guardian-consent note, or the existing closed notice when minor registration is closed in settings.
  - "What happens next" — the four joining steps from `public.how.join`, linked to `/how-it-works`, so the copy cannot drift from the how-it-works page.
  - Secondary links: back to `/apply` for other account types, `/membership`, `/trust`, `/legal/privacy`.
- Pages are server-rendered, link-only, and work signed-out even when the database is not configured (the signed-in branch simply never runs).

### Copy for `/apply` and role pages

- `messages/en/apply.ts`: add `groups` with a `title` and `intro` for each application type key (`model`, `agency`, `photographer`, `brand`). Existing keys stay untouched.
- `messages/en/public.ts`: add `apply` containing chooser metadata/title/intro, shared section headings, CTA labels, the sign-in prompt, and `roles.<role>` for each of the six roles with `metaTitle`, `metaDescription`, `title`, `lead`, `who` and `need` (string array). Each role's copy must be genuinely distinct: who it is for, what the reviewer needs, and how the account is used. Titles must be at most 75 characters and descriptions between 70 and 170 characters because the SEO test enforces them.

### In-app chooser: `/app/apply`

Update `app/app/apply/page.tsx`:

- Iterate `APPLICATION_TYPES` instead of the flat `MEMBER_ROLES` list; each group renders its heading and intro (`apply.groups.<key>`) with the existing role rows beneath.
- Keep the per-role status badge, live price, editable check and action URL logic unchanged, and keep the existing `aria-label` patterns so the current tests ("Start application: Freelance model") continue to pass.
- Heading hierarchy keeps the page's single `h1` (`PageHeader`), group headings as `h2`, roles as `h3` or list items.

Role form page `/app/apply/[role]` and `/app/application` are unchanged; the form heading is already role-specific and status panels are already titled by role.

### Home page, header, membership and mobile CTA

- `app/(public)/page.tsx`:
  - Hero: make "Apply for membership" a primary `ButtonLink` to `/apply` in the hero body directly below the intro, before the search form, so it is visible above the fold on a 360px-wide phone without opening the menu. Keep the secondary "How it works" link and the search form.
  - Roles section: each role row links to `/apply/<role>` (the role heading is a link, or an overlay link with an accessible name naming the role), while keeping the role description and live price.
  - Closing section: the Apply button links to `/apply`.
- `components/site/chrome.tsx`: signed-out generic Apply links (desktop button, mobile header link, nav drawer account item) point to `/apply` instead of `/sign-up`. Signed-in links stay unchanged.
- `app/(public)/membership/page.tsx`: each role's Apply button points to `/apply/<role>` instead of `/sign-up?next=...`, keeping its accessible label.
- Agency claim and guardian invitation links that use `/sign-up?next=...` are intentionally unchanged: they are not membership applications.

### Auth hand-off and post-login redirect

- `app/app/page.tsx`: at the top of `MemberHome`, after actor/settings/applications/wards are loaded, redirect to `/app/apply` when the actor has no member roles, no applications, no guardian wards and no staff roles. Active members, users with an application in any status, guardians and staff are not redirected. (The existing "Start" panel remains for any edge case that can still reach it.)
- `app/(auth)/sign-in/page.tsx`: keep the default destination `/app` (existing members go to their dashboard; new accounts are redirected by `/app` as above). `next` is already respected and forwarded to sign-up.
- `app/(auth)/sign-up/page.tsx`: keep the default `next` of `/app/apply`; update the "already have an account? Sign in" link to carry `query.next` to `/sign-in` when present, so a role intent is not lost when someone switches between the two auth pages.
- `app/(auth)/verify-email/page.tsx`: accept `searchParams`, validate `next` with `safeNext` (default `/app/apply`) and pass it as `callbackURL` to the resend-confirmation request, so an expired confirmation link from a role flow still returns to that role after confirmation.
- `components/auth/social-buttons.tsx`: include the validated `next` on `errorCallbackURL` (`/sign-in?next=<encoded next>`) so a social sign-in error returns to sign-in with the role still selected.
- No changes to `lib/auth/*`, social providers, or OAuth configuration.

### SEO and GEO integration

- `app/robots.ts`: change the `/app` disallow to `/app/` (and allow `/apply`) so `/apply` and `/apply/<role>` are not caught by the prefix rule, while `/app` itself keeps its noindex header.
- `app/og/[kind]/[...slug]/route.tsx`: serve `/og/page/apply` and `/og/page/apply/<role>` (title from `public.apply.title` / `public.apply.roles.<role>.title`, line `SITE`). Unknown roles and extra path segments return 404, matching the existing route contract.
- `app/sitemap.ts`: add `/apply` and each `/apply/<role>` URL in both the configured and the unconfigured page lists.
- `app/llms.txt/route.ts`: add an `## Apply` section listing `/apply` and each role landing page with its role label and short description, using `absolute()`.
- Internal links: home roles section, `/membership`, `/how-it-works` (where natural) and role landing pages cross-link to `/apply/<role>`, while `/apply/<role>` links back to `/membership#<role>`, `/how-it-works`, `/trust` and `/apply`.
- Keep `/apply` and role URLs free of query-string canonicals; `next` lives only on noindex auth URLs.

### Tests

- `tests/unit` — application-type grouping: every `MEMBER_ROLES` entry appears exactly once across `APPLICATION_TYPES`, in order. Also a robots regression test with an indexable host configured, asserting `/apply` is not covered by a disallow rule while `/app/` is.
- `tests/e2e/applications.spec.ts` or a new `tests/e2e/apply-flow.spec.ts`:
  - `/apply` lists all four groups and six role links; each role link opens its landing page with the role-specific heading; an unknown role returns 404.
  - Starting from `/apply/photographer` (and one model role), the primary CTA points to `/sign-up?next=/app/apply/<role>`; completing registration lands directly on `/app/apply/<role>` with that role's form heading.
  - A signed-in visitor on a role landing page sees the form link when they have no application (and the status link once an application is submitted, if covered).
  - Signing in with an account that has no roles, applications or wards lands on `/app/apply` rather than the dashboard; an account with an application still reaches `/app`.
- `tests/e2e/seo.spec.ts`: add `/apply` and six role paths to the public pages checked for metadata, canonical, share card, structured data and links; add `/apply/nothing` and `/og/page/apply/nothing` to the 404 checks; assert `/llms.txt` mentions the apply pages.
- `tests/e2e/public.spec.ts`: add `/apply` and the role landing pages to the accessibility and 360px phone-fit checks; add a phone test that the home page shows a visible primary Apply link in `main` pointing to `/apply` without opening the menu; assert the sitemap includes the apply URLs.
- Update any test that asserts old targets (`/sign-up` from header/membership/home) to the new `/apply` targets.

### Verification

Run the unit tests and the affected Playwright suites (applications, public, seo, auth). Confirm the SEO test passes for all new pages (title/description lengths, unique metadata and images, one `h1`, internal links). Confirm the existing application, sign-up and sign-in flows and the accessibility checks still pass.
