# Profile Lifecycle, Admin CRUD and Relationships Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make approved adult model profiles public by default, add archiving/visibility/claimable/verified controls and full admin CRUD for agencies/models/photographers/brands, and give admins full create/edit/archive/unarchive control over relationships while preserving review history.

**Architecture:** Add `archived_at` + `claimable` columns to all profile tables and relationships, brand visibility, and change model visibility default. Shared listing predicates exclude archived from search/lists/counts/sitemap/new-target selection, while direct profile lookups still resolve archived records with an Archived state (reviews/reputation stay intact). New admin domain operations/pages handle profile CRUD, placeholder owner accounts for unowned claimable profiles, direct agency claimed/verified controls, and relationship CRUD/archiving with validation, conflict guards and audit logging.

**Tech Stack:** Next.js 16 App Router, Drizzle/Postgres migration 0006, next-intl, existing admin `OpForm`/`OpButton`/`DataTable` patterns, Playwright e2e, Bun unit/integration tests.

**Spec:** `docs/superpowers/specs/2026-12-17-profile-lifecycle-admin-design.md`

## Global Constraints

- Migration 0006 via `bun run db:generate` adds: `archived_at` timestamptz nullable + `claimable` boolean not null default false to `agency_profiles`, `model_profiles`, `photographer_profiles`, `brand_client_profiles`; `visibility` profile_visibility not null default `members` to `brand_client_profiles`; `archived_at` to `professional_relationships`; alter `model_profiles.visibility` default to `members`. Existing rows: archived null, claimable false, brand visibility members, existing model visibility untouched.
- Approval (`lib/domain/applications.ts createProfile`): adult model profiles insert with `visibility = "members"`; minors insert `"private"` (guardian consent remains authoritative). Do not overwrite an existing profile's chosen visibility on re-approval beyond current upsert behavior.
- Archive semantics: admin-only, reversible, reason required, audit entry. Archived profiles are excluded from public/member search, listings, counts, country/type lists, sitemap/llms, and relationship/review target selectors; **direct profile pages remain reachable by link**, render a prominent Archived notice, retain reviews/reputation, and media stays served. Archived relationships are excluded from `myRelationships`, admin active queues (`relationshipQueue`) and new-review/relationship target selection; existing reviews through them stay visible and counted; admin can view archived via filter/direct page with Archived notice and restore. Do not filter reviews/reputation by `professional_relationships.archived_at` or archived target.
- Admin cannot set a minor model's visibility to `members` (admin visibility read-only for minors with note; archive/restore allowed). Archive still allowed for minors.
- Admin profile creation: existing real account by confirmed email must already hold the matching role; admin does not grant member roles to real accounts. Unowned claimable profiles create a non-login placeholder user (`unclaimed-<uuid>@unclaimed.invalid`, email unverified, no credential/social accounts) with the needed role row (`represented_model` for model, `photographer`, `brand_client`) solely for visibility; profile owned by placeholder; `claimable = true`. Reject reserved/duplicate emails. Admin-created model profiles require a private `dateOfBirth` in `model_private`; admin can edit it with reason/audit. Agency creation may remain without a representative.
- Brand visibility is admin-only in this project (brand owner self-edit deferred). Admin controls: agency `listed` visibility, model/photographer/brand `visibility`; agency `claimed` + `verifiedBusiness` (verified true sets `businessVerifiedAt` and ensures `claimedAt`; claimed false clears both; unverified clears `businessVerifiedAt` only); `claimable` on all four.
- Relationship admin CRUD: admin can create/edit/archive/unarchive all statuses `pending`/`info_requested`/`verified`/`rejected` (preserve `awaiting_guardian` hidden from staff); validate one target and role/target direction matching DB checks (`targetAgencyId` => role in `represented_model`,`mother_agency`; `targetModelId` => role in `mother_agency`,`local_agency`,`photographer`,`brand_client`), dates (`endedOn >= startedOn`, not future), subject account exists and holds the role, target exists (non-archived for new), optional representing `agencyId` not equal target agency, duplicate active relationship check ignores archived; conflict-of-interest guard (`isInvolvedInRelationship`) rejects staff involved in the relationship; reason required for non-verified/rejected/info_requested and all edit/archive actions; audit entries; notify subject on status changes (verified/rejected/info_requested). Evidence optional via uploaded files (append on edit; never required for admin actions).
- Admin staff areas: agencies (`claims`), models/photographers/brands (`users`), relationships (`relationships`); reuse existing admin shell/nav/table/form/confirm patterns; add `brands` to Records/nav/translations. All admin profile mutations require reason and audit (`asStaff: true`).
- Keep comments only for genuinely non-obvious logic; English messages in `messages/en`; no changes to auth/passkeys, review rules, application forms, permissions matrix, or public summary field set (only add an `archived` state for notice on direct summary pages).
- Tests: temporary migrated Postgres (0006) for integration/e2e; never modify shared `mad_test`; run unit, integration, typecheck, build and affected Playwright suites.

## Review Focus

- Archived profiles must vanish from search/listings/counts/sitemap/selectors but remain reachable by direct link with Archived notice, reviews and reputation intact, and media still served. Pinned by Task 2/3/4/5 tests.
- Archived relationships vanish from member lists/queues/new targets but reviews stay visible/counted and admin direct/filter view shows Archived + restore. Pinned in Task 5/6 tests.
- Admin cannot override minor visibility; admin-created models require DOB; profile creation for existing accounts requires matching role and never grants member roles; placeholders have no login credentials. Pinned in Task 3 unit/integration tests.
- Agency claimed/verifiedBusiness invariants (verified implies claimed; unclaim clears verified; admin reason/audit) and direct verified badge effect. Pinned in Task 3/4 tests.
- Relationship admin CRUD must enforce direction/one-target/date/duplicate/conflict guards and audit/notify without breaking existing decide queue. Pinned in Task 5/6 tests.

---

### Task 1: Schema, migration and default model visibility

**Files:**
- Modify: `lib/db/schema/profiles.ts`, `lib/db/schema/reviews.ts`
- Create: `drizzle/0006_*.sql` + `drizzle/meta/0006_snapshot.json` + journal update
- Modify: `lib/domain/applications.ts` (approval visibility)
- Test: `tests/integration/profile-lifecycle.test.ts` (new; migration/default/approval)

**Interfaces:**
- Consumes: existing schema helpers `at`, `boolean`, `createdAt`, profileVisibility enum.
- Produces: `archivedAt`, `claimable` on four profile tables; `brandClientProfiles.visibility`; `modelProfiles.visibility` default `"members"`; `professionalRelationships.archivedAt`; approval sets model visibility per age.

- [ ] **Step 1: Write failing tests**

Integration test on temporary migrated DB:
- insert a model profile without explicit visibility → reads `"members"`; insert brand profile → visibility `"members"`, archivedAt null, claimable false; old tables accept archivedAt/claimable/relationships archivedAt.
- run approval helper / API flow for adult model application and minor application (with guardian verified as needed) → adult profile visibility members, minor private. Use existing integration `setup.ts` helpers/API fixtures; cover via direct `createProfile`/approval tests if simpler (approval function is internal; test through `/applications` + review/approve operations like existing application tests).
- verify migration snapshot only adds/alters intended columns/defaults.

- [ ] **Step 2: Implement schema + migration + approval**

Add columns/defaults in `profiles.ts`/`reviews.ts`; run `bun run db:generate`, inspect 0006 SQL/snapshot/journal. In `createProfile` model branch set `visibility: application.dateOfBirth && ageOn(application.dateOfBirth, today()) < ADULT_AGE ? "private" : "members"` on insert; keep upsert update behavior (do not overwrite existing visibility).

- [ ] **Step 3: Run focused test/typecheck**

Run integration test on temp migrated DB and `bun run typecheck`; expected PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/db/schema/profiles.ts lib/db/schema/reviews.ts drizzle/0006_*.sql drizzle/meta/0006_snapshot.json drizzle/meta/_journal.json lib/domain/applications.ts tests/integration/profile-lifecycle.test.ts
git commit -m "feat: add profile lifecycle columns and default model visibility"
```

---

### Task 2: Archive/visibility semantics across public, member and media queries

**Files:**
- Modify: `lib/domain/public-directory.ts`
- Modify: `lib/domain/models.ts`, `lib/domain/photographers.ts`, `lib/domain/brands.ts`, `lib/domain/agencies.ts`
- Modify: `lib/domain/relationships.ts` (target/archive predicates only; CRUD in Task 5)
- Modify: `lib/domain/files.ts` (brand visibility; archived image remains served)
- Modify: `components/directory/public-member-summary.tsx`, `app/(public)/agencies/[slug]/page.tsx`, `app/(public)/models/[slug]/page.tsx`, `app/(public)/photographers/[userId]/page.tsx`, `app/(public)/brands/[userId]/page.tsx`
- Modify: member detail/list components: `app/app/models/[slug]/page.tsx`, `app/app/agencies/[slug]/page.tsx`, `app/app/photographers/[userId]/page.tsx`, `app/app/brands/[userId]/page.tsx`, list pages/components as needed; member self pages `app/app/profile/page.tsx`, `app/app/organisation/page.tsx`
- Test: `tests/integration/profile-lifecycle.test.ts`, `tests/e2e/public-directory.spec.ts`, `tests/e2e/member-directory.spec.ts`

**Interfaces:**
- Consumes: archivedAt/claimable/brand visibility columns.
- Produces: `PublicSummary.archived: boolean`; `PublicAgency.archived: boolean`; `VisibleModel.archived: boolean`; `PublicPhotographer.archived`; `PublicBrand.archived`; list/search functions exclude archived by default; direct lookups return archived records with state; staff search filters support archived (`all` default for admin lists or explicit filter) as needed for Task 4; brand visibility honored in public/member/media; relationship selectors exclude archived.

- [ ] **Step 1: Write failing tests**

Integration/e2e:
- archive each profile type: excluded from `searchPublicDirectory`, public list e2e, countries, member list/search functions/counts, relationship `reviewTarget`, duplicate relationship checks; direct `publicSummary`, `modelBySlug`/`agencyBySlug`/`photographerByUserId`/`brandByUserId` still return row with archived true; public summary/detail page e2e shows "Archived" notice, still displays reviews/reputation (where existing), no directory listing; `openImage` still serves archived visible profile image.
- brand `visibility = private` excludes from public summary list/direct and member brand lists, included in staff/admin; models/photographers private behavior unchanged; archived relationship excluded from `myRelationships`/`relationshipQueue` while existing review remains visible/counted on target (assert via `publishedReviews`/reputation tests).
- archived profile owner page shows archived notice and API update/visibility mutations reject archived (`wrong_state`); unarchive restores listing.
- Direct check that `publishedReviews`/reputation are not filtered by relationship archive.

- [ ] **Step 2: Implement query semantics and notices**

Add `isNull(archivedAt)` to listing/search/count/places/directory predicates; keep direct lookups returning archived rows and expose `archived` boolean; add brand visibility predicate in public/member/openImage; add Spanish? no English notice copy in messages; render `Notice` "Archived profile" on summary/member detail and owner pages; disable owner edits/visibility APIs when archived (`wrong_state`). Keep review/reputation queries untouched by archive. Staff list queries support archived filter/status for Task 4 (default all visible to admins with badge/filter).

- [ ] **Step 3: Run focused tests**

Run new integration tests and affected e2e (`public-directory`, `member-directory`, public/seo) on temp migrated DB; typecheck; expected PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/domain/public-directory.ts lib/domain/models.ts lib/domain/photographers.ts lib/domain/brands.ts lib/domain/agencies.ts lib/domain/relationships.ts lib/domain/files.ts components/directory/public-member-summary.tsx "app/(public)/agencies/[slug]/page.tsx" "app/(public)/models/[slug]/page.tsx" "app/(public)/photographers/[userId]/page.tsx" "app/(public)/brands/[userId]/page.tsx" app/app/models app/app/agencies app/app/photographers app/app/brands app/app/profile/page.tsx app/app/organisation/page.tsx app/app/apply components/site/member-shell.tsx messages/en
git commit -m "feat: honor archive and brand visibility across directory queries"
```

---

### Task 3: Admin profile domain operations (CRUD, archive, visibility, placeholder owners, verified business)

**Files:**
- Create: `lib/domain/admin-profiles.ts`
- Modify: `lib/domain/models.ts`, `lib/domain/photographers.ts`, `lib/domain/brands.ts`, `lib/domain/agencies.ts` (staff queries/archived filters and admin ops wiring), `lib/api/dto.ts` if needed
- Modify: `lib/domain/people.ts` if placeholder marker helper needed
- Test: `tests/integration/admin-profiles.test.ts` (new), extend `tests/unit/openapi.test.ts` if operations list changes (public op list unchanged)

**Interfaces:**
- Consumes: schema tables, audit, `uniqueSlug`, `authorizeStaff` via op auth, `ownFiles`/file validation, `ADULT_AGE`/`ageOn`/`today`, `ROLE_PRODUCT`/roles.
- Produces operations (all staff-authorized, reason required, audit `asStaff`):
  - `POST /admin/models`, `PATCH /admin/models/:id`, `POST /admin/models/:id/archive`, `POST /admin/models/:id/unarchive`
  - `POST /admin/photographers`, `PATCH /admin/photographers/:userId`, `/archive`, `/unarchive`
  - `POST /admin/brands`, `PATCH /admin/brands/:userId`, `/archive`, `/unarchive`
  - Extend `POST /admin/agencies` / `PATCH /admin/agencies/:id` input with `claimed`, `verifiedBusiness`, `claimable`, private fields (legalName/registrationNumber/contactEmail/contactPhone), archived controls; add `/admin/agencies/:id/archive`/`/unarchive`.
  - Domain helpers exported for tests: create/edit/archive/unarchive/verified rules/placeholder creation/profile DTO builders.

- [ ] **Step 1: Write failing integration tests**

Test on temp migrated DB:
- create model as admin with existing account holding matching role succeeds; account missing matching role fails; unowned claimable model requires dateOfBirth and creates placeholder user with `@unclaimed.invalid`, no accounts rows, role row, profile claimable/archived false; model appears publicly only if adult/visible. Create photographer/brand with existing role and placeholder variants; placeholder has needed role row.
- admin edit changes name/bio/country/city/portfolio/instagram/visibility/claimable/DOB (model) with audit + reason; archived profile edit/archive rules; archive/unarchive hides/shows listings while direct remains; invalid/missing reason rejected; unauthorized staff area rejected.
- minor model visibility set to members by admin rejected (`guardian_only`/invalid), archive allowed; DOB editable with reason.
- agency edit claimed/verifiedBusiness combinations: verified true sets both timestamps; unverified clears verified only; claimed false clears both; admin can grant/revoke verified with reason/audit; claimable toggle; legal/private fields update; archive/unarchive.
- admin cannot grant real account roles (creation requires existing role row; no user_roles insert except placeholder).

- [ ] **Step 2: Implement domain operations**

Create `lib/domain/admin-profiles.ts` with validation schemas, placeholder creation, file validation for images, archive/visibility/minor/verified rules, audit entries; extend staff list/search filters to include archived+claimable status and brand staff list; wire operations into registry via existing domain operation arrays (`models`, `photographers`, `brands`, `agencies`). Keep public API operation surface unchanged.

- [ ] **Step 3: Run tests/typecheck**

Run focused integration tests + `bun test tests/unit` + `bun run typecheck`; expected PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/domain/admin-profiles.ts lib/domain/models.ts lib/domain/photographers.ts lib/domain/brands.ts lib/domain/agencies.ts lib/domain/people.ts lib/api/dto.ts tests/integration/admin-profiles.test.ts tests/unit/openapi.test.ts
git commit -m "feat: add admin profile CRUD, archive and verified-business operations"
```

---

### Task 4: Admin profile UI (Records nav, brands/models/photographers/agencies pages)

**Files:**
- Modify: `components/site/admin-shell.tsx`, `messages/en/admin.ts`
- Create: `app/admin/brands/page.tsx`, `app/admin/brands/[userId]/page.tsx`, `app/admin/models/new/page.tsx`, `app/admin/models/[id]/page.tsx`, `app/admin/photographers/new/page.tsx`, `app/admin/photographers/[userId]/page.tsx`
- Modify: `app/admin/models/page.tsx`, `app/admin/photographers/page.tsx`, `app/admin/agencies/page.tsx`, `app/admin/agencies/[id]/page.tsx`
- Test: `tests/e2e/admin-profiles.spec.ts` (new)

**Interfaces:**
- Consumes: Task 3 admin operations/DTOs and staff filters; existing `OpForm`, `OpButton`, `DataTable`, `QueueFilters`, `Badge`, `Panel`, `PageHeader`, `requireStaff`.
- Produces: Brands nav item + list/detail; Models/Photographers list with archived/visibility create/edit links and detail pages; Agencies extended form with claimed/verifiedBusiness/claimable/legal/archive controls and create/edit pages; archive/restore actions with reason confirm.

- [ ] **Step 1: Write failing e2e tests**

`tests/e2e/admin-profiles.spec.ts`:
- admin (staff setup using existing e2e staff helper) opens `/admin/brands`, sees list, creates a brand with existing account / claimable placeholder path; edits name/visibility/claimable; archives and restores; verifies public/member visibility behavior (archived omitted from directory but direct profile page shows Archived notice/reviews remain).
- models: create with private DOB, edit, change visibility, archive/restore; minor profile visibility control read-only; photographer create/edit/archive; agencies extend edit verified/claimed toggle updates public verified badge and audit, archive/restore.
- verify admin nav includes Brands, pages accessible/phone fit (include in public accessibility style where appropriate), forms require reason and show validation errors.

- [ ] **Step 2: Implement UI pages**

Add shared admin profile form/table helpers if helpful; implement pages using Task 3 operations; add reason fields/archive confirmations; link owner user/profile; show placeholder label; add `brands` to admin shell AREAS/RECORDS/messages. Show archived badges/filters and disable edit/self controls appropriately for archived/minor. Update existing admin models/photographers lists to link to detail pages and include archived filter/status/actions.

- [ ] **Step 3: Run focused e2e/typecheck/unit**

Run new admin e2e + existing admin/member/public-directory/auth tests on temp migrated DB; typecheck; expected PASS.

- [ ] **Step 4: Commit**

```bash
git add components/site/admin-shell.tsx messages/en/admin.ts app/admin/brands app/admin/models app/admin/photographers app/admin/agencies tests/e2e/admin-profiles.spec.ts
git commit -m "feat: add admin profile record pages for brands, models, photographers and agencies"
```

---

### Task 5: Admin relationships CRUD and archive domain operations

**Files:**
- Modify: `lib/domain/relationships.ts`, `lib/api/dto.ts` if needed
- Test: `tests/integration/admin-relationships.test.ts` (new), extend existing relationship integration tests

**Interfaces:**
- Consumes: `professionalRelationships`, `users`, `agencyProfiles`, `modelProfiles`, `reviewEvidence`, files validation, `isInvolvedInRelationship`, `notify`, `audit`, `relationshipQueue`/`relationshipForStaff`.
- Produces: `myRelationships`/`relationshipQueue` exclude archived default; `relationshipForStaff` resolves archived; `reviewTarget` excludes archived; duplicate check ignores archived; operations:
  - `POST /admin/relationships` create
  - `PATCH /admin/relationships/:id` edit
  - `POST /admin/relationships/:id/archive`, `POST /admin/relationships/:id/unarchive`
  - optional evidence files appended on create/edit; input validation (subject email/user, role, agencyId?, target), status/reason rules, conflict guard, audit/notifications; existing `/admin/relationships/:id/decide` preserved.

- [ ] **Step 1: Write failing integration tests**

Test:
- create relationship as admin for existing member with matching role/target agency/model; invalid role/target direction rejected matching DB checks; both targets/none rejected; endedOn<startedOn or future rejected; duplicate active Agent rejected but archived duplicate allowed; subject lacking role/email unverified/not found rejected; conflict-of-interest staff (subject/own agency/model/guardian) rejected; status verified/pending/rejected/info_requested with reason required rules; audit entries and subject notifications for status changes; optional evidence files stored/linked.
- edit relationship fields/status/targets with validation/audit; archive/unarchive with reason/audit; archived relationship excluded from `myRelationships`, `relationshipQueue`, new relationship duplicate/target selectors, but `relationshipForStaff`/admin direct view returns it; existing published reviews through archived relationship remain visible and reputation counts unchanged; restore excludes from archived filtering.
- existing decide flow tests still pass; awaiting_guardian remains hidden from staff queues.

- [ ] **Step 2: Implement domain CRUD/archive**

Add validation schemas + functions in `lib/domain/relationships.ts` (or `lib/domain/admin-relationships.ts` re-exported into operations registry); use transaction/locks where needed for duplicate/decision; preserve DB constraints; audit actions names; notifications; archive fields; optional files via existing upload/ownFiles-ish admin validation (admin-uploaded files purpose `relationship` or existing allowed). Update queries for archive/target exclusions.

- [ ] **Step 3: Run focused tests/typecheck**

Run new integration tests + existing relationship/review tests + unit + typecheck; expected PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/domain/relationships.ts lib/api/dto.ts tests/integration/admin-relationships.test.ts
git commit -m "feat: add admin relationship CRUD and archival operations"
```

---

### Task 6: Admin relationships UI and final verification

**Files:**
- Modify: `app/admin/relationships/page.tsx`
- Create: `app/admin/relationships/new/page.tsx`, `app/admin/relationships/[id]/page.tsx`
- Modify: `messages/en/admin.ts`
- Test: `tests/e2e/admin-relationships.spec.ts` (new), update affected e2e specs

**Interfaces:**
- Consumes: Task 5 operations/domain helpers; existing admin relationship queue/detail components, `OpForm`, `OpButton`, `DataTable`, `QueueFilters`, `requireStaff("relationships")`.
- Produces: admin relationship list with status/kind/search/archived filters, create/edit links, archived badge/restore; new/edit relationship pages with fields/validation/evidence optional; preserve verify/ask/reject and campaign tab behavior; archived direct page shows Archived notice and restore.

- [ ] **Step 1: Write failing e2e tests**

`tests/e2e/admin-relationships.spec.ts`: admin creates relationship (subject/target), sees in list; edits status/description with reason; verifies/asks/rejects existing submitted flow still works; archives relationship (with confirm/reason) → disappears from active/member/queue views but admin archived filter/direct page shows Archived + request badge; existing review remains visible on target profile; restore returns it; conflict-of-interest guard message; optional evidence upload works; phone accessibility for new pages.

- [ ] **Step 2: Implement UI**

Extend admin relationships page: status filter including archived, search/filter, create/edit buttons, archived badge/restore actions; create `/admin/relationships/new` and `/admin/relationships/[id]` forms with fields/validation, subject email/target selection (non-archived targets), role/agency/target/kind/dates/description/status/reason/optional evidence; show conflict notice/guard; preserve existing queue cards/campaigns. Add translation keys under `admin.relationships`.

- [ ] **Step 3: Run focused + full verification**

Run unit, integration, typecheck, build, and affected Playwright (`admin-profiles`, `admin-relationships`, `member-directory`, `public-directory`, `seo`, `public`, `auth`, `passkeys`, `member`, `applications`) on a temporary migrated Postgres; verify all pass and shared `mad_test` untouched.

- [ ] **Step 4: Commit**

```bash
git add app/admin/relationships messages/en/admin.ts tests/e2e/admin-relationships.spec.ts
git commit -m "feat: add admin relationship create, edit and archive UI"
```
