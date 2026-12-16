# SEO Health Audit — MAD. Model Agencies Directory

Date: 2026-12-16
Target audited: the app at `http://localhost:3000` (dev server) and a production build started locally with `SITE_URL=https://modelagenciesdirectory.com`
Business type: **directory / reviews platform** (subscription, user-generated reviews, YMYL — models signing contracts, paying money, travelling)
Method: six specialist passes (technical, content, schema, sitemap, performance, visual) run in parallel, plus an independent on-page pass and re-verification of the highest-impact findings against a production build.

This is a snapshot of the tree before implementation. What has since been fixed, and what remains, is recorded at the end of `ACTION-PLAN.md`.

## Overall SEO Health Score: **75 / 100**

| Category | Weight | Sub-score | Weighted |
|---|---:|---:|---:|
| Technical SEO | 25% | 85 | 21.3 |
| Content Quality | 25% | 56 | 14.0 |
| On-Page SEO | 20% | 88 | 17.6 |
| Schema / Structured Data | 10% | 70 | 7.0 |
| Performance (CWV) | 10% | 76 | 7.6 |
| Images | 5% | 92 | 4.6 |
| AI Search Readiness | 5% | 62 | 3.1 |
| **Total** | | | **75.2** |

The on-page layer is genuinely strong: unique titles and descriptions, self-referencing canonicals, one H1 per page, complete alt text, full server rendering. The score is held down by four things — an **empty directory**, **thin and unattributed YMYL content**, **no cacheable HTML**, and **review content that is hidden from crawlers by default**.

E-E-A-T weighted sub-score: **47/100** (Experience 55, Expertise 55, Authoritativeness 25, Trustworthiness 55). YMYL exposure is **high** — contracts, commission and payments, travel and housing, minors, livelihoods — so the authority bar is the highest tier, and the site is not there yet. The copy itself is specific and well-written; the gap is attribution, not craft.

## State-of-the-world caveats

These are not code defects but they dominate the score and the launch risk:

1. **The public domain does not serve this app.** `https://modelagenciesdirectory.com/` returns a 114-byte HTML stub that redirects to `/lander`; the same host's `/robots.txt` and `/sitemap.xml` are the parking provider's. `SITE_URL` and the domain connection are still open (`docs/PLAN.md:250`). Until DNS points at the deployment, nothing here can be indexed.
2. **The audited database is empty.** `/agencies` renders "No agencies", agency and place URLs 404, and `sitemap.xml` emits only 11 static URLs — although `app/sitemap.ts` does query agencies and places. `scripts/seed.ts` creates 12 synthetic agencies. If the launch database looks like this, it is a launch blocker; if it is an unseeded dev DB, the findings below about template pages are code-derived rather than observed.
3. **Localhost is intentionally non-indexable.** `lib/env.ts:18-22` returns false for `localhost`, so every local page emits `noindex, nofollow` and `app/robots.ts:7` disallows everything. Verified against a production build with `SITE_URL` set: robots allows, canonical is `https://modelagenciesdirectory.com/about`. The gating works — but it is also a single point of failure (see H2).

## Executive summary

**Top critical issues**

1. **Domain is parked.** The app is not reachable at the production host; all SEO work is inert until the domain is connected.
2. **An empty directory is a soft-404.** `/agencies` is in the sitemap and indexable (`app/(public)/agencies/page.tsx:18`) while containing no listings.
3. **Zero cacheable HTML.** Root and public layouts read cookies (`app/layout.tsx:41`, `app/(public)/layout.tsx:6`), so every public route is `ƒ` dynamic and returns `private, no-cache, no-store` in production. TTFB is the dominant LCP cost.
4. **Share-card URLs 500.** `/og/page/*`, `/og/guide/*`, `/og/policy/*` all return 500 because `lib/og.tsx:10-11` reads `node_modules/@fontsource/bodoni-moda/files/*.woff` and that package is absent from `node_modules` (`package.json:26` and `bun.lock:233` declare it). This also breaks the required `Article.image` for every guide.
5. **Thin, unattributed YMYL content.** ~4,400 words of editorial copy in total; the three guides run 460–733 words against a 1,500-word floor with no citations and no named author, `/about` is 223 words, and place pages carry ~21 words of unique prose.
6. **The unique evidence base is hidden.** Public review bodies render behind "Full reviews are for members" because the default setting is `summary` (`lib/domain/settings.ts:41`), so even once populated, the site's most distinctive content is invisible to crawlers and AI systems.

**Top 5 quick wins** (hours, not weeks)

1. Fix the doubled title on `/withdraw` (`messages/en/public.ts:195` already ends in `| MAD.`; `app/layout.tsx:16` appends it again).
2. Put the mobile hero text before the brand tile (`app/(public)/page.tsx:32,45` — the CTA is below the fold at 375×667).
3. Stop preloading artwork nobody sees: `mark-ink.svg`, `wide-ink.svg` and `lockup-ivory.svg` are all preloaded in `<head>` *before* the stylesheet, and `wide-ink.svg` is hidden below `xl`.
4. Add `logo` to the Article `publisher` (or emit the site graph on guide pages) so guide rich results are eligible.
5. Remove the `FAQPage` block from `/how-it-works` — Google restricts FAQ rich results to government and healthcare sites since August 2023.

## Technical SEO — 85/100

Verified: CSP with nonce, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, X-Frame-Options, COOP, and prod-only HSTS; 308 trailing-slash normalisation with single-hop redirects; lowercase slugs; viewport and theme-color; manifest; clean 404s; self-canonicals; all indexable content in the initial HTML (JS-disabled renders fully).

Weaknesses: legal policies are structurally unreachable from the sitemap (H3); all public HTML is uncacheable (C3); `SITE_URL` absence silently deindexes the site (H1); duplicated title (L1); paginated place pages keep `index: true` with a self-referential canonical.

## Content Quality — 56/100 (E-E-A-T 47/100)

Per-template word counts from the rendered `<main>`:

| Page | Words | Floor | Verdict |
|---|---:|---:|---|
| Home `/` | 650 | 500 | meets |
| `/about` | 223 | 500+ (authority) | very thin |
| `/how-it-works` | 736 (~563 unique) | 800 | under |
| `/trust` | 487 | 800 | under |
| `/membership` | 374 | 300+ (price table) | acceptable |
| `/withdraw` | 204 | 500+ | thin but functional |
| `/guides` hub | 126 | hub | thin but functional |
| Guide: check an agency | 733 | 1,500 | 49% |
| Guide: mother vs local | 460 | 1,500 | 31% |
| Guide: commissions | 473 | 1,500 | 32% |
| `/agencies` (empty) | 93 | 500 | critical while empty |
| Place template | ~21 unique prose + rows | 500–600 | doorway-shaped |
| Agency template | ~70–150 boilerplate + data | 300+ | data-dependent shell |
| Legal pages | 488–1,498 | — | adequate, all drafts |

**Location pages are the doorway risk.** `app/(public)/agencies/in/[...place]/page.tsx` renders a title, one sentence ("N agencies are listed in {place}…") and listing rows. Metadata differs only by place name and count. Both country and city hubs use the same `PLACE_MINIMUM = 3` gate (`lib/domain/places.ts:9`), so a country whose three indexed agencies all sit in one city produces a hub duplicating its city page. The 30-page warning threshold is not reached today (zero pages), but the template is the pattern that gets penalised at scale. Add a genuine place layer — market notes, contract/visa/housing context, dates — or keep place pages out of the index until it exists.

**E-E-A-T strengths:** a dedicated review-policy and trust page, a detailed evidence → moderation → reply → dispute → appeal workflow, under-18 protections, a candid conflict-of-interest disclosure, last-updated dates on guides, and precise industry mechanics (gross / invoiced / received / net; on-stay vs direct; partner commission). The writing is specific and coherent — the gap is attribution, not craft.

**E-E-A-T gaps, in order of severity:**

- **No named authorship.** No byline, no author field in the Guide type (`content/guides.ts:6-13`), and the JSON-LD author is the Organization rather than a Person (`app/(public)/guides/[slug]/page.tsx:26`). No human — director, editor, moderator lead — is named anywhere in public copy.
- **No editorial or corrections policy.** `POLICY_SLUGS` contains neither (`lib/domain/constants.ts:114-116`).
- **No sourcing.** Guides cite nothing — no company registers, unions, or authorities — only a general-information disclaimer (`messages/en/public.ts:166`).
- **Identity and contact are unverifiable.** `/about` offers contact only inside a member account (`messages/en/public.ts:146-156`); legal entity, registration, address and VAT are **"[… to be confirmed]"** placeholders (`content/legal.ts:21,123`), with 11 visible placeholders in the privacy policy alone. Every policy carries a "working draft" banner and is `noindex` (`app/(public)/legal/[slug]/page.tsx:32,47`). For a platform publishing reputational claims under YMYL rules, this fails the "who is responsible" test.
- **Core pages carry no update dates**; all three guides share one date (2026-12-15), and static sitemap entries have no `lastModified`.

**Review content is hidden by default.** The `summary` default (`lib/domain/settings.ts:41`) means agency pages and profiles show "Full reviews are for members" (`app/(public)/agencies/[slug]/page.tsx:37`, `components/directory/agency-profile.tsx:62-65`). The single most unique, most citable asset on the site is therefore absent from every crawlable page. Reviews also require only 60 characters (`lib/domain/reviews.ts:146`), inviting one-sentence entries.

**Additional template risks:** agency profiles index with no content minimum beyond `!synthetic` (`app/(public)/agencies/[slug]/page.tsx:26`), so an unclaimed agency with no description still publishes a near-empty page ("The agency has not added a description.", `components/directory/agency-profile.tsx:40-42`). There are **no 30-page warning or 50-page hard-stop gates** anywhere in the codebase — `PLACE_MINIMUM = 3` is the only place gate.

**Metadata:** four descriptions exceed 155 characters (home 161, `/agencies` 157, `/about` 167, first guide 161); two titles exceed 60 (home 66, `/agencies` 66 after the suffix). Place metadata is one template differing only by place and count; agency metadata is one fixed pattern.

**Readability:** Flesch scores are 51.7–55.0 on home, how-it-works, membership, trust and privacy (privacy at 26.8 words per sentence); guides score 65–74. For an international, ESL-heavy audience the core pages should target 60+.

**Internal linking:** `/about` and `/trust` contain zero in-content links; guides never link to `/trust`, `/how-it-works` or `/legal/reviews`. The trust cluster is not interlinked — a missed authority signal on exactly the pages that need it.

## On-Page SEO — 88/100

All 11 public URLs have a unique `<title>`, a unique meta description (132–167 chars), a correct absolute canonical, exactly one H1, and an H1 that matches page intent. Internal linking is sound: homepage reaches every hub and all legal pages; guides cross-link each other and the directory. Open Graph and Twitter cards are configured per page with generated share images.

Deductions: `/withdraw` emits `Withdraw from a membership | MAD. | MAD.` (L1); the homepage title is 66 characters after the template suffix and will truncate in some SERPs; `/membership` at 27 characters is under-optimised for the queries that matter ("model agency membership price", "how much does MAD. cost").

## Schema / Structured Data — 70/100

Emitted today: `Organization` + `WebSite` + `SearchAction` on `/`; `BreadcrumbList` on every page; `Organization` + `AggregateRating` on agency profiles; `ItemList` on place pages; `Article` + `BreadcrumbList` on guides; `FAQPage` on `/how-it-works`. Every block parses, uses `https://schema.org`, and resolves absolute URLs. No deprecated types anywhere.

Defects: `Article.publisher` lacks the Google-required `logo` and references an `@id` node that is not on the page (H2); the `Article.image` and every `og:image` URL 500s (C4); `FAQPage` is ineligible for a commercial directory (M1); place-page `ItemList.numberOfItems` counts synthetic rows that are filtered out of `itemListElement`, producing count/position gaps (M2).

## Performance — 76/100

Measured on a dev server, so treat as directional. Lab probe at 390×844, 4× CPU, Slow 4G: FCP/LCP 780–932 ms, CLS 0.0004–0.0196, TBT 110–123 ms, DOM 260–381 nodes, ~1.0–1.1 MB transfer.

Structural strengths: **LCP is text**, not an image — there is no raster hero; every `<img>` has width/height; no third-party scripts at all (Stripe is server-only); fonts are self-hosted with `display: swap` and adjusted fallbacks; no `next/image` pipeline to fight (`images.unoptimized: true`).

Problems: production HTML is `no-store` on every public route (H2) — this is the biggest TTFB/LCP lever and directly feeds Google's CWV assessment; three SVG preloads (55 KB) are emitted before the render-blocking stylesheet on `/`, and `wide-ink.svg` (16.7 KB) is hidden below `xl` yet downloaded on phones; body copy is 15px and the theme `<select>` is 14px, which triggers iOS focus zoom.

## Images — 92/100

Every image has alt text, explicit dimensions, and lazy loading except the hero (correctly `fetchPriority="high"`). Assets are small: brand PNGs 16–48 KB, SVG marks 24–64 KB. Missing: no AVIF/WebP for the brand PNGs, the two 64 KB SVG lockups are heavy for what they draw, and the mobile-hidden `wide-ink.svg` is still fetched.

## AI Search Readiness — 62/100

Good foundations: `llms.txt` exists and is honest, semantic HTML with clean heading order, fully server-rendered content, self-contained definitions ("A mother agency is usually your first agency…"), numeric rules that models quote (3-review minimum, 1–5 scale, 14-day withdrawal), structured data on every template, and a review methodology a machine can summarise.

Gaps: no `Person` author, no `sameAs`/`contactPoint` on the Organization, no external sources or citable industry statistics, no update dates on core pages, `llms.txt` lists only 8 links and no agency or place index, and — most consequential — review bodies are hidden by default, so the evidence that would earn citations is not in the HTML. Crawler access is fine: `robots.txt` has no `GPTBot`/`ClaudeBot`/`PerplexityBot` blocks.

## What was checked and passed

- Server-rendered indexable content on every public route; JS-disabled renders complete pages.
- No horizontal overflow at 360–1440 px; no console errors; contrast AA in light and dark.
- Security headers present and correct; CSP nonce applied.
- No deprecated schema; no `HowTo`; no third-party scripts; no ads or embeds.
- All 11 sitemap URLs return 200; XML valid; no redirect chains.

## Raw captures

Screenshots and measurements: `/tmp/mad-seo-screenshots/` (desktop, mobile, tablet, landscape, dark, drawer, no-JS; `results.json`, `extra.json`).
