# Profile Claims, Merge and Self-Edit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people claim a claimable public profile with proof, review and approve it in admin, grant the matching role, transfer/merge ownership and history safely, and complete remaining details through self-edit pages for models, photographers and brands.

**Architecture:** Add generic `profile_claims` + `profile_claim_documents` tables (migration 0007), claim submission/validation/admin decision logic in `lib/domain/profile-claims.ts`, and merge/transfer helpers that preserve public model slug/reviews/relationships/campaigns and move placeholder-owned history to the claimant. Claimable public/member profiles show a Claim CTA leading through auth into `/app/claims/new`; `/admin/claims` reviews profile claims; `/app/claims` shows claimant status. Extend `/app/profile` with photographer and brand panels and add own-profile edit/visibility operations. Seed Velishe roster models claimable so Radi can be merged through the real flow.

**Tech Stack:** Next.js 16 App Router, Drizzle/Postgres migration 0007, next-intl, existing admin/member `OpForm`/`OpButton`/`FileLink` patterns, Playwright e2e, Bun unit/integration tests.

**Spec:** `docs/superpowers/specs/2026-12-17-profile-claims-and-self-edit-design.md`

## Global Constraints

- Migration 0007 only adds `profile_claims` and `profile_claim_documents` (+ indexes incl. unique partial indexes on pending `(claimant_id,target_type,target_id)` and pending `(target_type,target_id)`); no changes to `agency_claims`/`verification_documents`.
- Claimable targets: non-archived, `claimable = true`, owner account is a non-login placeholder/seeded account (no credential/OAuth `accounts` row or reserved example/invalid email domain) — active real login-owned accounts cannot be claimed; claimant signed in, email verified, not suspended; not claiming own profile; no pending claim already for claimant/target and one pending claim per target overall.
- Claim fields: target type `model|photographer|brand|agency` + target id/key; statement 20–1500; ≥1 evidence file purpose `claim` (via existing file upload/ownFiles; join table); statuses pending/verified/rejected; admin reject requires reason; approval/rejection audit asStaff + notify claimant; staff cannot decide own claim; decisions transactional with locks and idempotent; approved target claimable=false.
- Approval role grant: model → `represented_model` if target motherAgencyId set else `freelance_model`; photographer → `photographer`; brand → `brand_client`; agency → `mother_agency`/`local_agency` by kind; insert/unrevoke `user_roles` only, no membership activation.
- Merge precedence: claimant existing non-empty values win for identity/details (name, bio/experience, portfolio/links, country/city, private DOB); target fills null/empty survivor fields; model target slug/URL and motherAgencyId always carry; visibility becomes `members` for adult claimed profiles (minor models stay private; owner can hide later). Reject claim with `wrong_state` if claimant has archived same-type profile.
- Model merge: existing non-archived profile survivor → retire target slug, assign target slug to survivor, move profile-keyed references (`modelReviews.modelId`, `professionalRelationships.targetModelId`, `campaignRecords.modelId`, any others found), copy missing `model_private` preferring claimant DOB, delete target profile/private. No existing profile → transfer target `userId = claimant`, keep slug/history. Photographer/brand: survivor existing or target PK transfer (`userId=claimant`), merge fields, delete target. Agency: keep target, ensure `agencyRepresentatives` row, set claimedAt/businessVerifiedAt, claimable false.
- Placeholder history move: move placeholder-owned user-keyed rows to claimant (`professionalRelationships.userId`, `agencyReviews.reviewerId`, `modelReviews.reviewerId`, placeholder-owned `files.ownerId`, other discovered refs); if moved relationship duplicates claimant's active relationship for same target, archive moved duplicate and keep claimant's; clean up userRoles/sessions/placeholder account once no profiles/refs remain.
- Existing agency claim approval also clears `claimable` and handles any pending generic claim for that agency consistently.
- Self-edit: `/app/profile` renders model/photographer/brand panels for profiles owned by actor; own update ops `PATCH /photographers/me`, `PATCH /brands/me`, visibility ops `PATCH /photographers/me/visibility`, `PATCH /brands/me/visibility`; ownership/file validation/audit; archived rejects `wrong_state`; model behavior/guardian rules unchanged. Photographer fields professionalName/country/city/portfolioUrl/profileImageFileId/visibility; brand fields companyName/country/website/representativeName/position/profileImageFileId/visibility.
- Claim CTA: public summary profile pages + member detail pages when claimable && !archived; signed-out → `/auth?next=<encoded claim path>`; signed-in → `/app/claims/new?type=<type>&key=<key>`; hide on profiles viewer owns. Archived/private/non-claimable show nothing.
- English messages under `public`/`member`/`profile`/`admin`/`platform`/`notifications`; comments only non-obvious; temporary migrated Postgres (0001–0007) for integration/e2e; never touch shared `mad_test`.

## Review Focus

- Only claimable non-archived placeholder-owned profiles can be claimed; active real-owned profiles rejected even if flag toggled; one pending claim per target; duplicate claimant/target blocked; staff cannot decide own claim. Pinned by Task 2 integration tests.
- Radi-style merge preserves public profile slug/reviews/relationships/campaigns under claimant, moves user-keyed placeholder history, prefers claimant non-empty data/DOB, fills missing target fields/photo/mother agency, cleans placeholder without FK failures; photographer/brand merge/transfer and agency claim paths work. Pinned in Task 2/5 tests.
- Archived profiles/claimants/claims blocked; non-claimable/private profiles have no Claim UI; admin can approve/reject with notification/audit. Pinned in Task 2/3 tests.
- Self-edit pages/ops enforce ownership/archived guards/file validation and preserve model behavior; claimed photographer/brand can edit remaining details after approval. Pinned in Task 4 tests.
- Seeded Velishe roster mark claimable and staging Radi merge script uses the same merge helper safely. Pinned in Task 5 tests/verification.

---

### Task 1: Claim schema and migration 0007

**Files:**
- Create: `lib/db/schema/claims.ts` (or add to `accounts.ts`/`platform.ts` consistent with exports)
- Modify: `lib/db/schema/index.ts`
- Create: `drizzle/0007_*.sql` + `drizzle/meta/0007_snapshot.json` + journal
- Test: `tests/integration/profile-claims.test.ts` (new; schema/constraint tests)

**Interfaces:**
- Produces: `profileClaims` table (`id` uuid PK, claimantId text FK users, targetType enum/text `model|photographer|brand|agency`, targetId text, statement text, status decisionStatus default pending, reason text nullable, decidedBy text FK users, decidedAt timestamp, createdAt default now) + unique partial pending indexes `(claimant_id,target_type,target_id)` and `(target_type,target_id)`; `profileClaimDocuments` (`claimId` FK cascade, `fileId` FK files, PK pair).

- [ ] **Step 1: Write failing schema tests**

Integration test on temp migrated DB: insert pending claim + document, read back; assert second pending claim same claimant+target fails, second pending claim different claimant same target fails, second pending claim after first rejected succeeds; cascade deletes documents with claim. Run before migration to confirm failure.

- [ ] **Step 2: Implement schema + migration**

Add Drizzle tables/export; run `bun run db:generate`, inspect 0007 SQL/indexes; ensure no other schema drift.

- [ ] **Step 3: Run focused test/typecheck**

Run integration test on temp migrated DB + `bun run typecheck`; PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/db/schema drizzle/0007_*.sql drizzle/meta/0007_snapshot.json drizzle/meta/_journal.json tests/integration/profile-claims.test.ts
git commit -m "feat: add profile claims schema and migration"
```

---

### Task 2: Claim submission, review decisions, role grant and merge/transfer domain

**Files:**
- Create: `lib/domain/profile-claims.ts`
- Modify: `lib/domain/agencies.ts` (existing agency claim approval clears claimable/handles pending generic claim), `lib/api/registry.ts`, `lib/domain/people.ts`/other merge reference modules as discovered
- Modify: `lib/api/dto.ts` if DTOs needed
- Modify: `messages/en/platform.ts`/`notifications.ts` audit/notification labels
- Test: `tests/integration/profile-claims.test.ts` (expand)

**Interfaces:**
- Consumes: schema claims/documents, existing profile/domain tables, file validation, `audit`, `notify`, `authorize`/staff ops, actor roles/email, placeholder account detection.
- Produces: `ClaimTarget` resolution/`isClaimableOwner`/`resolveClaimTarget`; `createProfileClaim(db, actor, input)`; `myProfileClaims(db, userId)`; `adminProfileClaims(db, filters/status,page)` / `profileClaimForStaff(db,id)`; `decideProfileClaim(db, staff, id, { approve, reason })` with transaction/locks/role grant/merge helpers; ops `POST /claims` (or `/profile-claims`) member submit, `POST /admin/profile-claims/:id/decide` staff claims area. Approval returns summary for audit/notification.

- [ ] **Step 1: Write failing integration tests**

Cover:
- create claim validation: target claimable/not archived/placeholder-owner only (real login account target rejected even if claimable), statement length, evidence required/validated, no duplicate pending by claimant, no second pending by another claimant for same target, own profile rejection, unverified/suspended claimant rejection.
- reject decision: reason required, status rejected, audit/notify, claimable remains true and new claim allowed.
- approve with no existing profile: all four target types: role grant mapping, ownership transfer/profile fields/slug/history preserved, claimable false, audit/notify; model/slug unchanged, photographer/brand userId PK transfer, agency representative/claimed/verified/role.
- approve with existing profile: model merge (prefer claimant non-empty/DOB, fill missing from target including photo/mother agency, move target slug, move profile-keyed refs & placeholder user-keyed relations/reviews/files, duplicate relationship archive handling, delete duplicate/placeholder cleanup no FK errors), photographer/brand merge, archived claimant profile rejected, archived target rejected, staff own claim conflict, already-decided idempotent.
- existing agency claim approval clears claimable and handles pending generic claim.

- [ ] **Step 2: Implement domain**

Create `lib/domain/profile-claims.ts` with all helpers/ops, transactional merge/transfer and cleanup; modify existing agency claim approval; register ops. Keep public API surface curated; add audit/notification message keys as needed.

- [ ] **Step 3: Run focused tests/typecheck**

Run `tests/integration/profile-claims.test.ts` + affected domain integration tests on temp migrated DB; unit/typecheck; PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/domain/profile-claims.ts lib/domain/agencies.ts lib/api/registry.ts lib/api/dto.ts messages/en/platform.ts messages/en/notifications.ts tests/integration/profile-claims.test.ts
git commit -m "feat: add profile claim review, role grant and merge domain"
```

---

### Task 3: Claim UI (public/member CTA, claim page, admin review, claimant status)

**Files:**
- Modify: `components/directory/public-member-summary.tsx`, public summary profile pages, member detail profile pages (models/agencies/photographers/brands) to render Claim CTA
- Create: `app/app/claims/new/page.tsx`, `app/app/claims/page.tsx`
- Modify: `app/admin/claims/page.tsx`
- Modify: `messages/en/public.ts`, `messages/en/member.ts`, `messages/en/admin.ts`, `components/site/member-shell.tsx` if nav link needed
- Test: `tests/e2e/profile-claims.spec.ts` (new)

**Interfaces:**
- Consumes: Task 2 claim ops/helpers, current actor/profile ownership, `OpForm`/`OpButton`/`FileLink`/`QueueFilters`/`Notice`.
- Produces: claim CTA links with auth handoff; claim form page; `/app/claims` list; admin `/admin/claims` profile claims section/tabs with approve/reject/evidence/conflict; translations.

- [ ] **Step 1: Write failing e2e tests**

`tests/e2e/profile-claims.spec.ts`: claimable public/member profile shows Claim CTA; signed-out click goes through auth to `/app/claims/new?...`; signed-in sees claim form, submits statement+file, sees claim in `/app/claims`; non-claimable/archived/private profile shows no Claim CTA and direct claim URL rejected; admin sees pending claim in `/admin/claims`, opens evidence, approves/rejects with reason; approved claimant sees role/ownership and no claim CTA on now-owned profile; staff own-claim conflict message; phone/accessibility checks.

- [ ] **Step 2: Implement UI and translations**

Add conditional claim link in shared summary/member detail components; `/app/claims/new` validates target/ownership/claimability server-side and renders OpForm endpoint; `/app/claims`; extend admin claims page with Profile claims section/tabs preserving existing Agency claims. Add copy; ensure signed-out link uses `/auth?next=` encoded path.

- [ ] **Step 3: Run focused tests**

Run new e2e + existing admin/public/member directory/auth tests on temp migrated DB; typecheck/lint; PASS.

- [ ] **Step 4: Commit**

```bash
git add components/directory/public-member-summary.tsx app/\(public\)/agencies/\[slug\]/page.tsx app/\(public\)/models/\[slug\]/page.tsx app/\(public\)/photographers/\[userId\]/page.tsx app/\(public\)/brands/\[userId\]/page.tsx app/app/models/\[slug\]/page.tsx app/app/agencies/\[slug\]/page.tsx app/app/photographers/\[userId\]/page.tsx app/app/brands/\[userId\]/page.tsx app/app/claims app/admin/claims/page.tsx messages/en/public.ts messages/en/member.ts messages/en/admin.ts components/site/member-shell.tsx tests/e2e/profile-claims.spec.ts
git commit -m "feat: add profile claim pages and admin review UI"
```

---

### Task 4: Self-edit pages and own-profile operations for photographers and brands

**Files:**
- Modify: `lib/domain/photographers.ts`, `lib/domain/brands.ts` (own read/update/visibility ops)
- Modify: `lib/api/registry.ts`/dto if needed
- Modify: `app/app/profile/page.tsx`, `components/site/member-shell.tsx`, `messages/en/profile.ts`/member.ts
- Test: `tests/integration/profile-claims.test.ts` or new `tests/integration/self-profile.test.ts`, `tests/e2e/profile-claims.spec.ts`/`member.spec.ts`

**Interfaces:**
- Consumes: `ownFiles`, audit, actor profile lookup, archived guards.
- Produces: `PATCH /photographers/me`, `PATCH /photographers/me/visibility`, `PATCH /brands/me`, `PATCH /brands/me/visibility` (own ops with validation/ownership/file/visibility/audit), `/app/profile` panels for owned model/photographer/brand profiles, nav link when any individual profile exists.

- [ ] **Step 1: Write failing tests**

Integration: own photographer/brand update fields/visibility/image validation/audit; cannot update others; archived rejects wrong_state; unauthenticated fails; models existing behavior unchanged. E2E: photographer and brand accounts (or claimed profiles) edit their details and toggle visibility on `/app/profile`; model panel still works; archived notice/disabled.

- [ ] **Step 2: Implement ops + unified page**

Add own-profile ops in domain modules and register; extend `/app/profile` to render model/photographer/brand panels based on ownership (404 only if none); update member shell nav condition/label; update translations.

- [ ] **Step 3: Run focused tests**

Run self-profile integration + relevant e2e/unit/typecheck; PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/domain/photographers.ts lib/domain/brands.ts lib/api/registry.ts lib/api/dto.ts app/app/profile/page.tsx components/site/member-shell.tsx messages/en/profile.ts messages/en/member.ts tests/integration/self-profile.test.ts tests/e2e/profile-claims.spec.ts
git commit -m "feat: add photographer and brand self-edit profile pages and operations"
```

---

### Task 5: Seed claimable roster and staged Radi merge + final verification

**Files:**
- Modify: `scripts/seed-velishe-staging.ts` (claimable true for roster models)
- Create: staging helper/one-off script if needed to mark existing Velishe models claimable and merge `radevrk@gmail.com` into `radi` via shared merge helper (do not run against shared DB without explicit env/command; document)
- Test: extend `tests/integration/profile-claims.test.ts` (Radi-style scenario matching seeded shapes), full verification

**Interfaces:**
- Consumes: Task 2 merge/claim helpers, Task 4 self-edit pages.
- Produces: seeded roster `claimable=true`; controlled staging mark-claimable/merge script using the same domain helper; final test run.

- [ ] **Step 1: Implement seed change + staging helper**

Set `claimable: true` on seeded model profiles (agency stays non-claimable). Create a script (e.g., `scripts/seed-velishe-staging.ts` idempotent update or new `scripts/stage-velishe-claims.ts`) that can mark existing Velishe model profiles claimable and perform the Radi merge via the shared merge helper when given explicit target; document exact staging run command in report (do not run against shared DB accidentally).

- [ ] **Step 2: Add Radi-shape integration test + run full verification**

Integration test simulating seeded `radi` placeholder account (with relationship to Velishe, photo/Instagram) + claimant `radevrk@gmail.com` with private application profile (`radi-radev-*`, DOB/experience/portfolio) → claim approval merges into claimant survivor with target slug/history/moved relationship/preferred DOB/photo/mother agency and placeholder cleanup. Then run unit, full integration, typecheck, lint, build, and affected Playwright suites (`admin-profiles`, `admin-relationships`, `profile-claims`, `member`, `public-directory`, `member-directory`, `applications`, `auth`) on temp migrated Postgres; never touch shared `mad_test`.

- [ ] **Step 3: Commit**

```bash
git add scripts/seed-velishe-staging.ts scripts/stage-velishe-claims.ts tests/integration/profile-claims.test.ts
git commit -m "feat: mark seeded roster claimable and support staged Radi merge"
```
