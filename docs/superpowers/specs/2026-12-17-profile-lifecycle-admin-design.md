# Profile lifecycle, admin CRUD and relationships management — design

Date: 2026-12-17
Status: approved approach and user decisions, builder review complete, pending final design approval
Workstreams: profile visibility, archive and admin management; admin relationships CRUD

## Intent

Make public profiles visible by default once approved, give administrators complete, intuitive control over every directory profile and relationship, and replace hard deletion with reversible archiving so history survives.

1. Adult model profiles become visible (`visibility = members`) automatically when approved; the database default changes to `members`. Minors still start private until the guardian consents.
2. Profiles (agencies, models, photographers, brands) gain an archive state that hides them everywhere while preserving reviews, relationships and history; admin can archive/unarchive with a reason and audit entry.
3. Admin can change visibility for all four profile types, create profiles (including unowned claimable profiles), edit profile details, and directly grant/revoke "Verified business" on agencies with a reason.
4. All profile types get a `claimable` flag so admin-created or self-service-created profiles can later be claimed after review; this design adds the flag and admin control, while the claim/merge flow is a separate follow-up project.
5. Admin can list, filter, create, edit, verify/reject, archive/unarchive all professional relationships, not just decide submitted pending ones.
6. Profile and relationship queries everywhere honor archive and brand visibility; admin navigation exposes Brands and consistent Records pages.

## Why now

- New approved model profiles default to `private` because approval inserts without visibility and the schema default is `private`, so approved models disappear from the directory.
- Admin CRUD is inconsistent: agencies can be created/edited (no archive, no direct verified toggle), model/photographer admin pages are read-only lists, brands have no admin page, and there is no archive concept.
- Relationships admin is only a review queue: admins cannot create/edit/delete/set arbitrary relationships.
- The upcoming claim flow needs a `claimable` marker and admin-created profiles need an owner model before claims can transfer/merge them.

## Goals

1. **Default model visibility:** `model_profiles.visibility` defaults to `members`; `createProfile` on application approval sets adult model profiles to `members` and minor profiles to `private` (guardian controls still apply). Existing private profiles keep their stored visibility unless changed by admin/owner; no blanket backfill.
2. **Profile archive:** nullable `archivedAt` on `agency_profiles`, `model_profiles`, `photographer_profiles`, `brand_client_profiles`, and `professional_relationships`. Archive/unarchive is admin-only, reversible, requires a reason, and writes an audit entry. Archived profiles are removed from public/member directory search, listings, counts, place/type lists, sitemap and relationship/review target selection; direct profile pages remain reachable by link and show a prominent Archived notice with their reviews and reputation still visible and counted. Archived profiles keep serving their profile image/logo to the direct page; archived relationships are excluded from member relationship lists, admin active queues and new-review target selection, but existing reviews through them stay visible/counted and admins can open them via the archived filter/direct page with an Archived notice and restore them. Owners/admins see the Archived state clearly; owners cannot edit/self-toggle an archived profile until restored.
3. **Visibility control:** models/photographers keep `visibility: private | members`; brands gain `visibility: private | members` defaulting to `members` (public summary, member lists and media honor it); agencies keep `listed` as their public directory visibility. Admin can change visibility for every type (and owner self-service visibility remains for models/photographers).
4. **Admin profile management:**
   - Records navigation includes Agencies, Models, Photographers and Brands.
   - Each type has a list with search/filters (including visibility/archived/state) and a detail/edit page; agencies extend the existing page and add Brands, Models detail, Photographers detail.
   - Admin can create profiles for all four types:
     - agency: existing create form plus claimed/verified/claimable/archive controls;
     - model/photographer/brand: owner account selected by existing email, or when creating a claimable unowned profile, the server creates a non-login placeholder account (`unclaimed-<uuid>@unclaimed.invalid`, email unverified, no credential/social accounts, role row as needed for photographer/brand visibility) so existing ownership/PK constraints remain intact.
   - Admin edit fields cover all editable public profile fields and profile image/logo (upload/replace/remove via existing file upload path); private fields for agencies (legal name, registration number, contact email/phone) editable on the agency page. Model date of birth remains private and is not edited here.
   - Admin profile edit/visibility/archive/verified changes require a reason and write audit entries.
   - Agency status controls: `claimed` and `verifiedBusiness` checkboxes; setting `verifiedBusiness` true sets `businessVerifiedAt` and ensures `claimedAt` is set (verified implies claimed); clearing `claimed` also clears `businessVerifiedAt`. These direct admin controls replace the current gap where verified business could only come from application/claim approval.
   - `claimable` boolean (default false) on all four profile types with an admin checkbox; profiles created by admin/self-service pages can be marked claimable. (Claim UI/review/merge is the separate follow-up project.)
5. **Admin relationships CRUD:**
   - Relationships admin page lists all relationships (non-archived by default, archived filter) with filters for status, kind, subject/target search, and actions to create/edit/archive/unarchive.
   - Create/edit relationship form: subject account (by email lookup / prefilled from `/admin/users/[id]`), acting role, optional representing agencyId, target type (`agency` or `model`) and target selection, kind, startedOn/endedOn, description, status (`pending`/`info_requested`/`verified`/`rejected`), reason. Server validates one target and the existing DB direction check (`relationship_direction`), dates, duplicate active relationship rule, and conflict-of-interest guard (`isInvolvedInRelationship`) for staff involvement.
   - Admin can set status directly on create/edit (verified/rejected/info_requested/pending) with reason for non-verified statuses; audits actions; notifications when status changes to verified/rejected/info_requested to mirror existing decision flow. Existing decide buttons on the queue stay working.
   - Archive replaces hard delete for relationships; archived relationships keep review links/history and can be restored.
6. **Query/UI consistency and tests:** all public/member/admin queries, media and sitemap respect `archivedAt` and brand visibility; new admin pages pass accessibility/phone checks; tests cover defaults, archive/visibility effects, verified toggle, creation/editing, relationships CRUD and guardrails.

## Non-goals

- The public profile claim submission/review/merge flow and self-service profile creation/edit pages for photographers/brands (follow-up project; this design adds `claimable` and admin-created claimable profiles only).
- The represented-model application agency picker + create-agency-details/invite-link flow (separate follow-up).
- Hard deletion of profiles, relationships, users, reviews, applications or files. Archive/soft-hide only; user suspension and existing erasure remain separate.
- Full CRUD for reviews, reports, disputes, applications, billing or policies — existing dedicated workflows stay.
- Campaign records CRUD beyond their existing admin verification queue.
- Editing model date of birth or legal/private identity data in these admin pages; editing user emails/passwords/roles beyond existing users page.
- Changing review rules, relationship direction rules, permission matrix, claimability rules or public summary fields.

## Anti-goals

- Leaving archived profiles in directory/search/member listings, counts, sitemap, relationship/review target selectors or new-relationship flows; leaving non-archived private content reachable via public/member lists, detail pages, public media, API, OG/sitemap or relationship pickers.
- Letting a non-admin/archived profile owner self-toggle visibility after archive; bypassing reason/audit requirements.
- Destroying review/relationship history on archive or allowing relationship deletion to fail/cascade unexpectedly when reviews exist.
- Creating real login-capable placeholder accounts or assignable credentials for unowned profiles.
- Allowing admin relationship edits to violate the DB strength/direction/one-target constraints or conflict-of-interest guard.
- Leaving the existing relation queue/inbox behavior broken for submitted relationships.

## Constraints

- **Migration order:** migrations 0005 (passkeys) exist; this project creates `0006_*.sql` via `bun run db:generate` adding: `archived_at` timestamptz nullable and `claimable` boolean not null default false to agency_profiles/model_profiles/photographer_profiles/brand_client_profiles; `visibility` profile_visibility not null default `members` to brand_client_profiles; `archived_at` to professional_relationships; alter `model_profiles.visibility` default to `members`. Existing data: archived_at null, claimable false, brand visibility members, existing model visibility untouched.
- **Model approval:** `lib/domain/applications.ts createProfile` for model roles accepts/sets visibility based on applicant age (`ageOn(application.dateOfBirth, today()) < ADULT_AGE ? "private" : "members"`); guardian consent flows remain authoritative for minors. Placeholder-owner creation must not create sign-in-capable accounts (no credential/social provider rows; invalid reserved domain `unclaimed.invalid`; email not verified).
- **Archive filtering:** define shared listing/search predicates per domain (e.g., `activeModel = and(isNull(modelProfiles.archivedAt), ...)`) so public summary lists/countries/API/sitemap and member search/counts/hierarchy exclude archived profiles, while direct profile summary/detail lookups (`modelBySlug`, `agencyBySlug`, `photographerByUserId`, `brandByUserId`, public summary profile pages) still resolve archived profiles and render an Archived notice (with reviews/reputation intact). `openImage` continues serving images for archived visible profiles; relationship/review target selectors exclude archived. `publishedReviews`/reputation queries must not filter on `professional_relationships.archived_at` or archived targets so historical reviews stay visible/counted on surviving pages.
- **Admin UI patterns:** reuse existing `DataTable`, `QueueFilters`, `Panel`, `OpForm`, `OpButton` confirm/reason patterns, `requireStaff` areas. Agencies and `claims` staff area; models/photographers/brands under `users` staff area; relationships under `relationships` area. Add `brands` to admin nav Records and `ADMIN_QUEUES`? No, records list `RECORDS` + admin shell key/AREAS; messages nav labels. All destructive/visibility/verified/archive actions require reason where specified and audit via existing `audit`; use admin reason form patterns.
- **Brand visibility:** add column + update `public-directory.ts` brandVisible and `lib/domain/brands.ts` queries (member lists/counts) and `openImage` brand public check; brand self/admin visibility changes supported. Existing brand rows default members.
- **Relationships schema checks:** existing `relationship_one_target`, `relationship_direction`, `relationship_not_own_agency` must be honored; server validation mirrors them with friendly field errors; archive uses `archived_at` not delete; existing review FKs continue to point to archived rows; `myRelationships` and queues exclude archived by default.
- **Claimable flag:** boolean on all four profile tables; admin forms create/edit can set/unset; no public claim UI yet; reserved for next project.
- **Translations/ tests:** new English keys under `admin`, `profile`, `directory`/`errors` as needed; code comment-free unless genuinely non-obvious. Temporary migrated Postgres for integration/e2e; never touch shared `mad_test`.
- **Auth feature already merged:** staging/worktree base includes auth migration 0005 and session strength; do not disturb passkeys/2FA behavior.

## Approaches considered

### Admin profile management surface

1. **Per-type Records pages consistent with existing admin (chosen).** Extend `/admin/agencies` and add `/admin/models/[id]`, `/admin/photographers/[userId]`, `/admin/brands` + `/admin/brands/[userId]` (lists + detail/edit/create pages) sharing form/table components and ArchiveReason action pattern. Matches existing admin navigation and staff areas.
2. **A single unified `/admin/profiles` list/admin UI across types.** More code branching for heterogeneous fields; diverges from existing per-type admin pages. Rejected.
3. **Article mutations only through existing user pages.** Doesn't meet direct admin visibility/archive/verified control. Rejected.

### Archive and delete

1. **`archived_at` timestamp + reason + audit, shared archive/unarchive actions (chosen).** Preserves all history, reversible, filterable, consistent with existing `suspendedAt` style. Archived entities drop out of search/listings/queues but direct profile pages remain reachable with an Archived notice and kept reviews; relationships use same column and keep review history.
2. **Boolean `archived` flag.** Simpler but loses when; timestamp preferred.
3. **Hard delete/cascade.** Rejected by requirement and destroys review/relationship evidence.

### Admin-created unowned profiles

1. **Non-login placeholder account (`unclaimed-<uuid>@unclaimed.invalid`) (chosen).** Keeps existing NOT NULL owner/PK constraints and role-based queries intact; no sign-in credentials; claim/merge later transfers ownership. Account is clearly marked and can be filtered/blocked later.
2. **Make profile owner columns nullable / add surrogate PK for photographer/brand.** Large migration and query churn; rejected for now.
3. **Require admin to choose an existing account.** Blocks creating claimable profiles for people who have not signed up; rejected.

## Deliverables

### Schema and migration

- `lib/db/schema/profiles.ts`: add `archivedAt`, `claimable` to `agencyProfiles`, `modelProfiles`, `photographerProfiles`, `brandClientProfiles`; add `visibility` to `brandClientProfiles`; change `modelProfiles.visibility` default to `"members"`.
- `lib/db/schema/reviews.ts`: add `archivedAt` to `professionalRelationships`; export schema via existing index.
- Generate `drizzle/0006_*.sql` + snapshot/journal; verify only intended columns/defaults.
- Approval (`lib/domain/applications.ts`) sets adult model profile visibility `members`, minor `private`; consider migrations/tests ensuring model insert default members.

### Domain/query behavior

- Shared visibility predicates / archive filters across:
  - `lib/domain/public-directory.ts`: summary visibility excludes archived for all types; brand summary requires `visibility = members`; public filters/countries unaffected; `publicSummary` returns null archived.
  - `lib/domain/models.ts`, `photographers.ts`, `brands.ts`, `agencies.ts`: member/staff lists/counts/search exclude archived by default (staff/admin allow archive filter); `modelBySlug`/`agencyBySlug`/`photographerByUserId`/`brandByUserId` resolve archived profiles for direct pages and surface archive state to render a notice; `listedPlaces`/directory search/countries exclude archived agencies; `openImage` still serves visible archived profile images; sitemap/llms exclude archived via listing queries; public summary profile page shows Archived notice and its reviews/reputation remain.
  - `lib/domain/relationships.ts`: `myRelationships` and `relationshipQueue` exclude archived by default; `reviewTarget`/new relationship checks exclude archived; `relationshipForStaff` returns archived for direct admin view with state; `publishedReviews`/reputation continue counting reviews regardless of relationship archive; admin CRUD/archive/unarchive functions; archived relationships shown via admin filter/direct page with Archived notice and restore action.
- Admin creation of placeholder owner accounts: helper in domain/admin module (e.g., `lib/domain/admin-profiles.ts`) creating `users` row (`id` generated, name = profile name, email `unclaimed-<uuid>@unclaimed.invalid`, emailVerified false), needed `userRoles` row for photographer/brand (and optionally model), no account credentials; profile `userId` set to placeholder; `claimable` true. Reject emails/domains reserved or duplicate. Admin-created model profiles require a private `dateOfBirth` (stored in `model_private`; editable on the admin model page with reason/audit) so adult public visibility can work. Creating a profile for an existing real account requires that account to already hold the matching member role; admin profile creation does not grant member roles to real accounts.
- **Minor visibility:** admin cannot set a minor model's visibility to `members`; admin visibility control is read-only for minors with a note, and archive/restore remains allowed. Guardian consent flows remain the only way a minor profile becomes visible.
- **Brand self-service visibility:** admin-only in this project; brand owner self-edit comes with the later self-service profile project.
- **Relationship evidence:** optional on admin-created/edited relationships (admins can attach evidence via uploaded files but it is not required); existing member-submitted queue evidence display remains.
- Admin profile operations (new API ops, staff area auth, audit, reason validation):
  - `POST /admin/models`, `PATCH /admin/models/:id`, `POST /admin/models/:id/archive`, `POST /admin/models/:id/unarchive`;
  - same for photographers and brands (`:userId` routes) and extend `POST/PATCH /admin/agencies` with claimed/verifiedBusiness/claimable/archived controls;
  - visibility changes can be part of PATCH with reason validation; direct verified/claimed toggles validated (verified implies claimed; unclaim clears verified);
  - image/logo replacement validates uploaded files via existing file upload flow; remove/keep semantics;
  - audit actions with reason; conflict/confirmation handled by UI `OpButton`/`OpForm`.

### Admin UI

- Admin shell: add `brands` to `RECORDS`/`Key`/`AREAS` (`users` area) and messages nav; add Models/Photographers/Brands list pages with search/filters/state badges and create/edit links:
  - `/admin/models`, `/admin/models/[id]` (detail + edit + archive/restore + visibility + claimable; image; owner account link and placeholder marker),
  - `/admin/photographers`, `/admin/photographers/[userId]`,
  - `/admin/brands`, `/admin/brands/[userId]`,
  - extend `/admin/agencies`/`[id]` with claimed/verifiedBusiness/claimable/archived controls, private details editing, archive/restore, visibility (`listed`), reason.
- Reusable admin archive action UI using existing `OpButton` confirm/reason fields and `OpForm` reason; links between owner user detail and profile; show archived badge/rows filterable.
- Admin relationships: extend `/admin/relationships` with archived filter, search/filter, create/edit links; new `/admin/relationships/new` and `/admin/relationships/[id]` edit pages with the fields/validations above; archive/restore actions; keep verify/ask/reject actions and campaigns tab; show relationship details/evidence; conflict guard; status change notifications/audits.
- Translation keys for all new admin labels/help/errors; no new raw English strings in JSX beyond existing patterns.
- Ensure archived/visibility changes don't break member shells/tabs; owners see archived notices where applicable.

### Tests and verification

- Unit/integration: migration/default visibility; approval sets adult members/minor private; archive excludes profiles from public/member directory search/listings/counts/countries/sitemap and member search lists but direct profile lookups still resolve with archive state and reviews/reputation intact; `openImage` still serves archived visible profile media; brand visibility filters; admin operation authorization/audit/reason validation; verified business set/clear implies claimed rules; admin cannot raise minor visibility to members; placeholder owner creation has no login credential and gets roles as needed; admin model creation requires private DOB; existing-account profile creation requires matching role; relationship CRUD validation (direction/one-target/date/duplicate/conflict), archive exclusion from queues/member lists/new review targets, archived relationships still count/preserve reviews, restore behavior, audit/notifications.
- E2E: admin can change model visibility/archive/restore and see effect on public/member directory (archived omitted from search/listings but direct profile link shows Archived notice and reviews/reputation remain); admin can edit/create brands/photographers/models/agencies including placeholder claimable profile (model creation requires private DOB); minor visibility is read-only to admin; admin direct verified-business toggle updates public badge; admin full relationship create/edit/verify/archive/restore (archived absent from member/queue lists, direct admin view has Archived notice, existing reviews remain); public/member routes reflect archive/visibility; accessibility/phone checks for new admin pages.
- Run unit/integration/typecheck/build and affected e2e on a temporary migrated Postgres (migrations 0006); never touch shared `mad_test`. Verify existing auth/passkey and public directory tests still pass.
