# Profile claims, merge and self-edit — design

Date: 2026-12-17
Status: approved approach and user decisions, builder review complete, pending final design approval
Workstreams: public profile claims/review/merge; individual profile self-edit pages

## Intent

People who own or belong to an existing claimable public profile should be able to claim it, prove who they are, and after staff review take ownership and complete the remaining details. Claim approval must preserve existing public history (reviews, relationships, slug/URL) and merge any profile the claimant already has instead of rejecting or duplicating it.

This builds on the `claimable` flag added in the profile lifecycle feature. Only non-archived profiles with `claimable = true` are claimable; admin-created profiles and self-service-created claimable profiles can be flagged, while ordinary member-created profiles are not claimable unless an admin sets the flag.

## Why now

- Admin-created/unowned profiles (for example the seeded Velishe roster) have no route for the real person to take ownership and fill in remaining details.
- Radi Radev already applied and has an account/profile while a separate claimable public profile exists; approval must merge those instead of leaving duplicates.
- Models can edit their own profile at `/app/profile`, agencies at `/app/organisation`, but photographers and brands have no self-edit pages.

## Goals

1. **Claim entry:** Public summary profile pages and member detail pages show a "Claim this profile" link only when the profile is not archived and `claimable = true`. Signed-out visitors go through `/auth?next=<claim path>`; signed-in accounts go to `/app/claims/new?type=<type>&key=<key>`.
2. **Claim submission (`profile_claims`):**
   - Generic claims for target types `model`, `photographer`, `brand` and `agency`: claimant user, target type + target id/key, statement (required, 20–1500), evidence files (required, uploaded with purpose `claim`, stored in a new `profile_claim_documents` join table), status `pending`, decision fields, timestamps.
   - Server validates target exists, is not archived and `claimable = true`; the target owner must be a non-login placeholder/seeded account (no credential/OAuth account rows, or reserved example/invalid email domain) — active real login-owned accounts cannot be taken over even if flagged; claimant is signed in/verified; no duplicate pending claim by the same user for the same target; **one pending claim per target** (unique partial index on `(target_type, target_id)` where `status='pending'`); a user cannot claim a profile they already own (e.g., their own live profile); `/app/claims/new` shows target summary and claim form, rejects ineligible targets with 404/wrong_state.
   - Member can view their claims at `/app/claims` (status, target, reason, link to edit after approval).
3. **Admin review:** `/admin/claims` keeps existing agency claims and adds a Profile claims section/table (staff area `claims`, reason/audit rules) listing pending/all profile claims with target link, claimant name/email, statement, uploaded evidence links, approve/reject actions with reason; approving/rejecting notifies the claimant; staff cannot decide their own claim; decisions audit `asStaff`.
4. **Approval — grant role, transfer/merge ownership:**
   - Grant matching member role to the claimant (unrevoke existing row; no membership row; paid activation remains separate): model → `represented_model` if target profile has `motherAgencyId` set (or existing linked mother agency), otherwise `freelance_model`; photographer → `photographer`; brand → `brand_client`; agency → `mother_agency`/`local_agency` based on agency kind.
   - **Claimant with archived same-type profile:** reject approval with `wrong_state` (admin must restore/handle it first); only a non-archived existing profile can be merged or a missing one transferred into.
   - **Merge precedence:** claimant's existing profile non-empty values win for identity/details (professionalName, bio/experience, portfolio/links, country/city, private DOB); null/empty fields on the survivor are filled from the target; target public model slug/URL and motherAgencyId always carry over; visibility becomes `members` for adult claimed profiles (minor models stay private; owner can hide afterwards).
   - **Model:** if claimant already has a non-archived model profile, keep that row as survivor; retire target slug then assign target slug onto survivor; merge fields per precedence above; move profile-keyed references (model reviews `modelId`, relationships `targetModelId`, campaigns `modelId`, and any other discovered), copy missing `model_private` row preferring claimant's DOB, delete target profile row/private row. If claimant has no model profile, transfer target ownership (`userId = claimant`), keep slug/history, set `claimable = false`.
   - **Photographer/brand:** survivor is claimant's non-archived existing profile if present, else target ownership transfers (`userId = claimant`; PK update). Merge fields per precedence (photographer: professionalName/country/city/portfolioUrl/profileImageFileId/visibility; brand: companyName/country/website/representativeName/position/profileImageFileId/visibility), delete target row; no profile history child tables.
   - **Placeholder owner history:** move placeholder-owned user-keyed rows to the claimant in the same transaction — `professionalRelationships.userId`, `agencyReviews.reviewerId`, `modelReviews.reviewerId`, placeholder-owned `files.ownerId`, and other user-keyed rows needed for cleanup; if a moved relationship would duplicate an active relationship the claimant already has for the same target, archive the moved duplicate placeholder row and keep the claimant's; handle unique conflicts deterministically. After profile/rep/files/user-role cleanup, delete the empty placeholder account (`unclaimed-*`/seeded non-login account) once no profiles or other references remain.
   - **Agency:** target agency remains; insert/ensure `agency_representatives` row for claimant (`verifiedAt` now, no revokedAt); set `claimedAt`/`businessVerifiedAt` now; `claimable = false`; grant agency role matching kind.
   - All approvals set claim status `verified`, decision metadata, audit; claimable false on target/survivor. Rejections set status `rejected` with member-facing reason, notify; no profile changes.
   - Conflict-of-interest: staff cannot decide a claim they submitted; decision runs in a transaction with row locks on claim/target/claimant and rejects already-decided/ineligible targets.
5. **Self-edit pages:**
   - Extend `/app/profile` to serve every individual profile the account holds: existing model panel (professionalName/country/city/showCity/bio/experience/portfolioUrl/instagramUrl/image + existing visibility toggle) plus photographer panel (professionalName/country/city/portfolioUrl/image + visibility) and brand panel (companyName/country/website/representativeName/position/image + visibility), each editable when not archived; archived shows notice and mutations reject `wrong_state`.
   - Add own-profile operations `PATCH /photographers/me`, `PATCH /brands/me` and visibility toggles (`PATCH /photographers/me/visibility`, `PATCH /brands/me/visibility`) with validation, ownership checks, file validation via `ownFiles`, audit entries; model ops remain and visibility behavior unchanged. Member shell/nav links to `/app/profile` when the actor has any individual profile.
   - After claim approval the new owner can immediately edit the acquired profile here and add remaining details.
6. **Seeding/marking claimable:** update staging seed script so seeded Velishe roster model profiles get `claimable = true` (agency stays non-claimable); admin can toggle for others. Staging data update marks the 30 Velishe model profiles claimable; Radi's claim/merge can then be approved through the real flow (or via the same merge helper in a controlled staging step).

## Non-goals

- The represented-model onboarding agency selector/invite-link flow (separate next project).
- Auto-approval/instant claim; every claim requires staff review.
- Membership activation or billing changes on claim approval; role grant is separate from paid membership like applications.
- Hard deletion of history; merge moves references to the survivor and removes only redundant duplicate profile/placeholder shell.
- Multiple concurrent active claims per user/target; duplicate pending claims blocked.
- Claiming profiles with `claimable = false`, archived profiles, or profiles owned by an active real member unless an admin explicitly sets `claimable = true`.
- Changing review/reputation rules; existing reviews remain attached to the survivor/claimed public identity.
- Adding photographer/brand self-edit pages beyond the fields listed; no new public profile fields.

## Anti-goals

- Losing reviews, relationships, campaigns or public slugs during claim approval/merge.
- Exposing evidence files or claim statements to anyone except the claimant and claims staff; reusing the submitter-conflict privacy pattern.
- Letting a claimant approve their own claim or granting roles to an unconfirmed/suspended account.
- Leaving duplicate public profiles or placeholder accounts/orphan rows after a successful merge.
- Allowing archived profiles to be claimed or edited; allowing self-edit of another user's profile.
- Breaking existing model `/app/profile` behavior/tests or existing agency claim flow.

## Constraints

- **Migration:** create `profile_claims` table (`id` uuid PK, `claimant_id` text FK users, `target_type` text/enum values `model|photographer|brand|agency`, `target_id` text (internal profile id or photographer/brand userId), `statement` text, `status` decisionStatus default pending, `reason` text nullable, `decided_by` text FK users, `decided_at` timestamptz, `created_at` default now) with indexes `(status, created_at)`, `(claimant_id)`, a unique partial index on `(claimant_id, target_type, target_id)` where pending, and a unique partial index on `(target_type, target_id)` where `status='pending'` (one pending claim per target); `profile_claim_documents` (`claim_id` FK cascade, `file_id` FK files, PK pair). Generate migration 0007; no changes to existing `agency_claims` table.
- **Evidence/files:** claim uploads use existing `files` purpose `claim`/`ownFiles`; admin file viewer uses existing `FileLink`/staff access; evidence required ≥1 file; statement required 20–1500.
- **Target lookups:** resolve target from type+id/key (model/agency UUID ids; photographer/brand userId) and expose a common `ClaimTarget` summary (type, id/key, display name, link) for claim page, admin queue, merge helper; claimable = true and archivedAt is null required for submission/approval; if an already-existing agency public claim flow (`agency_claims`) is used for a claimable agency, preserve it and show both queues; generic profile claim also supports agency targets.
- **Merge transaction:** use `db.transaction` with `for update` locks on claim, target profile, claimant profile(s)/user; move all profile-keyed and placeholder-user-keyed references per Goals; update unique slugs safely (retire target slug before assigning survivor slug); reject archived claimant profile; no partial merges. Capture exact reference tables in implementation/tests (modelReviews.modelId, professionalRelationships.targetModelId, campaignRecords.modelId, plus user-keyed professionalRelationships.userId, agencyReviews.reviewerId, modelReviews.reviewerId, files.ownerId and any others found via schema FKs); photographers/brands have no child profile-history tables except files/placeholders. Delete placeholder user only after verifying no remaining profiles/representatives/files/etc.; remove placeholder userRoles/sessions if any.
- **Claimable owner check:** resolve target owner account; reject claim submission/approval unless owner is a non-login placeholder/seeded account (no credential/OAuth `accounts` row or reserved example/invalid email domain). Admin flagging a profile owned by an active real login account must not permit takeover.
- **Existing agency-claim approval:** when an existing `agency_claims` approval succeeds, also clear `claimable` on the agency and leave/reject generic pending profile claim for the same target consistently (same target cannot remain claimable).
- **Role grant:** insert/unrevoke `user_roles` with grantedBy staff in same transaction; no membership insert; membership activation remains separate. Email-confirmed requirement: claimant must be emailVerified; suspended claimants blocked by existing auth/permission patterns.
- **Self-edit ops:** follow existing `/models/me` op patterns (`authorize`/actor profile ownership, zod schemas, `ownFiles` image purpose `profile_image`, audit). Photographer fields: professionalName, country, city, portfolioUrl, profileImageFileId, visibility (private|members). Brand fields: companyName, country, website, representativeName, position, profileImageFileId, visibility. Visibility changes allowed for owners; archived rejects `wrong_state`; model minors guardian rules untouched.
- **Admin UI:** extend `/admin/claims` with Profile claims section/tabs using existing admin claims patterns/FileLink/OpButton reason dialog; update messages `admin.claims`/new keys; add audit labels in `messages/en/platform.ts`; claimant notification templates/keys in notifications messages; `/app/claims` page with claim list/status; member nav link where appropriate.
- **Copy/tests:** English only; use existing validators/helpers where possible; comments only genuinely non-obvious. Temporary migrated Postgres for integration/e2e; never touch shared `mad_test`.

## Approaches considered

### Claim model

1. **Generic `profile_claims` table + documents join (chosen).** One claim workflow/queue supports model/photographer/brand/agency; existing `agency_claims` path stays intact for compatibility; claim/merge logic centralized.
2. **Extend `agency_claims` for all types.** Couples unrelated columns/position/agencyId and risks breaking existing agency claim behavior. Rejected.
3. **Reuse applications table for claims.** Mixes application statuses/role grants with claims and complicates admin queues. Rejected.

### Merge strategy when claimant already has a profile

1. **Keep claimant's existing profile as survivor, move claimed public identity/history onto it (chosen).** Avoids unique/PK conflicts on `model_profiles.user_id`/photographer/brand userId; preserves claimant's private data and existing profile row; target slug/reviews/relationships/campaigns move to survivor; claimed target removed after transfer; placeholder cleanup. If claimant has no profile, transfer target ownership directly.
2. **Keep claimed target as survivor and reassign claimant userId after deleting/archiving duplicate.** Requires temporary re-slug/archiving duplicate or unique conflict workarounds; more destructive to claimant's existing application data. Rejected.
3. **Reject claim if claimant has a profile.** Explicitly rejected by user (Radi should merge). Rejected.

### Self-edit surface

1. **Unified `/app/profile` with per-type panels (chosen).** One obvious place; preserves existing model page and adds photographer/brand panels; one route for claimants. Agencies stay at `/app/organisation`.
2. **Separate `/app/photographer` and `/app/brand` pages.** More routes/nav items; duplicates layout. Rejected.

## Deliverables

### Schema/migration

- Add `profileClaims`, `profileClaimDocuments` tables in appropriate schema module (platform/profiles) + export; generate migration `0007_*.sql`/snapshot/journal; verify only new tables/indexes.
- No changes to `agencyClaims`/`verificationDocuments` schema.

### Domain: claims/merge/self-edit

- New `lib/domain/profile-claims.ts` (server-only): target resolution/validation, claimant eligibility, create claim/list my claims/admin queue/detail, approve/reject transaction with lock/conflict checks, role grant mapping, merge helpers for model/photographer/brand/agency, reference moves, slug transfer, placeholder cleanup, audit/notify; admin operations wired into registry (`POST /profile-claims`? member `POST /claims` or `/profile-claims`, `POST /admin/profile-claims/:id/decide`, etc.; public API surface documented; existing operations unchanged).
- Extend `lib/domain/photographers.ts` and `lib/domain/brands.ts` with own-profile read/update/visibility ops and validation; reuse `ownFiles`/`uniqueSlug`/audit patterns. Ensure archived guards and visibility semantics.
- `lib/domain/models.ts`: ensure own model profile/visibility remains; no merge changes here except shared helpers if needed.
- Notifications/audit action labels for claim submitted/approved/rejected and profile ownership/merge; `messages/en` keys.
- Seed script update (`scripts/seed-velishe-staging.ts`) with `claimable: true` for seeded roster models; staging data update marks existing Velishe model profiles claimable and merges Radi when the claim is approved (or via same merge helper script if needed).

### UI

- Public summary profile pages (`components/directory/public-member-summary.tsx` or page props) + member detail pages show "Claim this profile" link when claimable and not archived; signed-out link goes to `/auth?next=<claim path>`, signed-in to `/app/claims/new?...`; hide for profiles the viewer already owns.
- `app/app/claims/new/page.tsx` claim form (target summary, statement textarea, files upload purpose `claim`, submit via OpForm/API) and `app/app/claims/page.tsx` claimant claims list/status/reason.
- `app/admin/claims/page.tsx` extended with profile claims tab/section or new `/admin/claims` sections: target link, claimant, statement, evidence file links, approve/reject with reason, conflict notice for own claims; preserve existing agency claims UI.
- `app/app/profile/page.tsx` extended with photographer and brand panels (edit + visibility + archived notice), model panel unchanged; member shell/nav link shown when any individual profile exists.
- Messages under `public`/`member`/`profile`/`admin`/`platform`/`notifications` as needed; accessibility/phone fit.

### Tests and verification

- Unit/integration: claim eligibility/target validation/duplicate pending; approve role grant mapping; ownership transfer when no profile; merge with existing model (reviews/relationships/campaigns moved, slug preserved on survivor, private DOB preference, duplicate/placeholder cleanup), photographer/brand merge/transfer, agency rep/claimed/verified/role; reject preserves profile; conflict/archived/ineligible/claimable false blocks; lock/idempotent decision; self-edit own profile update/visibility per type, ownership and archived guards, file validation.
- E2E: claimable public profile shows Claim CTA; sign-up/sign-in handoff to claim form; submit claim as member; admin sees and approves; member gains role and can edit `/app/profile` to add details; existing model `/app/profile` flow still works; photographer/brand edit panels work; archived/private/non-claimable have no claim CTA; Radi merge scenario verified in integration/e2e or staging data script.
- Run unit, integration, typecheck, build and affected Playwright suites (`admin-claims`/`admin-profiles`, `member`, `public-directory`, `member-directory`, `applications`, `auth`) on temporary migrated Postgres 0001–0007; never touch shared `mad_test`.
