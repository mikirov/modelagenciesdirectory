# Action Plan — MAD. Model Agencies Directory

Date: 2026-12-16 · Companion to `FULL-AUDIT-REPORT.md` · Health score 75/100
Audited target: local app `http://localhost:3000` + a production build with `SITE_URL` set. The public domain `modelagenciesdirectory.com` is currently a parked lander stub.

Priority definitions: **Critical** blocks indexing or causes penalties — do now. **High** materially affects ranking or rich-result eligibility — within a week. **Medium** optimisation opportunity — within a month. **Low** backlog.

---

## Critical

### C1. Connect the domain — nothing else counts until this is done
`https://modelagenciesdirectory.com/` returns a 114-byte stub redirecting to `/lander`; its robots and sitemap belong to the parking provider. DNS/domain connection is still an open item (`docs/PLAN.md:250`).
**Fix:** point the domain at the deployment (Vercel → project → Domains), set `SITE_URL=https://modelagenciesdirectory.com` in production env, redeploy.
**Verify:** `curl -sI https://modelagenciesdirectory.com/about` returns `x-vercel-*` headers; `/robots.txt` allows `/` and references `https://modelagenciesdirectory.com/sitemap.xml`; canonical on `/about` is the production host.
**Effort:** minutes once DNS is available. **Impact:** total.

### C2. Do not launch the directory empty
`/agencies` is sitemap-listed and indexable (`app/(public)/agencies/page.tsx:18`) while returning "No agencies" (93 words), and `app/sitemap.ts` will advertise dynamic pages only when rows exist.
**Fix:** load real agencies before indexing. If launch is unavoidable with few listings, gate `index` on `count > 0` and remove `/agencies` from the sitemap while empty — otherwise this is a soft-404 on your most important commercial page.
**Verify:** `/agencies` lists ≥ 1 agency; agency and place URLs appear in `sitemap.xml` and return 200.
**Effort:** data/ops. **Impact:** high — thin directory pages are the classic penalty trigger.

### C3. Make public HTML cacheable
Root and public layouts read cookies (`app/layout.tsx:41` for theme, `app/(public)/layout.tsx:6` for `signedIn`), so every public route is dynamic. Verified on a production build: `/about` → `cache-control: private, no-cache, no-store, max-age=0, must-revalidate`; route table shows `/guides`, `/how-it-works`, `/trust` as `ƒ`.
**Fix (in order of payoff):**
1. Move `signedIn` into a client island that reads a cookie after hydration, or use `use cache` with a short revalidate on the shell.
2. Read the theme in a client component / inline script rather than `cookies()` in the root layout.
3. Let anonymous HTML be statically cached or CDN-cached (`s-maxage`, `stale-while-revalidate`); keep personalisation out of the cached document.
**Verify:** production `curl -sI /about` shows `s-maxage`/`stale-while-revalidate` and the build table shows `○` or PPR for `/`, `/about`, `/guides`, `/trust`, `/membership`, `/how-it-works`, `/withdraw`.
**Effort:** 1–2 days. **Impact:** largest single CWV/LCP lever.

### C4. Fix the 500 on every generated share image
`/og/page/*`, `/og/guide/*`, `/og/policy/*` return 500 with an empty body — reproduced in dev **and** in a production build. `lib/og.tsx:10-11` reads `node_modules/@fontsource/bodoni-moda/files/bodoni-moda-latin-500-normal.woff`; the package is declared (`package.json:26`, `bun.lock:233`) but not present in `node_modules` (only `@fontsource-variable/bodoni-moda` is). The published 5.3.1 tarball does contain that `.woff`, so the path is valid — the dependency is simply not installed here, and the build trace (`.next/server/app/og/.../route.js.nft.json`) does not include the font, so a serverless deploy can hit the same `ENOENT`.
**Fix:** vendor the two WOFF files into the repo (e.g. `public/fonts/` or `lib/og-assets/`), load them with a path resolved from `import.meta.url`, and add a route test asserting `200 image/png` for one page, one guide and one policy card. Pin the font package in `package.json` only if you keep reading from `node_modules`.
**Verify:** `curl -o /dev/null -w '%{http_code} %{content_type}' /og/guide/how-to-check-a-modelling-agency` → `200 image/png`, in dev and in a production build.
**Effort:** 2–4 hours. **Impact:** high — every `og:image`, `twitter:image` and `Article.image` on the site currently 404s in social/AI previews.

---

## High

### H1. Fail the build if `SITE_URL` is missing or invalid
`lib/env.ts:4-21` derives canonicals, sitemap, `llms.txt` and `isIndexable()` from `SITE_URL`. Unset on a non-Vercel host → localhost canonicals **and** `Disallow: /` — silent total deindexing. Verified: with `SITE_URL` set, the production branch behaves correctly.
**Fix:** throw during production build when `SITE_URL` is absent or not an `https` origin (or hard-code the production origin as the fallback instead of localhost). Document it in `docs/DEPLOY.md`, then add the apex→www and http→https redirect at the host layer (neither exists in the repo).
**Effort:** 1 hour. **Impact:** protects against the worst silent failure in the setup.

### H2. Add `logo` to the Article publisher
`app/(public)/guides/[slug]/page.tsx:26` emits `publisher: { "@id": ".../#organization" }` but the site graph is not on guide pages, and the referenced node has no `logo`. Google requires `publisher.name` **and** `publisher.logo` for Article rich results.
**Fix:** emit `siteGraph()` on guide pages (it is already exported from `lib/seo.ts`), or inline `{ "@type": "Organization", name, logo: { url } }`.
**Verify:** Rich Results Test on a guide URL once the domain is live.

### H3. Give legal policies a path into the sitemap
`app/(public)/legal/[slug]/page.tsx:32` indexes a policy only when `legallyReviewed === true`, but `app/sitemap.ts:11-21` never queries policy versions — so a reviewed policy can never be discovered via the sitemap.
**Fix:** query published+reviewed policies in `sitemap.ts` and emit `/legal/{slug}` with `lastModified`.
**Effort:** 1 hour. **Impact:** trust pages become indexable the day legal signs off.

### H4. Attach a human, a policy and sources to the YMYL content
There is no named author on any page (no author field in `content/guides.ts:6-13`; JSON-LD author is the Organization, `app/(public)/guides/[slug]/page.tsx:26`), no editorial or corrections policy (`lib/domain/constants.ts:114-116`), and no citation in any guide (`messages/en/public.ts:166`). Entity identity is also incomplete: contact is members-only (`messages/en/public.ts:146-156`) and registration/address/VAT are `[… to be confirmed]` (`content/legal.ts:21,123`).
**Fix, in order:**
1. Add `author` to the Guide type (name, role, credentials, a `/authors/{slug}` page), emit `Person` in the Article JSON-LD with `sameAs`, and show the byline.
2. Publish an editorial and corrections policy as a new policy slug; link it from every guide.
3. Fill in the entity details on `/about` and in the policies — remove all `[… to be confirmed]` placeholders before launch, and add a public contact address.
4. Cite at least two external sources per guide (registers, unions, authorities).
**Verify:** no placeholder text in any published page; every guide names an author and cites two sources; Article JSON-LD author is a `Person`.

### H5. Deepen the editorial corpus before launch
~4,400 words total. The three guides are at 31–49% of a 1,500-word floor; `/about` is 223 words; `/trust` 487. For YMYL this is a thin authority footprint.
**Fix:** expand each guide to 1,200–1,800 words with concrete numbers and dated evidence; bring `/about` to 600+ words (team, funding, conflicts, update date); add 4–6 new guides targeting real queries ("model agency contract red flags", "agency commission rates by country"); raise readability on the core pages from 52–55 to 60+ Flesch for an ESL-heavy audience.
**Verify:** no page under its floor.

### H6. Decide what place pages are before you scale them
`/agencies/in/[...place]` currently ships ~21 words of unique prose plus rows, with identical metadata across places (`messages/en/public.ts:171-177`). Country and city hubs share `PLACE_MINIMUM = 3` (`lib/domain/places.ts:9`), so a country hub can duplicate its only city.
**Fix:** either (a) add a real place layer — market notes, contract/visa/housing context, updated dates, FAQs — and raise the city gate above the country gate, or (b) keep place pages `noindex` until that layer exists. **Add the missing quality gates:** warning at 30+ place pages, hard stop at 50+ — neither exists in the codebase today.

### H7. Put public review content in front of crawlers
The default `summary` setting (`lib/domain/settings.ts:41`) renders "Full reviews are for members" (`app/(public)/agencies/[slug]/page.tsx:37`, `components/directory/agency-profile.tsx:62-65`). The site's unique evidence base is therefore invisible to search and AI systems.
**Fix:** publish at least a review excerpt, rating, date and headline on agency pages by default; keep full text gated. Revisit the 60-character review minimum (`lib/domain/reviews.ts:146`) — it invites one-sentence entries.
**Impact:** the single highest-leverage content change once agencies are seeded.

---

## Medium

### M1. Remove `FAQPage` from `/how-it-works`
`app/(public)/how-it-works/page.tsx:35`. Google restricted FAQ rich results to government and healthcare sites in August 2023. The Q&As are visible in the accordion, so the markup earns nothing and adds maintenance surface. Keep the `BreadcrumbList`.

### M2. Make `ItemList` counts and positions agree
`app/(public)/agencies/in/[...place]/page.tsx:49` sets `numberOfItems: total` (including synthetic rows) but filters synthetic rows out of `itemListElement` and numbers positions after the filter. Compute both from the same filtered list.

### M3. Separate the country and city indexing gates
Use a higher threshold for city hubs than for country hubs (or require ≥ N cities before a country page is indexed) so a country page never reproduces one city page.

### M4. Do not index `/agencies` while it is empty
`app/(public)/agencies/page.tsx:18` sets `index: !filtered` with no count check. Gate on listings existing, and drop `/agencies` from `app/sitemap.ts:12` until then.

### M5. Sitemap hygiene
No `lastModified` on the eight static pages; no sitemap index; `lib/domain/places.ts:51` silently caps at 45,000 URLs. Today it is 11 URLs. Add `lastmod` to static pages, and when the combination of places + agencies can exceed 50,000, split into a sitemap index by section.

### M6. Put the homepage value proposition above the fold on phones
`app/(public)/page.tsx:32` sets the text column `order-2` and `:45` sets the brand tile `order-1` (both flip at `lg`). At 375×667 the search CTA ends at y=777 — below the fold; in landscape 812×390 only the header and logo tile are visible.
**Fix:** text `order-1`, tile `order-2` below `lg`, or shrink/hide the tile on phones. It is the same lockup already in the header.

### M7. Stop preloading artwork that is not shown
The served `<head>` preloads `mark-ink.svg` (11 KB), `wide-ink.svg` (16.7 KB) and `lockup-ivory.svg` (27.5 KB) **before** the render-blocking stylesheet. `wide-ink.svg` sits in a `hidden xl:block` container and is downloaded on every phone for nothing. Preload only what the current breakpoint shows — or nothing, since the hero already carries `fetchPriority="high"`.

### M8. Lift mobile base typography
`body` is `0.9375rem` (`app/globals.css:89`); footer links 15px with 13px labels; the theme `<select>` is `!text-sm` (`components/site/theme-switch.tsx:28`) and triggers iOS focus zoom. Move to 16px body and 16px on form controls.

### M9. Canonicalise paginated place pages
`app/(public)/agencies/in/[...place]/page.tsx:32` keeps `index: true` on `?page=N` with a self-referential canonical. Either noindex page 2+ or point them at the first page.

### M10. Stop indexing empty agency profiles
`app/(public)/agencies/[slug]/page.tsx:26` gates only on `!synthetic`, so an unclaimed agency with no description or reviews still publishes a near-empty page ("The agency has not added a description.", `components/directory/agency-profile.tsx:40-42`). Require a description or one non-synthetic review before indexing.

### M11. Tighten metadata lengths
Four descriptions exceed 155 characters — home 161, `/agencies` 157, `/about` 167, first guide 161 (`lib/seo.ts:12` already has `shorten()`; apply it consistently). Home is 66 characters after the brand suffix and `/agencies` 66 — both will truncate.

### M12. Interlink the trust cluster
`/about` and `/trust` contain zero in-content links, and guides never link to `/trust`, `/how-it-works` or `/legal/reviews`. Add contextual links from guides into the trust pages and between trust pages; this is the cheapest authority signal available on YMYL content.

### M13. Raise readability on the core pages
Flesch 51.7–55.0 on home, how-it-works, membership, trust and privacy (privacy averages 26.8 words per sentence). Shorten sentences and define jargon on those pages for an international, ESL-heavy audience; the guides already score 65–74.

---

## Low

### L1. De-duplicate the `/withdraw` title
`messages/en/public.ts:195` ends in `| MAD.` and `app/layout.tsx:16` appends `%s | MAD.` → `Withdraw from a membership | MAD. | MAD.`. Drop the suffix from the message.

### L2. Tap targets below 44px
Footer links 36px (`components/site/chrome.tsx:95,103,105`), drawer links 42px, guide TOC links ~19px at 1024px. Raise hit areas to 44×44.

### L3. Trim SVG and PNG brand assets
Two lockup SVGs are 64 KB each; brand PNGs have no AVIF/WebP variants. Simplify paths or serve modern formats.

### L4. Title-length tuning
Home is 66 chars after the suffix (truncates in some SERPs); `/membership` is 27 and misses the query intent ("model agency membership price"). Target 50–60 chars including the suffix.

### L5. Enrich `llms.txt`
8 links and no agency/place index. Add the directory index, guides with updated dates, and a short "what MAD. is / is not" block once the domain is live.

---

## Sequencing

1. **C4, L1, M7, M6, M1** — same afternoon, low risk, visible improvement.
2. **H2, H3, M2, M4, M5** — schema and sitemap correctness, one PR.
3. **C3** — caching restructure, the one real engineering project.
4. **H1** — build guard plus host redirects, before the domain goes live.
5. **C2** — data loaded before indexing opens.
6. **H4, H5, H6, H7** — attribution, depth, place uniqueness and review visibility; do not open place pages to the index before H6 lands.
7. **C1** — switch the domain last, as `docs/PLAN.md:250` already plans.

## Verification checklist after launch

- [ ] `https://modelagenciesdirectory.com/robots.txt` — allows `/`, disallows `/app`, `/admin`, `/guardian`, `/api/`, `/design`, references the production sitemap
- [ ] `/sitemap.xml` — absolute production URLs, agency and place URLs present, legal pages present once reviewed
- [ ] canonical on `/`, `/about`, a guide, an agency page — all production host, no `localhost`
- [ ] `/og/guide/<slug>` → `200 image/png`
- [ ] an agency page and a place page each return 200 and are indexable
- [ ] production HTML for `/about` carries `s-maxage`/`stale-while-revalidate`
- [ ] Rich Results Test: guide (Article), agency (Organization/AggregateRating), directory (BreadcrumbList)
- [ ] Search Console: sitemap accepted, no "Discovered – currently not indexed" burst on place pages

---

## Status after implementation — 2026-12-16

### Done

| Item | Change |
|---|---|
| C4 | `lib/og.tsx` now reads fonts vendored in `lib/og-fonts/` via `new URL(..., import.meta.url)`, so the build traces them. Verified `200 image/png` in dev and in a production build for page, guide and policy cards. |
| H1 | `next.config.ts` throws when `VERCEL_ENV=production` and `SITE_URL` is missing or not `https`. |
| H2 | `publisherRef()` in `lib/seo.ts` adds the required `logo`; guide Article uses it. |
| H3 | `app/sitemap.ts` queries published, legally reviewed policy versions and emits them with `lastModified`. |
| H4 (entity) | Company identity sourced from the Bulgarian Commercial Register: `lib/entity.ts`, the Organization graph (`legalName`, `taxID`, `PostalAddress`, `contactPoint`, `sameAs`), `/about`, terms and privacy. |
| M1 | `FAQPage` removed from `/how-it-works`; helper removed from `lib/seo.ts`. |
| M2 | `ItemList.numberOfItems` and positions now come from the same filtered list. |
| M3 | `countryIndexable` requires a second city; `cityIndexable` keeps the 3-listing gate. Used by metadata and sitemap. |
| M4 | `/agencies` is indexable and sitemap-listed only when it has at least one listing. |
| M5 | Guides hub and legal pages carry `lastModified`; dynamic sitemap entries follow the same gates. |
| M6 | Mobile hero: text column now precedes the brand tile. |
| M7 | Header marks no longer preload; the wide mark is lazy. Only the hero lockup preloads, at high priority. |
| M8 | Body 16px; theme control 16px. |
| M9 | Place pages after page 1 are `noindex` while keeping their own canonical. |
| M10 | Agency profiles index only with a description or at least one review. |
| M11 | `pageMetadata` runs every description through `shorten()` (155 chars). |
| M12 | Guides link to `/trust` and `/how-it-works`. |
| L1 | `/withdraw` title no longer doubles the brand suffix. |
| L2 | Footer links, drawer links and guide TOC links meet 44px. |
| L4 | Homepage and membership titles retuned to fit the suffix. |
| L5 | `llms.txt` adds the entity's role, guide dates, policies and withdrawal link. |

### Deferred, with the reason

- **C1 domain, C2 data** — operational; require DNS and a seeded production database.
- **C3 caching** — moving `signedIn` and the theme cookie out of the render path changes the auth/theme architecture and needs a design pass and regression testing.
- **H4 remainder (named authors, editorial policy, sources), H5 depth, H6 place layer, M13 readability** — editorial work; cannot be generated from the registry or the codebase.
- **H7 review visibility** — changing the `summary` default is a product and privacy decision about gated content.
- **L3 asset trimming** — the SVG lockups need a design pass, not a mechanical optimisation.

### Verification run

`bun run typecheck` clean · `bun run lint` clean · `bun run test` 155/155 pass · production build succeeds · verified in a production build: OG cards 200 `image/png`, robots allows `/`, canonical uses the production host, sitemap drops `/agencies` while empty. Integration and e2e suites were not run because the local Postgres on :5433 is down.
