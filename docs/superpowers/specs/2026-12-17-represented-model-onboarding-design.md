# Represented-model onboarding agency selector and invite link — design

Date: 2026-12-17
Status: approved approach (user confirmed), pending builder check and planning

## Intent

A person applying as a represented model should choose the agency that represents them from any listed, non-archived agency in the directory, or, if the agency is not listed, enter its public details during onboarding and generate an invite link for that agency to claim its listing. Proof of representation is still required and reviewed. On approval the model profile is linked to the agency and a verified representation relationship is created so the model has representation rights.

This builds on the existing represented-model application flow (`proofFiles`/`identityFiles`, `representedSince`) and the generic `profile_claims`/admin claims flow added by the profile claims feature.

## Goals

1. **Application agency choice (`represented_model` form):**
   - Replace free-text `motherAgencyName`/`motherAgencyCountry` for new submissions with `motherAgencySource` (`existing` | `new`).
   - Existing: `motherAgencyId` (UUID/listing id) chosen from all listed, non-archived agencies (any kind; searchable/selectable); server validates it exists, `listed = true`, `archivedAt = null`; store `motherAgencyId` in answers (plus a display snapshot name/country for detail pages).
   - New: `newAgencyName` (required), `newAgencyKind` (`local` | `mother`), `newAgencyCountry` (required), `newAgencyCity` (required), `newAgencyWebsite` (optional URL), `newAgencyInstagram` (optional URL), `newAgencyLogo` (optional image). Server validates fields/logo file ownership; `proofFiles` and `identityFiles` remain required.
   - Draft saving keeps known answer keys; old drafts/legacy answers with `motherAgencyName`/`motherAgencyCountry` remain readable/displayable; new submissions via UI require a source. Server accepts a legacy-only payload (name+country without source) for API compatibility and continues to approve it without a linked agency id; new submissions with a source validate it strictly. Existing represented-model tests using legacy fields keep passing.
2. **New agency listing on application submission:**
   - On final submission (not draft) with `motherAgencySource = new`: create an unclaimed agency profile in the same submission transaction (reuse existing unclaimed listing if resubmitting/rejected draft already created one and it is still unclaimed/unarchived): unique slug, name, kind, country, city, website/Instagram, logo file, `listed = true`, `claimedAt = null`, `businessVerifiedAt = null`, `claimable = true`, no representatives; store `createdAgencyId` in answers. Public agency details exist immediately; the listing is claimable via invite.
   - On application rejection, if the created agency is still unclaimed, has no active representatives/claims, archive it so rejected details do not remain listed; if it has been claimed or has active claims, leave it untouched.
   - On withdrawal (member or guardian) or guardian decline: same cleanup archives the unclaimed created agency (if no reps/active claims) and invalidates its invite. On resubmission after `info_requested`/`rejected`: if source remains `new` and the previously created agency is still unclaimed/unarchived, reuse it and update its fields in place; if source switches to `existing` or the old agency is no longer reusable (archived/claimed/active claims), archive the old unclaimed agency/invalidate invite and create/use the new selection. If status is `awaiting_guardian`, no agency is created yet; creation happens when the application transitions to `submitted` (after guardian consent for minors).
3. **Agency invite links:**
   - New `agency_invites` table (migration 0008) linked one-per application: `id` uuid PK, `applicationId` uuid unique FK applications, `agencyId` uuid FK agencyProfiles, `tokenHash` text unique not null, `expiresAt` timestamptz not null, `usedAt` timestamptz, `usedBy` text FK users, `createdAt` default now. Also add nullable `position` text to `profile_claims` (migration 0008) so invite/agency claims carry representative position.
   - Token: random 32-byte base64url, stored SHA-256 hash only; expiry 30 days; single-use (marked used on invite claim submission). The plaintext link is returned only when generated from the owner's application page; never stored/logged in plaintext.
   - **Invite-only gating:** an application-created agency with an `agency_invites` row is claimable only through its invite token; generic public Claim CTA and `POST /claims` must treat it as not generically claimable (admin-created claimable agencies without invites remain generic-claimable). Invite claim submission bypasses generic eligibility only by validating the token and agency state.
   - Owner-only `POST /applications/:id/agency-invite` (or equivalent registered own-application operation): requires signed-in applicant who owns the represented-model application with application-created agency (`createdAgencyId`) that is unclaimed/not archived, application status in `submitted|under_review|info_requested|approved`, and no pending generic profile claim on the agency; upserts the invite for the application, invalidating the previous token, and returns `{ url: siteUrl() + "/agency-invite/" + token, expiresAt }`; audit. Regenerating creates a fresh token/expiry and clears used state. `/app/application` shows a “Generate invite link” button for an eligible submitted represented-model application with a new agency, displays the returned link with copyable text, and explains it can be regenerated. If already claimed/archived or a claim is pending, show unavailable/status; after a rejected invite claim the owner may generate a fresh link.
   - Public `/agency-invite/[token]`: hashes token to look up invite; invalid/expired/used/archived/claimed agency shows an unavailable state (no form). Signed-out visitors see an explanation + sign-in/sign-up CTA with `next=/agency-invite/<token>`; signed-in verified/non-suspended users see the agency summary and claim form: `position` (required text 80), `statement` (required 20–1500), evidence files (required, purpose `claim`). Submission (`POST /agency-invites/:token/claim` auth user) in a transaction validates token/user/agency, rejects the inviting applicant claiming their own created agency's invite (`wrong_state`), creates a generic `profile_claims` row targetType `agency`, targetId agencyId, with position/statement/documents and marks invite used by user; rejects duplicate pending claim/target and claimed/archived states; audit/notify staff handling; returns claim id. Claimant must not already represent/own the agency; verification/suspension checks mirror claim submission.
   - Admin review uses existing `/admin/claims` Profile claims queue (generic `profile_claims`), showing position if present; approval uses existing agency approval flow (grants `local_agency`/`mother_agency` by kind, adds representative with position, sets claimed/verified/claimable false, rejects competing pending claims, audits/notifies); claimant gains agency self-edit via `/app/organisation`.
4. **Model application approval:**
   - Resolve mother agency id: `motherAgencyId` (existing) or `createdAgencyId` (new); validate agency exists, listed, not archived (reject approval `wrong_state` if archived/missing). Set `model_profiles.motherAgencyId` to that agency.
   - Ensure the model profile is `represented_model` role (existing approval grants it) and create/ensure exactly one verified, unarchived representation relationship for the new user to that agency: use existing relationship constraints; if an active pending/info_requested/awaiting_guardian relationship for same user+target exists, transition it to verified with `startedOn = representedSince` and staff decision metadata; if none, insert verified `professionalRelationships` (role `represented_model`, targetAgencyId agency, status verified, startedOn representedSince, decidedBy staff, decidedAt now); if already verified, keep/ensure mother agency. Audit as staff; notify existing application approval behavior unchanged.
   - This gives the model representation rights (e.g., reviewing an agency) once the application is approved; proof of representation has been checked by the reviewer.
5. **Existing behavior preserved:** freelance-model and other application flows unchanged; legacy represented-model answers/approval continue to work (no resolved agency id → leave motherAgencyId null, still grant represented_model role); existing admin claims/agency claims remains; profile claims merge/claim flow untouched except optional position and invite source.

## Non-goals

- Automatically approving an agency invitation claim without staff review; agency claims from invites still go through `/admin/claims` review.
- Auto-creating an invite email to the agency; the model shares the link.
- Multiple active invite tokens per application (generating a new link replaces the old one).
- Changing how users search/browse agencies requiring new public directory features; existing listed agencies are selectable via a searchable/select-based control.
- Changing membership/pricing/role products; agency kind determines local/mother role as existing.
- Editing legacy submitted represented-model applications to newly require ids; only new submissions enforce the new fields.

## Anti-goals

- Creating duplicate public agencies on repeated draft submissions/re-renders or allowing invite links to be reused after claim submission.
- Letting an invite token/claim create a representative or grant an agency role without staff approval.
- Letting a represented-model approval succeed when the selected/created agency is archived/missing.
- Exposing raw invite tokens in the database or accepting expired/used tokens.
- Breaking existing represented-model applications, proof requirements, guardian minor flows, or generic claims/agency claims behavior.
- Leaving a rejected application's unclaimed new agency publicly listed if nobody claimed it.

## Constraints

- **Migration 0008:** `agency_invites` table + unique application_id/token_hash + indexes; `ALTER TABLE profile_claims ADD COLUMN position text` nullable. No destructive changes; generate snapshot/journal.
- **Invite token:** 32 random bytes base64url; SHA-256 hash stored; 30-day expiry; single use; token lookup by hash; compare token/expiry/used; no plaintext storage; returned URL built with `siteUrl()`.
- **Application form/schema:** `APPLICATION_SCHEMAS.represented_model` new fields; URL validation via existing `f.optionalUrl`/`f.url`; country via `f.country`/launch settings; logo via existing file helpers (purpose `logo` or existing agency logo purpose); old answers tolerated; required proofFiles/identityFiles/representedSince unchanged; drafts store known keys.
- **Submission atomicity:** new agency creation + answers update + (optional) invite row in transaction; validate fields/agency before write; slug uniqueness via `uniqueSlug`; `createdAgencyId` stored in answers; reject/resubmit reuse unclaimed created agency or create new if archived; rejection cleanup archive unclaimed created agency when no active claims/reps.
- **Invite claim:** uses generic `profile_claims` targetType `agency` + `profile_claim_documents` evidence purpose `claim`; add optional `position` to claim DTO/UI; `agencyRepresentatives.position` set from claim on approval; generic claim approval remains transactional with locks/audit/notification and permission staff `claims`; validate claimant verified/not suspended/not own/agency unclaimed/unarchived; invite used atomically with claim create; admin page displays position.
- **Application approval relation:** use existing professional relationship constants/direction/duplicate conventions; create verified relationship without sending member notifications conflicting with existing; audit staff; `representedSince` -> startedOn; missing/invalid agency fails `wrong_state`/`not_found`.
- **UI:** dynamic existing-agency selector options loaded server-side for represented-model form; conditional new fields via existing form showWhen or equivalent; `/app/application` invite generate/display button for owner; `/agency-invite/[token]` public page + claim form + unavailable/expired/used states; auth handoff uses existing `/auth?next=`; messages under `applications`, `public`/`invite`, `member`, `admin`/`platform`/notifications as needed; accessibility/phone.
- **Files:** preserve existing file purpose usage (`claim` evidence, logo); no raw paths; validate ownership.
- **Tests/verification:** temp migrated Postgres 0001–0008; never touch shared `mad_test`; unit/integration/e2e/typecheck/lint/build; English copy; comments only non-obvious.

## Approaches considered

### Agency invite table vs storing invite on applications

1. **`agency_invites` table keyed by application (chosen).** Clean one-per-application lifecycle, hash/expiry/used fields, regenerate invalidates old token, FK to agency; no JSON blob secrets or schema churn on applications.
2. **Add invite columns to `applications` (tokenHash, expiresAt, usedAt).** Tighter coupling and less normalized; older application rows get many null columns; column sprawl. Rejected.
3. **Reuse `profile_claims` as invite storage.** Mixes invite token lifecycle with claim decisions; claim can be rejected and invite regenerated; no clean token rotation. Rejected.

### Invite claim review

1. **Reuse generic `profile_claims` + `/admin/claims` (chosen).** Already supports agency target approval, role grant, representative/claimed/verified, pending-claim uniqueness, audit/notifications, evidence files; just add optional position and invite submission path.
2. **Reuse legacy `agency_claims`.** Requires extending legacy approval to grant roles for new accounts and its existing UI; generic queue already has agency handling and pending cross-rejection. Rejected.
3. **Auto-claim on invite token acceptance.** Bypasses staff review and business verification. Rejected.

### New agency listing timing

1. **Create on final submit, invite generated from application page (chosen).** Draft saves don't pollute directory; model sees the listing/invite once submitted; rejected unclaimed listings archived. Plaintext token shown only when generated.
2. **Create on draft save.** Draft spam/public pollution; rejected/abandoned drafts leave listings. Rejected.
3. **Create only on application approval.** No public details/invite link during onboarding; contradicts requested flow. Rejected.

## Deliverables

### Migration/schema
- Add `agencyInvites` schema/export + migration 0008; add optional `position` to `profileClaims`; snapshot tests.

### Domain
- `lib/domain/applications.ts`: represented_model schema/validation for existing/new choices, new agency creation on submit (atomic, idempotent reuse), rejection cleanup for unclaimed created agency, approval linking `motherAgencyId` and ensuring verified representation relationship; legacy answer compatibility; file validation/ownership.
- Invite domain (new module or `lib/domain/agency-invites.ts`): token generation/hash/expiry/regeneration for owner application, lookup/validation, invite claim submission creating generic profile claim + documents + position + consuming invite, status helpers; ops registered in `lib/api/registry.ts` (`POST /applications/:id/agency-invite`, `POST /agency-invites/:token/claim`; DTOs).
- `lib/domain/profile-claims.ts`: accept/persist/return position; use position on agency representative insertion; admin detail/queue DTO includes position.
- Audit/notification labels/messages.

### UI
- Represented-model application form (`components/applications/...`/`lib/forms/application-fields.ts` or current form renderer): existing agency selector populated with listed agencies; new agency conditional fields incl. logo; validation/error display; old answers fallback.
- `/app/application`/application detail status: for submitted represented-model application with created agency, invite link generator button, display/copy result, unavailable state when claimed/archived.
- Public `/agency-invite/[token]` page: invalid/expired/used/claimed/archived states; signed-out auth handoff `/auth?next=...`; signed-in invite claim form (position, statement, evidence files purpose `claim`); submit success/status; messages.
- Admin `/admin/claims`: show position for profile claims (agency invite/claim); approval uses existing actions; expose claimant link/status as before; messages.
- Update application status/review/admin pages to display selected/created agency (from answers; not raw ids).

### Tests and verification
- Integration: migration/schema constraints (invite unique application/token, position column); represented-model submit existing agency validation (listed/non-archived only) and new agency creation (fields, slug, claimable/listed/unclaimed, no reps, createdAgencyId; reuse/archive on resubmit/reject); approval sets motherAgencyId + verified representation relationship and fails archived/missing; old answer compatibility; invite generate owner-only/auth/validation/regenerate invalidates old/expiry/used; invite claim submission validations/evidence/position/duplicate/own/claimed/archived/expired/used; approval grants agency role, rep position, claimed/verified/claimable false, audit/notify; e2e represented-model existing selection and new agency details + invite link generation display + public invite page auth handoff/claim submit + admin approval + claimant agency self-edit; legacy represented-model application test preserved.
- Run affected unit/integration/e2e/typecheck/lint/build on temp migrated Postgres 0001–0008; never touch shared `mad_test`.
