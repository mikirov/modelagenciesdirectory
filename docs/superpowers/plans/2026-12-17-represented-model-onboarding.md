# Represented-Model Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let represented-model applicants pick any listed agency or enter new agency public details, create an unclaimed claimable listing and share an agency invite link, and on application approval link the model to the agency with a verified representation relationship; invite claims go through existing admin claims review with position.

**Architecture:** Migration 0008 adds `agency_invites` (application-scoped hashed single-use token, 30-day expiry) and nullable `profile_claims.position`. Application domain validates existing/new agency choices, creates/reuses/archives unclaimed application-created agencies on submit/withdrawal/rejection, generates/rotates owner-only invite links, and links `motherAgencyId` + verified representation relationship on approval. Invite claim submission reuses generic `profile_claims` with invite-only gating for application-created agencies and optional position used on agency approval. UI updates the represented-model form selector/new fields, application status invite generator, public invite claim page, and admin claims position display.

**Tech Stack:** Next.js 16 App Router, Drizzle/Postgres migration 0008, existing applications/forms/OpForm/FileLink/admin claims patterns, Bun unit/integration, Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-17-represented-model-onboarding-design.md`

## Global Constraints

- Migration 0008 only adds `agency_invites` (`id` uuid PK, `applicationId` uuid unique FK applications, `agencyId` uuid FK agencyProfiles, `tokenHash` text unique not null, `expiresAt` timestamptz not null, `usedAt` timestamptz nullable, `usedBy` text FK users nullable, `createdAt` default now; indexes) and nullable `profile_claims.position` text; snapshot test; no destructive changes.
- Application `represented_model` source: `motherAgencySource` `existing|new`; existing `motherAgencyId` must exist, `listed=true`, `archivedAt=null` (any kind); new fields `newAgencyName`, `newAgencyKind` local|mother, `newAgencyCountry`, `newAgencyCity`, optional `newAgencyWebsite`, `newAgencyInstagram`, optional `newAgencyLogo`; proofFiles/identityFiles/representedSince remain required; legacy payload without source (motherAgencyName/motherAgencyCountry) still accepted and approves without linked agency id; UI requires a source.
- New agency creation: only when application reaches `submitted` (not draft, not `awaiting_guardian`); transactionally create unclaimed listed claimable agency (unique slug, no reps, claimedAt/businessVerifiedAt null, offers false) + store `createdAgencyId`; reuse/update existing unclaimed unarchived created agency on resubmission/new; archive unclaimed created agency + invalidate invite on rejection/withdrawal/guardian decline/switch to existing when no reps/active claims; if claimed/active claims leave it; archive unclaimed old agency if not reusable.
- Approval: resolve `motherAgencyId` or `createdAgencyId`; agency must exist/listed/not archived (else `wrong_state`/`not_found`); set `model_profiles.motherAgencyId`; ensure exactly one verified unarchived representation relationship (`role=represented_model`, `targetAgencyId=agency`, `startedOn=representedSince`, staff decision metadata; create or transition pending/info_requested/awaiting_guardian to verified; keep verified); audit staff; legacy answers leave motherAgencyId null and keep represented_model role.
- Invite token: random 32-byte base64url, SHA-256 hash stored, 30-day expiry, single-use; plaintext returned only from owner generate/regenerate op; no plaintext storage/logging. Owner-only `POST /applications/:id/agency-invite` allowed for owner represented_model app with createdAgencyId, agency unclaimed/not archived, status submitted|under_review|info_requested|approved, no pending generic claim on agency; upsert invite (unique applicationId), rotates token/expiry and clears used; returns `{ url, expiresAt }`; audit. Regenerate after rejected claim allowed; pending claim/claimed/archived unavailable.
- Invite-only gating: application-created agency with an `agency_invites` row is not generically claimable (public/member Claim CTA and `POST /claims` reject/hide); invite claim path validates token/agency and creates generic `profile_claims` targetType agency with position/statement/docs in a transaction; mark invite used/usedBy atomically; reject inviting applicant claiming own agency (`wrong_state`), invalid/expired/used token, archived/claimed agency, pending claim/target, unverified/suspended user, already-representing claimant; audit/notify; admin approval uses existing agency claim flow granting role by kind, adding representative with position, claimed/verified/claimable false, rejecting competing claims, audit/notify.
- Public `/agency-invite/[token]` page shows valid agency summary + auth handoff `next` when signed out + claim form (position required text 80, statement 20–1500, required evidence files purpose claim); invalid/expired/used/archived/claimed unavailable state; success/status.
- `/app/application` invite generator button for eligible owner; displays returned link copyable; unavailable/status otherwise; messages under applications/invite/public/member/admin/platform/notifications; admin claims shows position for profile claims.
- Files: purpose `claim` evidence; logo validation ownership; no raw paths; comments only non-obvious; temp migrated Postgres 0001–0008; never touch shared `mad_test`.

## Review Focus

- Existing agency selection only accepts listed non-archived agencies; new agency creation happens only on submitted (not draft/minor awaiting guardian), public fields/logo/slug/claimable correct, no representatives; resubmission reuse/update vs switch-to-existing/archive cleanup leaves no orphan public listing/invite. Pinned in Task 2 tests.
- Application approval links motherAgencyId + exactly one verified representation relationship (create/transition/keep) and fails archived/missing agency; legacy represented-model payloads still work. Pinned in Task 2 tests.
- Invite tokens are hashed, expire, rotate (old invalid), single-use; owner-only generation; invite-only agencies hidden/rejected from generic claims; invite claim creates position-bearing generic claim with evidence and consumes invite; inviting applicant blocked; admin approval adds position/role/claimed/verified. Pinned in Task 3 tests.
- UI form existing selector/new conditional fields, application invite button/link display, public invite page unavailable/auth handoff/form, admin claims position, legacy represented-model flow preserved, phone/axe. Pinned in Task 4 e2e.

---

### Task 1: Agency invites and claim position schema/migration 0008

**Files:**
- Modify: `lib/db/schema/claims.ts` (add position to profileClaims), create `lib/db/schema/agency-invites.ts` or add to appropriate schema + export in `lib/db/schema/index.ts`
- Create: `drizzle/0008_*.sql` + snapshot/journal
- Test: `tests/integration/applications.test.ts` or new `tests/integration/agency-invites.test.ts`

**Interfaces:**
- Produces: `agencyInvites` table/export (`id`, `applicationId` unique FK applications, `agencyId` FK agencyProfiles, `tokenHash` unique, `expiresAt`, `usedAt`, `usedBy` FK users, `createdAt`); `profileClaims.position` nullable text.

- [ ] **Step 1: Write failing schema tests** — insert/read invite + unique application/token constraints + claim position round-trip; migration snapshot bounds. Run before migration to confirm fail.
- [ ] **Step 2: Implement schema + migration** — add fields/table/export; `bun run db:generate`; inspect 0008 SQL only additive.
- [ ] **Step 3: Run focused test + typecheck** — pass.
- [ ] **Step 4: Commit** — `git add lib/db/schema drizzle/0008_*.sql drizzle/meta/0008_snapshot.json drizzle/meta/_journal.json tests/integration/agency-invites.test.ts && git commit -m "feat: add agency invites and claim position schema"`

---

### Task 2: Represented-model application agency choice, new agency creation and approval linking

**Files:**
- Modify: `lib/domain/applications.ts`, `lib/domain/guardians.ts` (guardian consent/submitted hook; decline/withdraw cleanup), `lib/forms/application-fields.ts` if server field metadata needed, `lib/domain/agencies.ts` if shared helper for unclaimed/archive/invite invalidation needed, messages/platform as needed
- Test: `tests/integration/applications.test.ts`, `tests/integration/agency-invites.test.ts`

**Interfaces:**
- Consumes: Task 1 tables; existing application submit/approval/relationship/file helpers.
- Produces: represented_model schema supporting source existing/new + legacy; helper `createUnclaimedAgencyFromApplication`/`cleanupUnclaimedCreatedAgency`; approval sets `motherAgencyId` and ensures verified representation relationship; withdrawal/guardian decline cleanup; exported helpers for Task 3 invite eligibility/generation.

- [ ] **Step 1: Write failing integration tests** — existing agency validation (listed/non-archived, missing/archived invalid), new agency fields validation/logo, draft no agency, adult submit creates listed claimable unclaimed agency + createdAgencyId, minor submit awaiting_guardian no agency then guardian consent creates, resubmit new reuses/updates vs switch existing archives old, rejection/withdrawal/guardian decline archives unclaimed only when no reps/claims and preserves claimed; approval existing/new sets motherAgencyId + creates verified representation relationship/transitions pending/keeps verified, fails archived/missing, legacy payload still submits/approves with null motherAgencyId and represented_model role; file ownership/audit.
- [ ] **Step 2: Implement** — schema compatibility branch; submission creation/update/cleanup helper; guardian hooks; approval link + relationship ensure; messages/audit labels.
- [ ] **Step 3: Run focused tests/typecheck** — affected application/guardian/profile tests pass.
- [ ] **Step 4: Commit** — `git add ... && git commit -m "feat: add represented-model agency selection and approval linking"`

---

### Task 3: Agency invite generation, invite-only gating and invite claim submission

**Files:**
- Create: `lib/domain/agency-invites.ts` (token/hash/generation/rotation/lookup/submission) or extend profile-claims; modify `lib/domain/profile-claims.ts` (position, invite-only gating, invite source), `lib/domain/profile-claim-links.ts` (hide CTA for invite-only agency), `lib/api/registry.ts`, `lib/api/dto.ts`, `messages/en/platform.ts`/notifications/errors as needed
- Test: `tests/integration/agency-invites.test.ts`, `tests/integration/profile-claims.test.ts`

**Interfaces:**
- Consumes: Task 1 schema; Task 2 created agency/app helpers; existing profile claim create/approve flow, ownFiles, audit/notify, staff claims.
- Produces: `POST /applications/:id/agency-invite` owner op; token lookup/validation helpers; `POST /agency-invites/:token/claim` auth op creating generic profile claim (position/statement/docs) + consuming invite; invite-only claimability helper used by CTA/domain; profileClaims position persisted/DTO/admin approval rep position; regenerate rules/status.

- [ ] **Step 1: Write failing integration tests** — generate token hashed/expiry/url, owner-only/auth/status/eligibility/no-pending check, rotate invalidates old/clears used, after rejected claim allowed, claimed/archived unavailable; invite lookup expired/used/invalid; invite claim validation own applicant blocked, unverified/suspended, evidence/position/statement, claimed/archived, duplicate pending/other pending, success marks used + creates position claim audited; invite-only agency CTA/claimability false for generic `POST /claims` while invite path works; existing admin-created claimable agency still generic-claimable; admin approval of invite claim adds representative position/role/claimed/verified and position visible in queue/detail.
- [ ] **Step 2: Implement** — invite module/ops; gating in `isClaimableTarget`/`resolveClaimTarget`/links; position in claim create/approve/DTO; messages.
- [ ] **Step 3: Run focused tests/typecheck** — pass.
- [ ] **Step 4: Commit** — `git add ... && git commit -m "feat: add agency invite links and invite-only claim submission"`

---

### Task 4: Represented-model UI, invite page, admin position display and final verification

**Files:**
- Modify: `components/applications/...` / `app/app/applications/...`/`app/app/application/...` (current application form/status pages), `app/admin/claims/page.tsx`, `components/directory/claim-cta.tsx` if needed, messages `applications`/`public`/`member`/`admin`/`platform`
- Create: `app/(public)/agency-invite/[token]/page.tsx` (or existing public route convention), invite claim form component/client, maybe claim CTA hide already from Task3 links
- Test: `tests/e2e/represented-model.spec.ts` (new) / extend `applications.spec.ts`, `profile-claims.spec.ts`

**Interfaces:**
- Consumes: Task 2/3 ops/helpers/DTOs; existing `OpForm`/file uploads/notice/panel patterns.
- Produces: represented-model form existing agency selector (listed agencies server-side) + conditional new fields/logo; `/app/application` invite generate/display button and status; `/agency-invite/[token]` public unavailable/auth/form states; admin claims position display; copy/accessibility/phone.

- [ ] **Step 1: Write failing e2e tests** — represented-model existing selection submits and links after admin approval; new agency create on submit, invite link generation/copy, public invite page signed-out auth handoff -> signed-in claim form evidence/position submit, invalid/used/expired state, admin approves invite claim with position and claimant gains agency access; applicant cannot claim own invite; legacy represented-model flow still works; claim CTA hidden for invite-only agency; phone/axe. Then implement UI/translations and pass.
- [ ] **Step 2: Run focused + affected e2e/integration/unit/typecheck/lint/build** on fresh temp migrated Postgres 0001–0008 (affected suites: applications, profile-claims, admin-profiles, admin-relationships, member, public-directory, member-directory, auth; note pre-existing unrelated exposure failure); do not touch shared `mad_test`.
- [ ] **Step 3: Commit** — `git add ... && git commit -m "feat: add represented-model agency picker and agency invite UI"`
