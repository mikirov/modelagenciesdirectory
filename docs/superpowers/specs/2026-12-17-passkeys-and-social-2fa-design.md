# Passkeys and social 2FA policy — design

Date: 2026-12-17
Status: approved approach and user decisions, builder review complete, pending final design approval
Workstream: authentication

## Intent

Make sign-in more convenient without weakening account security:

1. An ordinary (non-staff) member who has TOTP two-factor enabled can still sign in with Google or Apple without an app-level TOTP challenge. Password sign-in still asks for the TOTP code. Staff and administrator accounts with TOTP enabled still cannot use social sign-in to skip the second step.
2. Add passkeys (WebAuthn) as a phishing-resistant sign-in option using `@better-auth/passkey` (matching the installed `better-auth@1.7.30`). Passkeys can sign in all account types, are managed in Settings → Security, and satisfy the mandatory two-factor requirement for staff on their own.

Email confirmation behaviour stays as it is: password accounts must confirm their email; Google/Apple are trusted for verified emails; new social accounts still require explicit terms acceptance.

## Why now

- The current `sessionAllowed` hook blocks every non-password route once TOTP is enabled, so a regular member who enabled two-factor can no longer use Google/Apple sign-in and receives `TWO_FACTOR_REQUIRED`.
- The content and admin tooling are secure but password-heavy; passkeys give staff and members a convenient, phishing-resistant second factor and sign-in method.
- Staff already need two-factor before opening administration (`requireStaff`), but only TOTP currently satisfies that; passkeys should count as strong two-factor.

## Goals

1. **Social 2FA policy:** `sessionAllowed(path, twoFactorEnabled, isStaff)` allows when TOTP is enabled:
   - always: password sign-in (`/sign-in/email`), TOTP/backup verification (`/two-factor/*`), password change (`/change-password`), passkey authentication completion (`/passkey/verify-authentication`);
   - for non-staff only: social sign-in session creation (`/sign-in/social` and OAuth callback paths under `/callback/`);
   - never (when TOTP is enabled): staff social sign-in, email verification auto-sign-in, email OTP, unknown paths.
   Password sign-in for a TOTP-enabled user still returns `twoFactorRedirect` and requires the code; social login for a non-staff TOTP-enabled user completes without a TOTP prompt; a staff TOTP-enabled user signing in with Google/Apple receives `TWO_FACTOR_REQUIRED` and no session.
2. **Passkey server support:** add `@better-auth/passkey@1.7.30`, server `passkey()` plugin, DB `passkeys` table + migration, and drizzle adapter mapping.
3. **Passkey sign-in:** `/auth` sign-in mode offers a "Sign in with a passkey" button that runs WebAuthn and navigates to the safe `next` destination on success (full page load); errors show friendly translated messages. Passkey verification is allowed even when TOTP is enabled (passkeys are strong authentication).
4. **Passkey management:** Settings → Security has a passkey panel for every signed-in account (including social-only accounts without a password): list registered passkeys with a readable label and creation date, add a passkey (device/browser WebAuthn prompt), and remove a passkey. Passkey management is allowed from any signed-in session (no fresh-session requirement); the authenticated session check remains. Removal requires an inline confirmation. A staff account without TOTP enabled cannot remove its last passkey (server-side and UI guard: turn on TOTP first); a staff account with TOTP enabled may remove passkeys. Errors are friendly.
5. **Staff requirement is session-authentication based:** admin access requires the *current session* to have completed a second factor — TOTP/backup code sign-in or passkey sign-in — not merely that a passkey exists on the account. A password-only session (even with a passkey registered or TOTP enabled) must not open `/admin`; staff are redirected to Security settings (`?required=1`) or get `two_factor_required` on admin APIs until they sign in with passkey or password+TOTP. Passkey sign-in works even when TOTP is enabled. The same session-strength rule propagates through `requireStaff`, `canStaff`, `authorizeStaff`, the last-super-admin invariant, admin API calls, and the admin user detail staff-waiting notice (which also reflects registered passkeys as a way to get a strong session).
6. **Tests:** unit matrix for `sessionAllowed` and staff passkey helper; integration for social login policy (ordinary vs staff with TOTP), passkey sign-in/registration with virtual authenticator where possible, passkey storage; e2e for passkey sign-in and management; existing password/TOTP/social tests updated.

## Non-goals

- Changing email confirmation, magic links, OAuth provider configuration, session lifetime/rotation, password rules, or terms acceptance.
- A post-OAuth TOTP challenge for ordinary members; they can sign in with Google/Apple directly (chosen policy).
- Passkey-first sign-up without an existing account, cross-device QR hints, conditional UI/email autofill, passkey attestation policies, or renaming passkeys (add/list/remove are in scope; renaming may be left for later).
- Recovering a lost passkey through an automated flow; users keep their password or social sign-in as fallback.
- Admin-side passkey management or auditing passkey registration/deletion beyond normal auth logs (optional audit hook is not required).
- Changing TOTP enrollment requiring a password (social-only accounts can use passkeys; keep existing copy where relevant).

## Anti-goals

- Allowing a staff/admin account with TOTP enabled to sign in with Google/Apple and skip TOTP.
- Letting a passkey belonging to one account satisfy another account's sign-in or staff requirement.
- Trusting client-supplied user IDs in passkey registration; registration requires the authenticated session.
- Losing the existing `next` sanitization, 2FA redirect, backup-code flow, email verification, or social terms gate.
- Storing passkey private keys or exposing passkey rows publicly; only the list endpoint for the authenticated user (via Better Auth) is used.
- Making passkeys mandatory or hiding password/social fallback.

## Constraints

- **Packages:** `@better-auth/passkey@1.7.30` with `passkey` from `@better-auth/passkey` (server) and `passkeyClient` from `@better-auth/passkey/client`; no unrelated dependency upgrades.
- **Schema:** add `passkeys` table in `lib/db/schema/accounts.ts` with the plugin fields: `id` text PK, `name` text nullable, `publicKey` text not null, `userId` text not null references users(id) on delete cascade, `credentialID` text not null, `counter` integer not null, `deviceType` text not null, `backedUp` boolean not null, `transports` text nullable, `createdAt` timestamp default now, `aaguid` text nullable; indexes on `userId` and `credentialID` (unique on credentialID is safe); generate migration with `bun run db:generate` and verify it only adds the passkey table/constraints. Map `passkey: schema.passkeys` in the Better Auth drizzle adapter.
- **Plugin config:** `passkey({ rpName: "MAD.", rpID: new URL(siteUrl()).hostname })` (default origin from baseURL), alongside existing `twoFactor` and `nextCookies` plugins; WebAuthn works on localhost without HTTPS and on HTTPS staging/production.
- **Session hook:** query `staff_roles` presence for the session user in `session.create.before` and pass `isStaff` into `sessionAllowed`; keep API error code `TWO_FACTOR_REQUIRED`, update its user-facing copy to mention password/code or passkey. Session creation paths must be verified against Better Auth's actual `ctx.path` for id-token social sign-in (`/sign-in/social`) and redirect callbacks (`/callback/<provider>`).
- **Session strength tracking:** add `secondFactorVerifiedAt` timestamp (nullable) to the `sessions` table and migration. In a session-creation after hook, set it to now only when the session's `ctx.path` is a strong second-factor path (`/two-factor/verify-totp`, `/two-factor/verify-backup-code`, `/passkey/verify-authentication`); password sign-in without TOTP combination, social login (including ordinary-member social with TOTP enabled), email verification auto-sign-in and passkey registration do not set it. Read session strength in `getActor` and API `dispatch` (query the session row by id if Better Auth's returned session omits the custom column) and pass `{ secondFactorVerified }` into `loadActor`.
- **Actor and staff gates:** extend `Actor` with `secondFactorVerified: boolean` (default false for unattended `loadActor` calls/tests; test helpers explicitly simulate verified sessions where needed). `canStaff`/`authorizeStaff` require `secondFactorVerified` (not merely `twoFactorEnabled`); `requireStaff` redirects to `/app/settings/security?required=1` unless `secondFactorVerified` and the staff role is valid. `requireSuperAdminBesides` in `lib/domain/people.ts` treats another super admin as able to administer if not suspended and (`twoFactorEnabled` or has at least one passkey). Admin user detail and security `?required=1` copy explain signing in with a passkey or enabling TOTP and update the staff-waiting notice using passkey count.
- **Last-passkey guard:** a staff account without TOTP enabled cannot delete its last passkey; enforce server-side on `/passkey/delete-passkey` (Better Auth hook or thin authenticated wrapper) and in the UI. No fresh-session requirement applies to passkey management.
- **Passkey endpoints:** plugin requires authenticated session for registration (default `requireSession: true`); sign-in ends with `/passkey/verify-authentication` creating a session; list is `GET /passkey/list-user-passkeys`, delete is `POST /passkey/delete-passkey`, update is `POST /passkey/update-passkey` (not required in UI). Add rate-limit custom rule for `/passkey/verify-authentication` if appropriate (e.g. 20 per 5 minutes) without weakening existing limits.
- **Client:** create one auth client module (e.g. `lib/auth/client.ts`) with `createAuthClient({ plugins: [passkeyClient()] })`, used only in `"use client"` components; existing `useAuthCall` remains for simple fetch actions. Passkey button uses `authClient.signIn.passkey({ autoFill: false })`; management uses `authClient.passkey.addPasskey({ name? })` and list/delete via `authClient` or `useAuthCall` against `/api/auth/passkey/*`.
- **Staff guard:** `requireStaff` and staff permission checks depend on `secondFactorVerified` from the current session; a registered passkey only helps staff obtain a strong session by signing in with it. Staff with neither TOTP nor passkey can still reach Security settings to enrol one, but admin pages/APIs remain blocked until a strong session is established. Admin user detail staff-waiting notice uses `twoFactorEnabled || passkeyCount > 0`.
- **Copy/tests:** translations in `messages/en/auth.ts` (passkey labels/errors, updated `TWO_FACTOR_REQUIRED`, passkey panel strings) and `messages/en/app.ts` if staff-required copy needs changing; error codes mapped to friendly text; e2e WebAuthn tests use Chromium CDP virtual authenticator (`WebAuthn.enable`, `WebAuthn.addVirtualAuthenticator`) and skip gracefully when unavailable.
- **Environment:** local/staging/prod origins: `rpID` and `origin` derive from `siteUrl()`; tests use localhost; no changes to `.env` or external provider consoles.

## Approaches considered

### 2FA policy for social sign-in

1. **Allow social session creation for non-staff TOTP users; keep staff strict (chosen).** Small path-based change in `sessionAllowed` plus a staff-role lookup; no pending-session state. Matches the confirmed decision: ordinary members get convenient Google/Apple sign-in; staff cannot bypass TOTP with social.
2. **Post-OAuth TOTP challenge for everyone.** Requires a pending pre-session state/flow between OAuth callback and full session, plus UI; stronger but more complex and explicitly not required for ordinary members. Rejected.
3. **Keep current block for all 2FA users.** No code change for policy but contradicts the decision to avoid blocking social for ordinary members. Rejected.

### Passkeys

1. **`@better-auth/passkey` plugin + Better Auth client (chosen).** Native fit with the installed Better Auth version, handles WebAuthn registration/authentication/challenges, one plugin and one table; client helper handles browser WebAuthn. Requires adding a dependency and migration, but avoids custom security-critical code.
2. **Hand-written WebAuthn endpoints using `@simplewebauthn/server` directly.** More control but reimplements challenge storage, verification, session creation, counter updates and browser glue; higher security risk. Rejected.
3. **External identity provider/passkey broker only.** Adds vendor dependency and cannot serve as local app-level second factor. Rejected.

### Staff passkey requirement

1. **Passkey satisfies staff 2FA when it authenticated the current session (chosen).** Passkeys are phishing-resistant multi-factor credentials; staff can use TOTP or a passkey to create a strong session, and passkey sign-in works even when TOTP is enabled. Registration alone does not make a password-only session strong. Requires a small session-strength column and propagation through Actor staff checks.
2. **Presence-only passkey satisfaction.** Simpler, but a staff account with a passkey could sign in with only a password and open admin, defeating mandatory 2FA. Rejected.
3. **Require TOTP in addition to passkey.** More ceremony and conflicts with using passkeys as a convenient strong login. Rejected; TOTP remains available as a second passkey-independent factor.

## Deliverables

### Schema, dependency and server wiring

- `package.json`/`bun.lock`: add `@better-auth/passkey@1.7.30`.
- `lib/db/schema/accounts.ts`: add `passkeys` table as specified; export via existing index; generate migration `drizzle/0005_*.sql` and metadata via `bun run db:generate`; inspect/commit migration.
- `lib/auth/server.ts`: import `passkey` plugin; map `passkey: schema.passkeys` in adapter; add plugin to `plugins` with `rpName`/`rpID`; update session-creation hook to query staff role existence and call new `sessionAllowed` signature; keep `TWO_FACTOR_REQUIRED` code, update message copy.
- `lib/auth/social.ts`: update `sessionAllowed` to the exact matrix in Goals/Constraints (export for tests); keep `TWO_FACTOR_SAFE` password/TOTP/change-password paths, add passkey verify path, and allow social paths only for non-staff TOTP users. Add helper for staff check if appropriate.
- `lib/auth/staff.ts`: update `requireStaff` to require `actor.secondFactorVerified`; remove the TOTP-enabled presence check; keep missing-staff behavior.
- `lib/permissions/check.ts`, `lib/permissions/load-actor.ts`, `lib/auth/session.ts`, `lib/api/dispatch.ts`: add `secondFactorVerified`/`sessionFresh` to Actor; pass session flags from `getActor` and dispatch; update `canStaff`/`authorizeStaff` to require `secondFactorVerified`; update `Actor` test helpers and integration auth context accordingly.
- `lib/domain/people.ts` / `app/admin/users/[id]/page.tsx`: expose passkey count/status for staff details and use passkeys in the staff-waiting condition; update `requireSuperAdminBesides` to require another super admin with TOTP enabled or a passkey; add admin copy where needed.
- `lib/db/schema/accounts.ts`: add `secondFactorVerifiedAt` to sessions table alongside passkeys; generate one migration covering both.

### Client and UI

- `lib/auth/client.ts` (client-side): create Better Auth client with `passkeyClient()`.
- `components/auth/passkey-sign-in.tsx` (client): button "Sign in with a passkey", busy/error states, calls `authClient.signIn.passkey({ autoFill: false })`, navigates with full load to the provided safe `next` on success, maps passkey errors.
- `app/(auth)/auth/page.tsx`: in sign-in mode, render the passkey button (e.g. below social buttons or between social and email form) with `next` passed from server; keep mode switching, notices, and existing forms intact.
- `components/auth/passkey-panel.tsx` (client): Settings → Security panel listing passkeys (`GET` list via authenticated call/client), add button (`addPasskey`, optional simple name input or auto-label), remove button with inline confirmation (`delete-passkey`), empty state, error/notice handling, and last-passkey removal guard for staff without TOTP; renders for all signed-in users including social-only accounts and works from any signed-in session.
- `app/app/settings/security/page.tsx`: render the passkey panel (for all accounts) alongside existing TOTP/password/sessions panels; ensure social-only users can add/passkey sign in; update `social.needsPassword` copy if useful to mention passkeys.
- `messages/en/auth.ts` (+ `messages/en/app.ts` if needed): passkey button/panel labels, error messages for known passkey codes (`AUTH_CANCELLED`, `REGISTRATION_CANCELLED`, `PASSKEY_NOT_FOUND`, `PREVIOUSLY_REGISTERED`, `FAILED_TO_VERIFY_REGISTRATION`, `AUTHENTICATION_FAILED`, `UNKNOWN_ERROR` etc.), updated `TWO_FACTOR_REQUIRED` message, staff-required copy.

### Tests and verification

- Unit: `tests/unit`/integration for `sessionAllowed` full matrix (TOTP off; TOTP on non-staff password/social/passkey/verify-email/email-otp; TOTP on staff social blocked/passkey allowed), Actor/session strength staff gates (password-only session with passkey/TOTP is denied admin; TOTP/passkey-authenticated session allowed), staff last-admin invariant, admin staff-waiting logic; last-passkey guard helpers if extracted.
- Integration (`tests/integration/social.test.ts`, new passkey tests): ordinary user with TOTP + Google succeeds and creates session (session marked not second-factor-verified); staff with TOTP + Google returns `TWO_FACTOR_REQUIRED` and no session; password login still returns `twoFactorRedirect`; TOTP verify and passkey authentication sessions get `secondFactorVerifiedAt`; staff admin API with strong vs weak session; passkey register/list/delete/sign-in via plugin endpoints where feasible (or unit-test plugin config/schema + e2e virtual authenticator); management works from any authenticated session (old session still allowed); staff last-passkey removal without TOTP is blocked; passkey row cascade on user deletion; TOTP enable sign-out behavior preserved; seed/test `loadActor` auth flags updated.
- E2E: Playwright Chromium virtual authenticator to register a passkey from Settings → Security, see it listed, sign out, sign in with passkey from `/auth` with `next`, remove passkey; staff cannot open admin with a password-only session despite a registered passkey; verify password + TOTP flow still works; verify non-staff TOTP user can sign in with Google/Apple policy via integration; staff with TOTP still cannot use social. Existing auth tests updated where `sessionAllowed`/TOTP/Actor expectations change. Run unit, integration, typecheck, build, focused Playwright on a temporary migrated Postgres; never touch shared `mad_test`.
