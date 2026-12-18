# Review Flows, Contracts, Stars, Pricing and Directory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make MAD. a complete post-application platform: every active member type can review every other member type (never themselves), reviews follow a one-question-at-a-time star/yes-no/comment flow with the categories from the supplied references, models add local-agency contracts, `/membership` shows live Stripe prices, and mobile directory listings show average star ratings for agencies, models, photographers and brands.

**Architecture:** Keep the existing two review tables for backward compatibility and add two sibling tables (`photographer_reviews`, `brand_reviews`) plus shared child links, while moving shared review logic behind four-target metadata in `lib/domain/reviews.ts`. Generalise `professional_relationships` to target all four profile types, add one-to-one contract details for model-added local agencies, and drive a single client review wizard from constants shared with server validation. Ratings are computed through one four-target reputation module and rendered through one shared star-summary component on public and member lists.

**Tech Stack:** Next.js 16 App Router, React server components, client components for the review wizard, Drizzle ORM/Postgres migrations, next-intl, Tailwind, Better Auth, Stripe SDK, Bun unit/integration tests, Playwright (later), Playwright staging smoke.

**Spec:** Product inputs from the conversation of 2026-12-18 and reference images in `/Users/tanyageorgieva/Downloads/` (inventory below). No separate design doc exists; this plan is the design record.

## Global Constraints

- Follow `/Users/tanyageorgieva/Repos/modelagenciesdirectory/.claude/worktrees/application-type-flows/AGENTS.md`: read `node_modules/next/dist/docs/` before changing Next.js conventions.
- Global code style: do not add comments unless something is genuinely non-obvious and cannot be made clear in code.
- Local agencies are **not** a login/application role. They are records models add through “Add contract”. The database `agency_kind` enum keeps `local`; `local_agency` stays a legacy member role only, and `verified_agency` stays a legacy product only.
- Every currently active member role (`freelance_model`, `represented_model`, `mother_agency`, `photographer`, `brand_client`) can review every target profile type (`agency`, `model`, `photographer`, `brand`), and every profile can be reviewed by every active role, except a member reviewing themselves, their own agency, or their own model profile.
- Keep existing compliance rules: evidence-backed relationships, moderation before publication, right of reply, disputes/appeals, anonymity of reviewers, truthfulness attestation, guardian checks for minors, minimum-review threshold from `reputation.minimum_reviews`, no appearance/personal-life ratings for models, contact-detail filtering, and GDPR export/erasure.
- Keep MAD.’s existing brand/design system (ivory/ink/gold, existing typography, spacing, controls, accessibility gates). Do not copy competitor branding, colours or screenshots literally; use them for information architecture, question wording and feature scope.
- Numeric star scale is `1..5` for every star category; yes/no answers are booleans, not stars.
- Do not run or modify the shared `mad_test` database. Use a private temporary Postgres cluster for migrations and tests.
- Preserve Pass 1 work already in the worktree: local-agency login role and proof-of-identity removed, migration `0010_remove_local_agencies.sql` created, single-role policy in place. This plan adjusts the Pass 1 directory filter where model-added local agencies must become visible again.

## Reference Inputs and Decisions

### Reference images in `/Users/tanyageorgieva/Downloads/`

| Reference | What it establishes |
|---|---|
| `1011f415-3fcd-4fa3-9407-4fa8290194c5.jpeg` | Agency star categories and exact question wording (9 categories). |
| `7adeaba6-e749-4420-9f31-0e5aac182b47.jpeg` | Agency yes/no questions (12 items). |
| `01606133-bed0-419b-b099-2fd8a235145b.jpeg` | Contracts screen: list of agency contracts with name, city and country; primary “Add contract” action. |
| `e2a783d9-670b-4f5a-8ec0-6f1e6e6e0292.jpeg`, `ef3e9294-d98e-49cc-9bdf-a0444a90ae76.jpeg` | Mobile list rows with agency name, city/country, star row and numeric average, plus Mother/Booking tabs. |
| `e060bf9c-3f16-41cb-933b-142d5144a60a.jpeg`, `4efdce1b-57b8-4884-bf8e-945241a5a151.jpeg`, `e7c87a23-dba0-430e-ab8e-c53a82d7e0d4.jpeg` | Profile header with rating summary, expandable category breakdown with percentage bars, Rate/Update rating and Comment actions. |
| `39732c95-3403-4efa-a3f8-1080972c952a.jpeg` | Agency search by country list and an inline “Agency name, city or country” search field. |
| `46bffdeb-16a5-40b4-9d6a-f4ae8b45360a.jpeg` | Gated full details/rates behaviour on profiles: summary is visible, deeper information requires subscription. |
| `5ced449e-8f64-427f-9abe-0b35b7f4e5c7.jpeg`, `d00764fb-7d1c-4978-81ce-ef1c3be5f728.jpeg` | Public profile gating and public navigation/footer breadth. |
| `5adeb8a2-f511-4cb5-94f7-b21ce6cb84bb.jpeg`, `46bffdeb-16a5-40b4-9d6a-f4ae8b45360a.jpeg` | Mobile feed/notification affordances; not a request to add a public social feed. |

### Exact question sets

**Agency star categories (9), each 1–5:**

1. `financial_transparency` — “How transparent was the agency about your rates, commissions and deductions?”
2. `payment_reliability` — “Were you paid correctly and within the agreed timeframe?”
3. `booking_opportunities` — “Did the agency provide sufficient and relevant job opportunities?”
4. `management` — “How professionally did the agency manage your bookings and career?”
5. `communication` — “How responsive, clear and professional was the agency?”
6. `accommodation` — “If accommodation was provided, how would you rate its quality and conditions?”
7. `transportation` — “How would you rate the transportation arrangements for castings and jobs?”
8. `contract_transparency` — “Were contracts and working conditions clearly explained before signing?”
9. `overall_experience` — “How would you rate your overall professional experience with this agency?”

**Agency yes/no questions (12):**

1. `informed_rate` — “Were you informed of your exact model rate before accepting each booking?” (positive = yes)
2. `commissions_communicated` — “Were agency commissions clearly communicated?” (positive = yes)
3. `deductions_explained` — “Were all deductions and expenses explained in advance?” (positive = yes)
4. `paid_agreed_amount` — “Did the agency pay you the agreed amount?” (positive = yes)
5. `paid_on_time` — “Did you receive payment within the agreed timeframe?” (positive = yes)
6. `unexpected_expenses` — “Were you ever charged unexpected or undisclosed expenses?” (positive = no)
7. `accommodation_charges` — “Were you ever charged for accommodation that was not previously agreed upon?” (positive = no)
8. `website_charge` — “Were you ever charged for being listed on the agency’s website?” (positive = no)
9. `written_confirmations` — “Did the agency provide you with written booking confirmations?” (positive = yes)
10. `cancellations_communicated` — “Were cancellations and changes to bookings communicated in advance?” (positive = yes)
11. `treated_professionally` — “Were you treated professionally and respectfully?” (positive = yes)
12. `respected_terms` — “Did the agency respect the terms of your agreement?” (positive = yes)

**Model star categories (10), each 1–5:**

- `professionalism` — “How professional was this model during the booking?”
- `punctuality` — “How punctual and ready was this model?”
- `communication` — “How clear and responsive was this model?”
- `reliability` — “How reliable was this model in following through?”
- `work_ethic` — “How strong was this model’s work ethic on set?”
- `attitude` — “How positive and cooperative was this model’s attitude?”
- `adaptability` — “How well did this model adapt to changes and direction?”
- `preparation` — “How well prepared was this model for the booking?”
- `contractual_compliance` — “How well did this model respect the terms of the agreement?”
- `overall_experience` — “How would you rate your overall professional experience with this model?”

**Photographer star categories (10), each 1–5:** `professionalism`, `communication`, `punctuality`, `respect`, `working_environment`, `creative_direction`, `image_quality`, `image_delivery`, `contract_transparency`, `overall_experience`. Wording uses the category label for labels and explicit prompts: “How professional was this photographer on set?”, “How responsive, clear and professional was the photographer?”, “How punctual was the photographer?”, “How respectful was the photographer towards you and the team?”, “How safe and professional was the working environment?”, “How clear and constructive was the creative direction?”, “How would you rate the quality of the images?”, “How reliably and on time were the images delivered?”, “Were contracts and working conditions clearly explained before the shoot?”, “How would you rate your overall professional experience with this photographer?”

**Brand/client star categories (10), each 1–5:** `professionalism`, `communication`, `punctuality`, `payment_reliability`, `financial_transparency`, `organisation`, `respect`, `working_conditions`, `contractual_compliance`, `overall_experience`. Prompts: “How professional was the brand or client?”, “How responsive, clear and professional was the brand or client?”, “How punctual were schedules and the booking?”, “Were you paid correctly and within the agreed timeframe?”, “How transparent was the brand about rates, usage and expenses?”, “How well organised was the booking and shoot?”, “How respectful was the brand towards you and the team?”, “How would you rate the working conditions on set?”, “Did the brand respect the terms of the agreement?”, “How would you rate your overall professional experience with this brand or client?”

**Local-agency contract details (model-added):**

- Contract upload (one or more files; stored as relationship evidence using the existing private encrypted file path).
- “When were you signed with this agency? From when to when?” → relationship `startedOn` / `endedOn`.
- “How much did you earn?” → `earningsAmount` (integer cents) + `earningsCurrency` (3-letter code, default `EUR`).
- “What was the agency percent / model percent of earnings?” → `agencyPercent` and `modelPercent` (`0..100`, both persist; no forced sum because real contracts vary).
- “How fair were the agency expenses (flight ticket, model apartment, driver/transportation to jobs and castings, comp cards)?” → `expenseFairness` (`1..5` star).
- “Were you charged for being on the agency’s website?” → `websiteCharged` boolean.

### Decisions and assumptions

1. **Keep relationship verification for review eligibility.** Every role can create a documented relationship with any target type; reviews still require a verified relationship with that exact target. This preserves the compliance/evidence model. Models get a dedicated Contracts screen whose “Add contract” creates/links a local agency profile and a relationship with contract details and uploaded evidence. Alternative considered: direct ratings with no relationship; rejected because it breaks evidence-backed review policy.
2. **Two new review tables, not a full schema rewrite.** Add `photographer_reviews` and `brand_reviews` mirroring `model_reviews`; extend shared child tables (`review_scores`, `review_responses`, `review_disputes`, `review_evidence`, `moderation_events`) with the two new FK columns. This keeps existing data and admin routes working while existing code paths stay intact.
3. **UI labels for agency kind.** Database `kind` stays `"local"`; screenshots use “Booking” for model-added local agencies. Display local as “Booking agency” and add Mother/Booking segmented filtering on agency lists; the underlying API uses `kind=local`/`kind=mother`. If product prefers “Local agency”, only translation labels change.
4. **Contract upload is required for a model-added local contract**, matching the “add contract” reference and existing relationship evidence rules. The relationship still goes through the existing verification queue before a review can be written.
5. **Membership price source is Stripe only.** Remove “to be confirmed” copy and make the storefront read live Stripe prices; fix stale/null pricing settings so they do not display unconfirmed text. Running `bun run stripe:setup` against the real Stripe account is an operator action and must only be performed with explicit approval; the application code must not create Stripe products at runtime.
6. **Star average definition:** average of the target type’s category averages (unweighted mean of categories with a score), excluding yes/no answers. Display `RatingScale` + numeric average + review count. If `reputation.minimum_reviews` hides an average, keep the policy; to match the screenshots’ two-review case, operators can set `reputation.minimum_reviews` to `1`. Implementations must not invent per-review weights.
7. **Review cards use comment-first presentation.** Keep `title`/`body` columns for compatibility; wizard collects one comment body and optional short title (default title is derived server-side from target/date if omitted). Cards render body first; title only when meaningful.
8. **Local agencies can be visible publicly.** Model-added local agency profiles (`kind='local'`) are listed in the directory like mother agencies after creation, with their kind shown and filterable; Pass 1’s public filter restricting agencies to `kind='mother'` must be relaxed for local contract-created listings.
9. **No public social feed, like counts, or comment threads.** The reference home/notification screens show social affordances but the requested scope is reviews + contracts + stars + directory; do not add feed/comments beyond existing right-of-reply.

## Review Focus

- **Self-review and own-organisation impossible paths:** a model reviewing their own model profile, a photographer reviewing themselves, a brand reviewing itself, and an agency representative reviewing their own agency; also a model with two profiles must not cross-review self through a relationship. Every target type needs an explicit 403/domain error and test.
- **Category/dimension mismatch on submission:** a review with a missing, extra, or wrong-target dimension (for example photographer dimensions sent to an agency review) must fail validation, never save partial scores. Yes/no answers with a missing or unknown key must fail with `invalid:answers=...`.
- **Stale pre-existing data:** old model reviews have 6 dimensions, old agency reviews have 8; after new dimensions are added, reputation must render missing category averages as unavailable without crashing, and `summarise` must keep working for zero/old data.
- **Contract-created local agency duplication:** adding a second contract for the same agency/name+city+country must reuse the existing local agency profile or surface a clear duplicate error, not create duplicate directory listings; self-created agency profiles must never be reviewable by their creator.
- **Stripe/price failure:** `/membership` and `/app/membership` must never show “to be confirmed”. When Stripe is unavailable they must fail safely without leaking secret values, and checkout must not show a price that differs from `checkedPrice`.
- **Wizard partial state / double submit:** navigating back keeps answers, refresh does not silently publish partial data, and rapid double-click on Publish creates only one review.
- **Right-of-reply/reachability for individual targets:** photographer/brand replies use the profile owner; guardian-only model cases continue to work for new review types.

---

## Architecture and File Map

### Data model

#### `lib/domain/constants.ts`

Add and export:

```ts
export const REVIEW_TARGET_TYPES = ["agency", "model", "photographer", "brand"] as const;
export type ReviewTargetType = (typeof REVIEW_TARGET_TYPES)[number];

export const AGENCY_DIMENSIONS = [
  "financial_transparency", "payment_reliability", "booking_opportunities", "management", "communication",
  "accommodation", "transportation", "contract_transparency", "overall_experience",
] as const;

export const AGENCY_YES_NO_QUESTIONS = [
  "informed_rate", "commissions_communicated", "deductions_explained", "paid_agreed_amount", "paid_on_time",
  "unexpected_expenses", "accommodation_charges", "website_charge", "written_confirmations",
  "cancellations_communicated", "treated_professionally", "respected_terms",
] as const;
export type AgencyYesNoQuestion = (typeof AGENCY_YES_NO_QUESTIONS)[number];

export const MODEL_DIMENSIONS = [
  "professionalism", "punctuality", "communication", "reliability", "work_ethic", "attitude", "adaptability",
  "preparation", "contractual_compliance", "overall_experience",
] as const;

export const PHOTOGRAPHER_DIMENSIONS = [
  "professionalism", "communication", "punctuality", "respect", "working_environment", "creative_direction",
  "image_quality", "image_delivery", "contract_transparency", "overall_experience",
] as const;

export const BRAND_DIMENSIONS = [
  "professionalism", "communication", "punctuality", "payment_reliability", "financial_transparency",
  "organisation", "respect", "working_conditions", "contractual_compliance", "overall_experience",
] as const;

export const DIMENSIONS_BY_TARGET: Record<ReviewTargetType, readonly string[]> = {
  agency: AGENCY_DIMENSIONS, model: MODEL_DIMENSIONS, photographer: PHOTOGRAPHER_DIMENSIONS, brand: BRAND_DIMENSIONS,
};
export const ALL_DIMENSIONS = [...new Set(Object.values(DIMENSIONS_BY_TARGET).flat())] as [string, ...string[]];
```

Expected new enum values not present before: `transportation`, `attitude`, `adaptability`, `preparation`, `respect`, `working_environment`, `creative_direction`, `image_quality`, `image_delivery`, `organisation`, `working_conditions`. Confirm `overall_experience`, `financial_transparency`, `payment_reliability`, `contract_transparency`, `contractual_compliance`, `communication`, `punctuality`, `professionalism` already exist.

#### `lib/domain/review-questions.ts` (new, shared client/server, browser-safe)

A single source of truth for wizard order and prompts:

```ts
export type ReviewQuestion =
  | { kind: "stars"; key: string; promptKey: string }
  | { kind: "yes_no"; key: AgencyYesNoQuestion; promptKey: string; positiveAnswer: boolean };
export const REVIEW_QUESTIONS: Record<ReviewTargetType, readonly ReviewQuestion[]>;
export const reviewStepsFor = (type: ReviewTargetType): readonly ReviewQuestion[];
```

`REVIEW_QUESTIONS` includes the exact prompts above (stored in next-intl messages under `reviews.questions.<type>.<key>` and `reviews.yesNo.<key>`). `positiveAnswer` is true for Q1–5,9–12 and false for Q6–8.

#### `lib/db/schema/reviews.ts`

Extend without removing existing tables:

1. `professionalRelationships`:
   - Add `targetPhotographerId: text("target_photographer_id").references(() => photographerProfiles.userId)`
   - Add `targetBrandId: text("target_brand_id").references(() => brandClientProfiles.userId)`
   - Replace `relationship_one_target` check with `num_nonnulls(target_agency_id, target_model_id, target_photographer_id, target_brand_id) = 1`.
   - Drop/replace `relationship_direction` check so any `MEMBER_ROLES` value can target any of the four columns (legacy `local_agency` kept allowed in DB check only for old rows).
   - Add indexes on new target columns as needed.
2. New `photographerReviews` table: mirror `modelReviews` with `photographerId: text("photographer_id").notNull().references(() => photographerProfiles.userId)`, `reviewerAgencyId`, relationship FK, title/body/status/flags/version/deadline/submittedAt/publishedAt/createdAt, unique per relationship partial index, indexes.
3. New `brandReviews` table: mirror `modelReviews` with `brandId: text("brand_id").notNull().references(() => brandClientProfiles.userId)`.
4. Relax `agency_review_direction` and `model_review_direction` checks to allow all active member roles (and keep legacy values where needed); no direction restriction beyond role existence.
5. Add to `reviewScores`: `photographerReviewId`, `brandReviewId`; replace `review_score_dimension` check with four branches using `DIMENSIONS_BY_TARGET`; add unique constraints per new review id + dimension.
6. Add `photographerReviewId`, `brandReviewId` to `reviewResponses`, `reviewDisputes`, `reviewEvidence`, `moderationEvents`; generalise one-review checks using `num_nonnulls` over four review columns; add partial unique indexes for response per new review; add indexes for moderation events.
7. New `agencyReviewAnswers` table: `id uuid pk`, `agencyReviewId uuid references agencyReviews.id onDelete cascade`, `question text not null`, `answer boolean not null`, unique `(agencyReviewId, question)`, check question in quoted `AGENCY_YES_NO_QUESTIONS`.
8. New `relationshipContracts` table: `relationshipId uuid pk references professionalRelationships.id onDelete cascade`, `earningsAmount integer`, `earningsCurrency text notNull default 'EUR'`, `agencyPercent smallint`, `modelPercent smallint`, `expenseFairness smallint`, `websiteCharged boolean`, range checks `earnings_amount >= 0`, percentages `0..100`, `expense_fairness between 1 and 5`.
9. Export schema objects via existing `lib/db/schema/index.ts` automatically (`export * from "./reviews"`).

#### Migrations

- `drizzle/0011_reviews_all_roles_and_dimensions.sql` + `drizzle/meta/0011_snapshot.json`, journal idx 11:
  - Recreate `review_dimension` enum with all `ALL_DIMENSIONS` values (safest pattern: rename old type, create new type, alter `review_scores.dimension` with `USING dimension::text::review_dimension`, drop old type). This avoids Postgres “unsafe use of new enum value in same transaction” errors.
  - Drop/recreate relationship target/direction checks and add target columns and FKs.
  - Create `photographer_reviews`, `brand_reviews`, `agency_review_answers`, `relationship_contracts`.
  - Add child FK columns/checks/indexes to `review_scores`, `review_responses`, `review_disputes`, `review_evidence`, `moderation_events`.
  - Drop/recreate old review-direction checks.
  - Postgres enum `approval_subject` needs review types if guardian approvals are extended; plan option: add `model_review`, `photographer_review`, `brand_review` and update `guardians.ts` mapping, or reuse `agency_review` only if existing code already does. Recommended: add explicit values and map correctly.
- `drizzle/0012_contracts_and_pricing.sql` + snapshot/journal idx 12:
  - Update stale pricing settings: convert explicit `null` JSON pricing rows to `"stripe"` (only where key like `pricing.%`), leaving explicitly `free`/`closed` unchanged. If product wants admins able to close, keep `closed`; only null/unset should default to Stripe.
  - Any additional contract normalization is already in 0011; keep 0012 small.

Both migrations must be added to journal and snapshots copied from previous as done for 0010. Verify `select count(*) from drizzle.__drizzle_migrations` advances to 12 on a private DB.

### Domain modules

#### `lib/permissions/matrix.ts` and `lib/permissions/check.ts`

- Capability additions:
  - `review_photographer`: `relationship` for all 5 active roles.
  - `review_brand`: `relationship` for all 5 active roles.
  - `review_agency` and `review_model`: change every active role to `relationship` (all roles to every other role).
- `ReviewTarget` union: `type: ReviewTargetType`, `id: string`, optional `kind`, optional `userId`.
- `RelationshipFacts`: add `targetPhotographerId: string | null`, `targetBrandId: string | null`.
- `targetCapability(type)` maps each type to capability.
- `checkDirection`: only self checks. Agency: `actor.agencyIds.includes(target.id)` or actor owns? For agency actor target own agency forbidden. Model: target.userId === actor.userId or target.id === actor.modelProfileId. Photographer/brand: target.userId === actor.userId. Do not use reviewer role to deny.
- `authorizeReview`: require matching relationship target ID for any of four columns and `relationship.role === role`? With single-role, actor has one role; keep equality check if relationship.role equals authorized role; if legacy mismatches, permit? Existing rule says relationship direction; for all roles allowed, relationship.role should be reviewer's role at creation. Keep `relationship.role === role` as audit integrity; update tests to use single active role.
- Ensure owner of agency profile is not allowed when actor.agencyIds includes target: IDs from agencyRepresentatives; also brand/photographer own profile user ID matches.

#### `lib/domain/relationships.ts` + admin relations

- Input schema adds `photographerId: z.uuid().optional()`, `brandId: z.uuid().optional()`; require exactly one of the four target IDs.
- `RELATIONSHIP_DIRECTIONS` becomes all active roles for every target; `assertDirection` either removed or compares member roles (support legacy local_agency only in DB).
- `reviewTarget(db, type, id)` resolves:
  - `agency`: existing, listed, non-archived, returns kind.
  - `model`: visibility members, non-archived, userId, name professionalName.
  - `photographer`: `photographerProfiles` where userId=id, visibility members, archived null -> `{ type, id: userId, userId, name: professionalName }`.
  - `brand`: `brandClientProfiles` where userId=id, visibility members, archived null -> `{ type, id: userId, userId, name: companyName }`.
- Self-target checks in `createRelationship`/`new page`: target.userId === actor.userId; agency own id; for model `target.id === actor.modelProfileId`.
- `duplicateExists` generalized over target tuple.
- `myRelationships`: left join photographerProfiles/brandClientProfiles; union reviewed ids from all four review tables; return `targetName`, `targetArchived`, `hasReview`, target type.
- `relationshipQueue`, `relationshipForStaff`, `isInvolvedInRelationship` extended for new columns and names; `isInvolved` checks target photographer/brand userId equals actor.userId and guardians.
- Admin schema/forms (`components/admin/relationship-form.tsx`, `relationship-details.tsx`, `app/admin/relationships/*`, `lib/domain/admin-profiles.ts` or relationships admin ops) add target photographer/brand user IDs/selects, validation, details; relationship filters remain.
- `/app/relationships/new/page.tsx`: query selects target type from `agency|model|photographer|brand`; labels; button copy; calls `requireCapability(targetCapability(type))` and `reviewTarget`.
- Contracts op separate in `lib/domain/contracts.ts` (see Task 9).

#### `lib/domain/reviews.ts`

Refactor helper layer to map four types:

```ts
const TABLES = {
  agency: agencyReviews,
  model: modelReviews,
  photographer: photographerReviews,
  brand: brandReviews,
} as const;
const TARGET_COLUMNS = {
  agency: agencyReviews.agencyId,
  model: modelReviews.modelId,
  photographer: photographerReviews.photographerId,
  brand: brandReviews.brandId,
} as const;
const CHILD_COLUMNS = {
  scores: { agency: reviewScores.agencyReviewId, ... },
  responses: { ... }, disputes: { ... }, events: { ... }, evidence: { ... },
} as const;
```

`ReviewRow.type: ReviewTargetType`; `reviewLink(type,id)` returns corresponding object `{ agencyReviewId } | { modelReviewId } | { photographerReviewId } | { brandReviewId }`; `targetName` resolves four target tables; `speaksForTarget`:
- agency: representative check as now.
- model: existing self/guardian logic.
- photographer/brand: target row `userId` equals actor.userId -> "yes" (guardian only not relevant unless minor; handle minor same as model if guardian verified and target user is minor? optional; use helper).
`notifyTarget`: for photographer/brand notify user id; model as now; agency `notifyAgency`.
`submitReview`:
- Accept `relationshipId`, `body` (comment; 20..4000), optional `title` (5..120; default `${targetName} review` truncated to 120), `scores` for target type dimensions, optional `answers` for agency yes/no when target agency, optional `contract` details? Contract fields stored on relationship/relationshipContracts; wizard may send `contract` only when creating via contract flow? Review form for agency shows contract fields from relationship; read-only/editable? Design: `POST /reviews` accepts `scores`, `answers` (required for agency type exactly all 12 booleans), `body`, optional `title`, `truthful`; `relationshipId`. Contract fields are saved via `POST /contracts` or `PATCH /contracts/:relationshipId` before review; review request reads contract details from relationshipContracts for agency display.
- Validate score completeness against `DIMENSIONS_BY_TARGET[type]` using module-level `scoresFor`; exact no extra keys.
- Agency `answers`: schema `z.record(z.enum(AGENCY_YES_NO_QUESTIONS), z.boolean())`; require every question; throw `invalidField("answers","answers_incomplete")` or `"bad_choice"`.
- Create review row in correct table; insert scores with correct FK; insert agencyReviewAnswers if agency; moderation events/audit; `askGuardian` subject type update if needed.
- `checkText`: apply `mentionsAppearance` for model targets only (existing); contact check all; maybe for photographer/brand also no appearance? Existing model-only; preserve.
- `abuseFlags`: loop over four tables, target ID per table; retaliation tables etc.
- `amendReview`, `moderate`, `announce`, `publishDue`, `respond`, `decideResponse`, `reviewExtras`, `myReviews`, `reviewsAbout`, `moderationQueue`, `pendingResponses`, `typeParam` all generalized. `reviewsAbout`: include actor's agencyIds for agency reviews, actor.modelProfileId + ward models for model reviews, actor.userId for photographer/brand reviews (self target); for wards maybe not needed.
- `moderate approve`: reachable logic currently `type === "model" || agency rep exists`; generalize: for photographer/brand target owner exists; for agency check reps; if no reachable (unclaimed agency) publish directly. For all individual profiles reachable.
- `reviewExtras` returns `answers` for agency review; include in UI/export. `scores` order use `DIMENSIONS_BY_TARGET[review.type]`.
- `reviewOperations` types path param accepts four target values; input includes `answers` optional, title optional.
- New op? `POST /reviews/:type/:id/...` paths unchanged but typeParam accepts four.
- `myReviews`: all four tables; `reviewsAbout`: four target filters.

#### `lib/domain/published-reviews.ts`

- `publishedReviews(db, type: ReviewTargetType, targetId, limit=50)` uses map for table/target/score link/response link; scores and responses ordered; include `answers: boolean[]` for agency? Extend `PublishedReview` with `answers: Array<{ question: AgencyYesNoQuestion; answer: boolean }>`; `reviewerRole` can be any MemberRole; `type`.
- Return `answers` only for agency reviews (query `agencyReviewAnswers`).

#### `lib/domain/reputation.ts`

- `emptyReputation(type: ReviewTargetType)`, `summarise(type, reviewCount, rows, minimum)`, `reputationOf(db, type, ids, minimum)` for four types; optionally include yes/no summary counts? Plan: keep `Reputation` shape plus optional `answers?: Array<{ question, yes, no, positivePercent }>` computed for agency only when requested on profile; lists don't need.
- `CATEGORY_COUNT` per target.
- Existing tests for agency/model must still pass for old 8/6 dimension data; missing new categories yield `average: null` and average includes only present categories (or count only 9/10 categories; existing `summarise` uses values of non-null; acceptable). Explicit expected: old agency review with 8 scores gets new transportation average null; mean of categories with scores is unchanged? Wait existing agency average currently mean over non-null categories; if we add missing null, same mean because values length only non-null. Good.

#### `lib/domain/agencies.ts`, `models.ts`, `photographers.ts`, `brands.ts`, `public-directory.ts`

- Add reputation for photographer/brand list rows and profile queries (`reputationOf(db, type, ids, minimum)`); models already has reputation, ensure includes new dimensions automatically; list rows expose `reputation` (average/count).
- Public summaries: extend `PublicSummary` with `rating: { average: number | null; count: number }` (or `ratingAverage`/`ratingCount`), computed with `reputationOf` for all four types and attached to `searchPublicDirectory` / `publicSummary` / countries? For public summary list and profile header. This exposes only aggregate rating, not category breakdown or yes/no; keep category details gated for public.
- Agency public filters: re-enable `kind` optional filter (`"mother"|"local"`) in `agencyFilterSchema` and staff schema; remove hardcoded `kind="mother"` conditions in `searchAgencies`, `agencyBySlug`, `agenciesByIds`, `listedAgencyCount`, `public-directory.ts` `agencyListed`/`publicSummary` so local agency records created by models appear. Admin agency kind select options `mother`/`local` restored in `/admin/agencies/[id]` and page filter; list displays Booking agency label for local.
- `PublicAgency` kind remains `"mother"|"local"`.
- Models/photographers/brands list pages include rating star summary.

### Frontend architecture

#### Shared rating summary component

`components/ui/rating-summary.tsx` (server-safe, imports `RatingScale`):

```tsx
export function RatingSummary({
  average, count, label, size = "sm",
}: { average: number | null; count: number; label: string; size?: "sm" | "md" }) {
  // count > 0 and average !== null: RatingScale + numeric average.toFixed(1) + "(count)"
  // count > 0 and average === null: "N reviews" / no stars
  // count === 0: return null (or "No reviews" only on profile)
}
```

Mobile/public cards render `<RatingSummary average={summary.rating.average} count={summary.rating.count} label=... size="sm" />` below location. Member list rows for agencies/models/photographers/brands render rating aligned right on mobile (`grid-cols-[1fr_auto]`, stars + number); profile headers render rating line under location; `ReputationPanel` remains expanded category breakdown with `RatingBreakdown` including new dimensions and yes/no summary if on agency profile. Ensure min 44px touch targets and no horizontal overflow at 390px.

#### Agency profile/profile cards

- `components/directory/agency-search.tsx` `AgencyRow`: already shows stars; keep, update place line to `agency.city, countryName(...)` and add `RatingSummary` style if needed; add Mother/Booking tabs or filter control via `agencyFilterSchema.kind`.
- `components/directory/public-directory-list.tsx`: show rating line on cards; cards are 2-column on phone; keep existing image ratios; rating below country, compact.
- `components/directory/agency-profile.tsx`: header add rating summary and Mother/Booking badge/actions; existing actions Rate/Update? Current profile has save/review/report; update CTA label to "Rate"/"Update rating" depending existing review (needs `hasReview` flag or "Write review" link). The wizard flow should be linked from Rate. Keep reply/comment? “Comment” in screenshots likely review text; implement "Rate" / "Update rating" and "Add comment" optional; simple: if existing review show "Update rating" disabled until amend? Existing amend only after dispute; maybe allow updating own review through same wizard before moderation? Plan: rate creates review; existing reviewed shows "Review submitted"; skip Update rating unless amend allowed. We can label button "Rate" and on reviewed "Update rating" pointing to new/edit flow if we allow edit; keep scope: allow editing own review through `POST /api/v1/reviews`? We'll implement update only if review still submitted? Hmm reference shows Update rating. Add `PATCH`? Simpler: store drafts client-side no. For plan, specify "Rate" opens wizard; if reviewer already has non-withdrawn review for relationship, show "Update rating" and allow resubmit by amending existing review via new op or reuse amend after status? Need add op `PUT /reviews/:type/:id` or allow amend own review anytime before publish? Could extend `amendReview` permission to own review regardless of dispute if status submitted/right_of_reply; but response window. Let's include in plan: add `PATCH /reviews/:type/:id/revise` for own review before publication, and show Update rating; not critical for initial maybe. We'll note "write/update rating" wizard.
- Model/photographer/brand profile pages: add ReputationPanel, ReviewCard lists, Rate button; `components/directory/review-card.tsx` render four types and dimensions and answers.

#### Review wizard (client component)

`components/reviews/review-wizard.tsx`:

- Props:
```ts
interface ReviewWizardProps {
  relationshipId: string;
  targetType: ReviewTargetType;
  targetName: string;
  initialContract?: ContractValues;
  existingReviewId?: string;
}
```
- State: step index over `REVIEW_QUESTIONS[targetType]` + optional contract section for agency + final comment step; `scores: Record<string, number>`, `answers: Record<AgencyYesNoQuestion, boolean | null>`, `comment: string`, `truthful: boolean`, `submitting/error`.
- Steps UI (mobile-first, also desktop centered card):
  - Header: Back arrow (aria-label Back), progress “Step X of N” or dots, target name.
  - For agency contract prereq: if no contract details, first step is compact contract section fields (upload contract, signed from/to, earnings, percentages, expense fairness 1-5, website charged yes/no) that saves via `/api/v1/contracts` before review; if contract exists, review steps start directly. Could be separate page `/app/contracts/new`; wizard from contract page prefilled.
  - Star step: prompt text (large heading), 5 star buttons each `aria-label="1 out of 5"` etc, selecting one enables Next; selected value visibly shown; Next button; Back.
  - Yes/no step: prompt + two large Yes/No buttons; disabled until selected; Back/Next.
  - Final step: comment textarea (label “Leave a review”; min 20 chars server; helper), optional title maybe hidden? Keep optional title input collapsed? Spec says comment box only. `truthful` checkbox required with existing sentence; `Publish` button; on success redirect `/app/reviews` (or target profile). Double-submit guarded `submitting` state and server idempotency/unique check.
- Styles use existing Button, Field, Panel, Notice; no new third-party libs; accessible keyboard/focus management (focus heading each step; aria-live for step progress; axe-compatible).
- Entry route `app/app/reviews/new/page.tsx`: load relationship; target type from target columns; if agency ensure contract details loaded; render wizard instead of `OpForm`; `reviewFields` can be retired/kept for amend page. Update amend page if exists (not shown maybe uses reviewFields?) Search `amend` route absent? `app/app/reviews` may have amend route not in file list? find maybe dynamic route; plan update any usage.
- `messages/en/reviews.ts`: add `wizard` strings, question prompts, yes/no prompts, contract fields; remove/soft-deprecate old title/scores form labels; keep API field messages.

#### Contracts/local agencies UI

`app/app/contracts/page.tsx` (new; model roles see Contracts; other roles keep `/app/relationships`):
- Server page lists entities from `myRelationships` filtered to agency targets (or all? list agency contracts); each row shows agency name, city/country, contract status/verified/reviewed; link to profile and review button when eligible; Add contract primary button (screenshot: bottom fixed/primary full-width on mobile).
- `app/app/contracts/new/page.tsx`: form fields:
  - Existing local agency select or “Add a new agency” fields: agency name, city, country.
  - startedOn, endedOn, contract upload files (purpose `relationship` label Contract), earningsAmount + currency, agencyPercent, modelPercent, expenseFairness (1-5 select/stars), websiteCharged (yes/no), truthful/declaration? maybe evidence attestation.
  - Submit to `POST /api/v1/contracts`, redirect `/app/contracts` (or review wizard if requested).
- Member nav: add/replace “Relationships” item for model roles with “Contracts” and briefcase-like icon on tab bar? Existing nav uses labels; add `contracts` label in app.nav/member; keep relationships for non-model roles; maybe show both? Screenshot bottom nav includes briefcase as Contracts. For all roles maybe relationships page can be “Contracts” if they have agency targets? Keep simple: model roles see Contracts item; others Relationships. Add route link from profiles/models/photographers/brands: Rate button -> `/app/contracts/new?agency=...` or `/app/relationships/new?...`.
- Agency local profile from contract: create/reuse local `agencyProfiles` row; show in directory Mother/Booking filter. If newly created local agency: name/city/country, kind `local`, listed true, claimable true? Set `listed=true`, `claimable=true`, `synthetic=false`; slug unique. Origin trace stored via relationship/contract; no account. Allow admin claim flow to later claim local agency (existing claimAgency requires role mother_agency? Check; profile-claims grant role? local agency should not grant local_agency role; claim local agency currently role_not_allowed? Need decision: if local agency is later claimed, what role does claimant get? Since local_agency removed, maybe local agency profiles stay unclaimed/model-added and not claimable; set claimable=false. Admin can still verify/manage. Choose claimable=false unless product wants local agency accounts later. Mention in plan.)
- `lib/domain/contracts.ts`: op `POST /contracts` auth user, input zod:
```ts
{
  agencyId?: uuid,
  agencyName?: text(120),
  agencyCountry?: country,
  agencyCity?: text(80),
  startedOn: pastDate,
  endedOn?: optionalDate,
  files: requiredFiles, // at least 1 contract upload
  earningsAmount?: integer >=0 (cents),
  earningsCurrency?: regex 3 letters default EUR,
  agencyPercent?: int 0..100,
  modelPercent?: int 0..100,
  expenseFairness?: int 1..5,
  websiteCharged?: boolean,
  kind?: "placement" | "booking", // default "booking"
}
```
  - `createLocalAgencyContract(db, actor, values)`:
    - Reject if target own org or actor not model role? Only model roles (`freelance_model`, `represented_model`) can add contracts? User says "something models add"; restrict to MODEL_ROLES; other roles document relationships instead.
    - Resolve target agency: if `agencyId`, verify agency kind `local`? or allow existing local; if no agencyId require name/country/city; find existing by lower(name)+city+country+kind local; if found reuse; else insert agencyProfiles local.
    - Resolve `ownFiles` purpose relationship; create `professionalRelationships` targetAgencyId, kind `booking`/`placement`, status pending, startedOn/endedOn, description defaults; insert relationshipContracts values; insert reviewEvidence files; audit; notify? existing relationship creation doesn't notify staff maybe admin queue; return `{ id, agencyId, agencySlug }`. Could reuse createRelationship logic by calling internal helper; plan suggest extracting `insertRelationship` or call ops with contract extension. Keep lock/duplicate checks: duplicate open relationship for same agency/model? If duplicate, return existing? Throw `already_exists`; one contract per agency maybe.
    - In review wizard, contract details loaded from relationshipContracts; modifying not required; if missing, agency review could still work? For mother agency relationship created by application has no contract details; review form for agency should ask contract section? User said model reviewing mother agency includes add contract questions; maybe wizard should collect contract details for any agency review if absent. Plan: `POST /reviews` agency input includes optional/required `contract` fields only if no relationshipContracts row? Simpler: `/app/reviews/new?relationship=` shows contract details form first if absent and calls `PUT /api/v1/relationships/:id/contract` (same fields minus agency identity) to upsert; then continues wizard. That covers mother and local agencies. Contract upload for mother agency relation may already have representation proof file; Add contract upload optional? User says "add contract upload"; require upload when creating new contract, but for existing mother relationship allow existing evidence. We'll state: contract details form asks the same financial fields for any agency review; file upload optional if relationship already has evidence, required in Add contract flow.
- `lib/domain/agency-invites.ts` etc unaffected.

### Pricing and membership UI

- `app/(public)/membership/page.tsx`: remove `unconfirmed` / `unconfirmedBody` branches; render `formatPrice(price)` when non-null. `livePrices` should return live Stripe amounts for all active products. If null due outage, log server warning and omit price row (do not say “to be confirmed”). Remove unused message keys `public.membership.unconfirmed*`, `membership.unconfirmed*`, `public.home.roles.unconfirmed` if no other usage.
- `lib/domain/settings.ts`: change `saleOf(settings, product)` to treat `null`/missing as `"stripe"`? Decision: keep explicit `"closed"` and `"free"` modes; `null` defaults to `"stripe"` (the storefront default) rather than closed. Update `SETTINGS` comment/pending flags? `pricing.*` fallback already `"stripe"`; align `saleOf` to `settings[...] ?? "stripe"` (explicit "closed" still disables checkout). Add migration 0012 to set stored JSON null to “stripe” for pricing keys.
- `lib/stripe.ts`: ensure `livePrice` reads Stripe independent of stale preview cache; keep cache 5 min; if missing prices documentation says run stripe-setup. Maybe update `OVERRIDES` env docs/`.env.example` to remove verified_agency and use lookup keys; `scripts/stripe-setup.ts` product descriptions update (local agency contracts, all-role reviews).
- `components/site/membership-card.tsx`: remove `price === null ? Notice t("unconfirmed")`; price line renders live amount; if null omit rather than unconfirmed.
- Admin settings UI (`app/admin/settings`, messages platform) remove unconfirmed wording for pricing? Ensure labels say Stripe live price.
- `.env.example`: remove `STRIPE_PRICE_VERIFIED_AGENCY` line if still present (Pass 1 may have missed) and align with active products.

### Compliance/admin/export

- `lib/domain/cases.ts`, `lib/domain/files.ts`, `lib/domain/erasure.ts`, `lib/domain/data-export.ts`, `lib/domain/profile-claims.ts`, `lib/domain/waiting.ts`, `lib/domain/guardians.ts`: extend review links and SQL unions to new tables/columns; contracts included in relationships export; erasure deletes/handles contract rows/evidence with relationship; GDPR export includes new review fields/answers/contract fields.
- `app/admin/reviews/page.tsx`: tabs agency/model/photographer/brand/replies; Queue passes new ReviewType; detail `/admin/reviews/[type]/[id]` handles four; admin moderation review view shows answers/contract questions; reports abuse subject type `photographer`/`brand` and `photographer_review`/`brand_review` if abuse reports refer to reviews; `ReportButton` union extended; `app/admin/abuse/page.tsx` labels; `approvalSubject` enum and guardians switch extended.
- `app/(public)/how-it-works/page.tsx`, `content/legal.ts`, `content/guides.ts`, `messages/en/public.ts`, `messages/en/reviews.ts`, `messages/en/admin.ts`, `messages/en/labels.ts`, `messages/en/member.ts`, `messages/en/directory.ts`, `messages/en/notifications.ts` update for all-role review matrix, new dimensions, contracts/local agencies, pricing no “to be confirmed”.

### Directory tasks from earlier input included in this plan

- Directory search/filter pass: search asks what the visitor is looking for, supports agencies/models/photographers/brands; after choosing agency/category fill city/country or agency name; list rows format `Name, City, Country`; city/country category browsing; alphabetical sorting in search. Add/keep `kind=mother|local` filter tabs on agency list; country pages/landing remain SEO-safe (no synthetic leakage). Implement as last phase after review/contracts; ensure public summary cards show stars and location text.
- Public city visibility: agency city is public in list rows (reference screenshots); model/photographer/brand city only where own `showCity`/public summary policy permits; include a decision check/test ensuring existing `showCity` behavior not broken. For public summary cards, add agency city? Current `PublicSummary` has country only; add `city: string | null` for agencies (`agencyProfiles.city`), and for models only if `showCity`; photographers? Existing public summary has country only; screenshot lists show city for agencies. Plan add agency city publicly and leave others optional (privacy compliance).

---

## Tasks

### Task 1: Land and adjust Pass 1 baseline

**Files:** existing uncommitted Pass 1 diff; `lib/domain/agencies.ts`, `lib/domain/public-directory.ts`, `app/admin/agencies/[id]/page.tsx`, `components/directory/agency-search.tsx`, `app/admin/agencies/page.tsx`, `tests/unit/facets.test.ts`, `tests/e2e/seo.spec.ts`, `tests/e2e/apply-flow.spec.ts`.

- [ ] **Step 1:** Commit/finish existing Pass 1 removal of local-agency role, `verified_agency` product, proof-of-identity fields, migration 0010, and adjusted tests (do not lose current worktree changes). Run `bun run typecheck && bun run lint && bun test tests/unit`.
- [ ] **Step 2:** Reverse Pass 1 public-directory restriction that excludes `kind="local"` from `searchAgencies`, `agencyBySlug`, `agenciesByIds`, `listedAgencyCount`, `public-directory.ts` (`agencyListed`, `publicSummary`). Keep `MEMBER_ROLES` without `local_agency`; local agency profiles are data only.
- [ ] **Step 3:** Restore optional `kind` filter in `agencyFilterSchema` and `staffAgencyFilterSchema` with values `["mother","local"]`; restore facet option `Mother agency`/`Booking agency` in `components/directory/agency-search.tsx`, admin agency filter select, admin agency edit kind select (`["mother","local"]`), and `labels.ts` display with “Booking agency” for local if chosen.
- [ ] **Step 4:** Add test: model-added local agency appears in public agency search when `listed=true` and is hidden when archived; verify `bun test tests/unit/facets.test.ts` passes after updating facet keys to include `kind`.
- [ ] **Step 5:** Commit `chore: adjust pass 1 for model-added local agencies`.

### Task 2: Question sets, dimensions, labels and reputation for four targets

**Files:** `lib/domain/constants.ts`, new `lib/domain/review-questions.ts`, `messages/en/labels.ts`, `messages/en/reviews.ts`, `messages/en/directory.ts`, `lib/domain/reputation.ts`, `tests/unit/reputation.test.ts` (new or existing), `tests/unit/facets.test.ts` if impacted.

**Interfaces:**
- Produces `ReviewTargetType`, `AGENCY_DIMENSIONS` (9), `AGENCY_YES_NO_QUESTIONS` (12), `MODEL_DIMENSIONS` (10), `PHOTOGRAPHER_DIMENSIONS` (10), `BRAND_DIMENSIONS` (10), `DIMENSIONS_BY_TARGET`, `ALL_DIMENSIONS`.
- Produces `REVIEW_QUESTIONS`, `reviewStepsFor(type)`.

- [ ] **Step 1:** Write failing unit test asserting exact array lengths/values and question order; assert `positiveAnswer` polarity for all 12 agency yes/no questions; assert `summarise("photographer", 3, rows, 3)` average equals mean of provided category averages and missing categories stay null.
- [ ] **Step 2:** Run `bun test tests/unit` → expected FAIL on missing exports.
- [ ] **Step 3:** Implement constants, question module, dimension translations (`labels.dimension.*` including new keys, `reviews.questions.*`, `reviews.yesNo.*`), and four-target reputation functions. Keep old `emptyReputation("agency"|"model")` test compatibility where needed via overload/type.
- [ ] **Step 4:** Run `bun test tests/unit` → PASS; run `bun run typecheck` → clean.
- [ ] **Step 5:** Commit `feat: add four review target question sets and dimensions`.

### Task 3: Schema and migrations for four review targets and contracts

**Files:** `lib/db/schema/reviews.ts`, `lib/db/schema/enums.ts`, `lib/db/schema/index.ts` (no change if export star), `drizzle/0011_reviews_all_roles_and_dimensions.sql`, `drizzle/meta/0011_snapshot.json`, `drizzle/0012_contracts_and_pricing.sql`, `drizzle/meta/0012_snapshot.json`, `drizzle/meta/_journal.json`.

**Interfaces:**
- Produces tables/types: `photographerReviews`, `brandReviews`, `agencyReviewAnswers`, `relationshipContracts`; new columns on relationships and review child tables; updated Drizzle inferred types.

- [ ] **Step 1:** Generate or hand-write schema changes and migration SQL as specified under Data Model; update enum `review_dimension` safely (rename/create/cast/drop) and any new enum values (`approval_subject` if used).
- [ ] **Step 2:** Add migration journal idx 11 and 12 with copied snapshots (`prevId` = previous snapshot id). Verify `drizzle/meta/0011_snapshot.json` prevId matches 0010 snapshot id and 0012 matches 0011.
- [ ] **Step 3:** On a private temporary Postgres DB run `bun run scripts/migrate.ts` twice; expect all migrations applied (count 12) and second run idempotent. Query `\d` for new tables/columns/checks.
- [ ] **Step 4:** Write integration/constraint smoke test inserting a photographer review and brand review with scores, agency answers, and contract row; verify invalid dimension/question/range rejects.
- [ ] **Step 5:** Run `bun run typecheck`; fix schema references. Commit `feat: add review targets, answers and contracts schema`.

### Task 4: Permissions and relationships for all roles and all targets

**Files:** `lib/permissions/matrix.ts`, `lib/permissions/check.ts`, `lib/domain/relationships.ts`, `lib/domain/admin-profiles.ts` (if relationship schemas there), `components/admin/relationship-form.tsx`, `components/admin/relationship-details.tsx`, `app/admin/relationships/*`, `app/app/relationships/new/page.tsx`, `app/app/relationships/page.tsx`, `tests/unit/permissions.test.ts`, `tests/integration/admin-relationships.test.ts`.

**Interfaces:**
- Produces capabilities `review_photographer`, `review_brand`; generalized `ReviewTarget`, `RelationshipFacts`, `reviewTarget(db, type, id)` for 4 types; relationship input fields `photographerId`, `brandId`.

- [ ] **Step 1:** Update failing unit permission test matrix: every active role allowed `review_agency`, `review_model`, `review_photographer`, `review_brand` with verified relationship; self/own-org tests for all target types.
- [ ] **Step 2:** Implement matrix/check changes and relationship generalization: target columns, self checks, target capability, `createRelationship`, `duplicateExists`, `myRelationships`, queue/search, involved checks, admin CRUD schema/forms.
- [ ] **Step 3:** Update `/app/relationships/new` to accept `agency|model|photographer|brand` query params; add links from photographer/brand/model/agency profiles (label Review/Document relationship) and admin forms selects.
- [ ] **Step 4:** Run unit permissions and focused integration relationships tests; update existing tests that encode old matrix expectations.
- [ ] **Step 5:** Commit `feat: allow every role to review every profile type`.

### Task 5: Generalize review domain, moderation and child records

**Files:** `lib/domain/reviews.ts`, `lib/domain/published-reviews.ts`, `lib/domain/reputation.ts` (four target implementation already), `lib/domain/agencies.ts`, `lib/domain/models.ts`, `lib/domain/photographers.ts`, `lib/domain/brands.ts`, `lib/domain/waiting.ts`, `lib/domain/guardians.ts`, `lib/domain/cases.ts`, `lib/domain/files.ts`, `lib/domain/erasure.ts`, `lib/domain/data-export.ts`, `lib/domain/profile-claims.ts`, `app/admin/reviews/page.tsx`, `app/admin/reviews/[type]/[id]/page.tsx` (or equivalent detail), `components/admin/reply-decision.tsx`.

**Interfaces:**
- Produces `submitReview` supporting `body`, optional `title`, `scores`, optional `answers`; `publishedReviews` four types returning `answers`; `reputationOf` four types; updates `reviewLink`, `reviewExtras`, queues.

- [ ] **Step 1:** Add failing integration test submitting agency review with all star categories + yes/no answers; photographer and brand reviews from representative roles (e.g., represented_model→photographer, photographer→brand, mother_agency→agency? self check); verify one review per relationship and self-review rejection.
- [ ] **Step 2:** Implement `reviews.ts` table map/helpers across all functions; enforce exact score dimensions; require all agency answers; store `agencyReviewAnswers`; update moderation/reply/dispute paths to find review type from child row columns.
- [ ] **Step 3:** Extend `publishedReviews`, `reputationOf` usage in `agencies/models/photographers/brands`, profile pages; update `files.ts`, `cases.ts`, `erasure.ts`, `data-export.ts`, `waiting.ts`, `profile-claims.ts`, `guardians.ts` SQL/joins. Ensure reviewer replies for photographer/brand owner work and guardian flow compiles.
- [ ] **Step 4:** Extend admin review tabs/detail and abuse/report subject types; verify `app/admin/abuse/page.tsx` handles new subject types.
- [ ] **Step 5:** Run focused integration tests for reviews, cases, moderation, profile lifecycle, data export; run typecheck. Commit `feat: support reviews for agencies, models, photographers and brands`.

### Task 6: Review wizard UI

**Files:** new `components/reviews/review-wizard.tsx`, new `components/reviews/review-steps.tsx` (if split), `app/app/reviews/new/page.tsx`, `app/app/reviews/[type]/[id]/amend/page.tsx` (existing amend form), `lib/forms/review-fields.ts`, `messages/en/reviews.ts`, `app/app/agencies/[slug]/page.tsx`, `app/app/models/[slug]/page.tsx`, `app/app/photographers/[userId]/page.tsx`, `app/app/brands/[userId]/page.tsx`, `components/directory/agency-profile.tsx`.

- [ ] **Step 1:** Add unit/component-light test for `reviewStepsFor` generating one step per star question and per yes-no question + final comment; test state reducer/back navigation preserves selections and Publish disabled until valid.
- [ ] **Step 2:** Implement `ReviewWizard` client component: sequential one-question steps, star buttons with accessible labels, yes/no buttons, Back/Next, final comment + truthful checkbox + Publish; submits one POST `/api/v1/reviews` with `relationshipId`, scores/answers, body, truthful; error handling from API; double-submit guard; redirect to target profile or `/app/reviews`.
- [ ] **Step 3:** For agency reviews, add contract section pre-step when relationship has no `relationshipContracts` row; implement `PUT /api/v1/relationships/:id/contract` or reuse contract op; render existing contract values read-only/editable according to Task 8; wizard entry from profile Rate/Update rating button.
- [ ] **Step 4:** Retire `reviewFields` from new-review page; keep title optional/default; update amend screen to same star/yes-no/comment fields; update messages to exact question prompts.
- [ ] **Step 5:** Run typecheck + unit; manual/Playwright check mobile 390px wizard: one question per screen, no overflow, axe basics; commit `feat: add one-question review wizard`.

### Task 7: Public and member profile review displays + mobile stars

**Files:** new `components/ui/rating-summary.tsx`, `components/directory/reputation-panel.tsx`, `components/directory/review-card.tsx`, `components/directory/own-review.tsx`, `components/directory/public-member-summary.tsx`, `components/directory/public-directory-list.tsx`, `components/directory/agency-search.tsx`, `app/app/models/page.tsx`, `app/app/photographers/page.tsx`, `app/app/brands/page.tsx`, profile pages, `lib/domain/public-directory.ts`, `lib/domain/agencies.ts`, `lib/domain/models.ts`, `lib/domain/photographers.ts`, `lib/domain/brands.ts`, `messages/en/directory.ts`, `messages/en/profile.ts` (if exists).

**Interfaces:**
- Produces `RatingSummary` props; extends `PublicSummary` with `rating: { average: number | null; count: number }` and optional `city` (agency public city); extends list row types with `reputation: Reputation`.

- [ ] **Step 1:** Write/failing unit/integration test: public summary for agency/model/photographer/brand includes rating average/count; mobile card HTML contains `RatingScale`/average; agency list row renders stars; reputation panel shows 9/10 categories and only values when threshold met; yes/no answers do not affect average.
- [ ] **Step 2:** Implement rating data queries and `RatingSummary`; render on all four public/member lists, profile headers, public summary page; display stars on phone and desktop.
- [ ] **Step 3:** Update ReputationPanel/ReviewCard/ReviewBody for four dimension sets, yes/no summary for agency (labels/percentages maybe visible gated), comment-first review display; `own-review` handles new types.
- [ ] **Step 4:** Ensure `PublicSummary` privacy: only aggregate rating + permitted location; no category breakdown/yes-no/public gated detail leak; update public directory tests for rating shape.
- [ ] **Step 5:** Run unit/integration and build; commit `feat: show mobile rating stars for every profile type`.

### Task 8: Contracts and model-added local agencies

**Files:** new `lib/domain/contracts.ts`, `app/app/contracts/page.tsx`, `app/app/contracts/new/page.tsx`, `components/directory/contract-form.tsx` or reuse `OpForm` fields, `components/site/member-shell.tsx`, `messages/en/member.ts`, `messages/en/directory.ts`, `lib/domain/relationship` contract helpers, `app/app/relationships/new/page.tsx` maybe link, `app/admin/agencies/[id]/page.tsx`, `components/directory/agency-search.tsx`.

**Interfaces:**
- Produces `POST /api/v1/contracts` input as specified, `PUT /api/v1/relationships/:id/contract` input for existing agency relation, and `createLocalAgencyContract(db, actor, values) -> { relationshipId, agencyId, agencySlug }`.
- Produces contract list rows `{ relationship, agencyId, agencyName, city, country, status, hasReview, contract }`.

- [ ] **Step 1:** Add failing integration tests: model adds contract with new local agency creates `agency_profiles` kind `local`, listed true, `professional_relationships` targetAgencyId, `relationship_contracts` fields, contract evidence; duplicate add reuses existing agency or rejects duplicate; second model/agency role cannot create local contract; self-created agency not reviewable by creator; local agency appears in public search and Mother/Booking filter.
- [ ] **Step 2:** Implement domain op and relationship contract upsert, validation of percentages/expense fairness, currency/amount, file ownership, status pending verification, audit; update erasure/export for contracts.
- [ ] **Step 3:** Build Contracts list page (mobile-first rows like reference with name, city/country, status, chevron; Add contract primary button) and Add contract form/Wizard entry; add nav item/tab for model roles; link from local agency profiles/profile lists.
- [ ] **Step 4:** Admin: restore kind options/display for local profiles, verify local profiles can be moderated/edited/archived; local agency claim behavior decision: set `claimable=false` for model-added local profiles unless a later claim flow is specified.
- [ ] **Step 5:** Run tests/typecheck; commit `feat: add model-managed local agency contracts`.

### Task 9: Membership pricing from Stripe, no unconfirmed copy

**Files:** `app/(public)/membership/page.tsx`, `components/site/membership-card.tsx`, `messages/en/public.ts`, `messages/en/membership.ts`, `messages/en/platform.ts`, `lib/domain/settings.ts`, `lib/stripe.ts`, `scripts/stripe-setup.ts`, `.env.example`, `drizzle/0012_contracts_and_pricing.sql` already from Task 3, tests `tests/integration/billing.test.ts`, `tests/unit` settings tests.

- [ ] **Step 1:** Add failing unit/integration test: `saleOf` with null/unset pricing returns `"stripe"`; livePrices page renders Stripe fixture price; no HTML sentence “To be confirmed”/“price for this account type is not confirmed”; membership card renders live price.
- [ ] **Step 2:** Change `saleOf` default null to `"stripe"`, add migration update for stored pricing JSON null -> `"stripe"`, remove unconfirmed copy branches and unused keys; update Stripe setup descriptions/env docs.
- [ ] **Step 3:** Ensure `livePrice` uses Stripe price for each active product; if Stripe unavailable, page renders without unconfirmed wording and server logs the cause; checkout still uses `checkedPrice`.
- [ ] **Step 4:** Run unit/integration + typecheck + build. Operator note: run `bun run stripe:setup` (external Stripe account write) only after explicit user approval; the plan's code changes do not require product creation at runtime.
- [ ] **Step 5:** Commit `feat: show live Stripe membership prices without unconfirmed copy`.

### Task 10: Copy, policies, admin and compliance alignment

**Files:** `content/legal.ts`, `content/guides.ts`, `messages/en/public.ts`, `messages/en/reviews.ts`, `messages/en/labels.ts`, `messages/en/admin.ts`, `messages/en/member.ts`, `messages/en/notifications.ts`, `app/(public)/how-it-works/page.tsx`, `app/admin/settings/*`, `app/admin/abuse/page.tsx`, `lib/domain/settings.ts`/`setting-forms.ts` if new settings, `lib/domain/erasure.ts`, `data-export.ts`.

- [ ] **Step 1:** Update public/legal copy for all-role review matrix, local agencies added via contracts (not registered accounts), new category sets, no appearance/private life for model reviews, retained moderation/evidence/reply/dispute rights, pricing live from Stripe, non-refundable subscription already in place. Update guides mentioning local agency to explain model-added local/booking agency contracts.
- [ ] **Step 2:** Ensure privacy/data export/erasure cover `photographer_reviews`, `brand_reviews`, `agency_review_answers`, `relationship_contracts`, `review_evidence` contract files and new admin audit events.
- [ ] **Step 3:** Update notifications templates/links for review_about_you etc for photographer/brand owners; update admin navigation/labels (`Booking agency` if chosen) and settings copy; remove unused unconfirmed keys.
- [ ] **Step 4:** Run unit tests for translation key parity if present; `bun run lint`; typecheck. Commit `chore: align policies, copy and compliance for new review system`.

### Task 11: Directory search/filter and mobile list completion

**Files:** `components/directory/public-directory-list.tsx`, `components/directory/public-directory-tabs.tsx`, `app/(public)/agencies/page.tsx`, `app/(public)/models/page.tsx`, `app/(public)/photographers/page.tsx`, `app/(public)/brands/page.tsx`, `components/directory/agency-search.tsx`, `app/app/models/page.tsx`, `app/app/photographers/page.tsx`, `app/app/brands/page.tsx`, `lib/domain/public-directory.ts`, `lib/domain/agencies.ts`, `lib/domain/models.ts`, `lib/domain/photographers.ts`, `lib/domain/brands.ts`, `messages/en/directory.ts`, `messages/en/public.ts`, `tests/unit/facets.test.ts`, e2e filters later.

- [ ] **Step 1:** Write failing unit/integration tests for unified search: query by name/city/country sorts alphabetically by name; selecting agency group exposes Mother/Booking tabs (kind filter); row summary includes `Name, City, Country` and rating fields; existing public gating tests still pass.
- [ ] **Step 2:** Implement search/filter controls per earlier Bulgarian chat input: first-choice “What are you looking for?” for agencies/models/photographers/brands; agency name/city/country input; country/city category browsing links; alphabetical ordering for name search; public summary cards/rows format with location and stars.
- [ ] **Step 3:** Update public/member country pages and place links if needed; ensure SEO metadata/sitemap remain valid; include agency search placeholder “Agency name, city or country” as in reference screenshot.
- [ ] **Step 4:** Run unit/integration/typecheck; commit `feat: unify directory search and mobile listings with ratings`.

### Task 12: Verification, regression suite and rollout

**Files:** tests under `tests/unit`, `tests/integration`, `tests/e2e`; `docs/DEPLOY.md` if Stripe setup changes.

- [ ] **Step 1:** Run `bun run typecheck`, `bun run lint`, `bun test tests/unit`.
- [ ] **Step 2:** Create private temporary Postgres cluster (do not touch `mad_test`), migrate to latest (12 migrations), run full `TEST_DATABASE_URL=... bun run test:integration --timeout 30000`; fix all failures (including old tests encoding removed local/proof restrictions).
- [ ] **Step 3:** Build `bun run build`; run focused Playwright suites first (`apply-flow`, `applications`, `represented-model`, `public-directory`, `member-directory`, `profile-claims`, `admin-profiles`, `admin-relationships`, `moderation`, `seo`, `exposure`, `filters`, `public`), then full e2e on the private database with storage env sanitised. Add new tests: review wizard step flow, contract add/local profile, mobile stars on all four types, membership price no unconfirmed text, all-role review permission/self-block.
- [ ] **Step 4:** Verify `/membership` in local build with Stripe test keys displays live Stripe amounts and no “To be confirmed”; verify `/app/contracts` on mobile viewport; verify public directory cards show stars for agencies, models, photographers, brands; verify a model-added local agency appears under Booking tab; check axe accessibility and no horizontal overflow.
- [ ] **Step 5:** Stop and remove temporary DB cluster; summarise changes and any operator steps (Stripe setup, staging data migration, running migration 0011/0012 on staging). Commit final task(s) and only push/merge to staging after user approval.
