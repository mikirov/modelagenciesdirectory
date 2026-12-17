# Passkeys and Social 2FA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let ordinary members with TOTP enabled still sign in with Google/Apple, keep staff/admin 2FA strict via session authentication strength (TOTP or passkey), and add passkey sign-in and management using `@better-auth/passkey`.

**Architecture:** Add the `@better-auth/passkey` plugin and a `passkeys` table plus a `sessions.second_factor_verified_at` timestamp. Session creation records whether the session completed a strong second factor (TOTP/backup code/passkey); `Actor` carries `secondFactorVerified` through all staff gates. `/auth` gets a passkey sign-in button, and Settings → Security gets a passkey management panel with a last-passkey guard for staff without TOTP. Passkey management is allowed from any authenticated session.

**Tech Stack:** Next.js 16 App Router, Better Auth 1.7.30 + `@better-auth/passkey@1.7.30`, Drizzle/Postgres, next-intl, Playwright (Chromium CDP virtual authenticator), Bun tests.

**Spec:** `docs/superpowers/specs/2026-12-17-passkeys-and-social-2fa-design.md`

## Global Constraints

- `@better-auth/passkey@1.7.30` only; no unrelated dependency upgrades.
- `passkeys` schema fields: `id` text PK, `name` text nullable, `publicKey` text not null, `userId` text not null FK users on delete cascade, `credentialID` text not null, `counter` integer not null, `deviceType` text not null, `backedUp` boolean not null, `transports` text nullable, `createdAt` timestamp default now, `aaguid` text nullable; indexes on userId + credentialID (unique credentialID). Map `passkey: schema.passkeys` in the Better Auth drizzle adapter.
- Passkey plugin: `passkey({ rpName: "MAD.", rpID: new URL(siteUrl()).hostname })` alongside existing `twoFactor` and `nextCookies` plugins; origin defaults from baseURL.
- `sessionAllowed(path, twoFactorEnabled, isStaff = false)` when TOTP is enabled:
  - always true: `/sign-in/email`, `/two-factor/*`, `/change-password`, `/passkey/verify-authentication`;
  - additionally true for non-staff only: `/sign-in/social` and `/callback/*`;
  - false for staff social paths, `/verify-email`, `/sign-in/email-otp`, unknown paths.
  When TOTP is disabled always true.
- `createsStrongSession(path)`: true only for `/two-factor/verify-totp`, `/two-factor/verify-backup-code`, `/passkey/verify-authentication`; session creation hook sets `sessions.secondFactorVerifiedAt` only for these paths. Ordinary-member social sessions with TOTP enabled do not set it.
- `Actor` gains `secondFactorVerified: boolean` (default false). `canStaff` and `authorizeStaff` require `secondFactorVerified` (not merely `twoFactorEnabled`); `requireStaff` redirects `/app/settings/security?required=1` unless `secondFactorVerified`; `requireSuperAdminBesides` requires another super admin who is not suspended and has TOTP enabled or at least one passkey. Admin user detail staff-waiting notice treats TOTP or passkey count > 0 as able to obtain a strong session.
- Staff account with TOTP disabled cannot delete its last passkey (server-side + UI); staff with TOTP enabled may. Passkey management (list/add/delete) works from any authenticated session — no fresh-session requirement.
- Passkey client module uses `createAuthClient({ plugins: [passkeyClient()] })` in client components. Passkey sign-in uses `authClient.signIn.passkey({ autoFill: false })` and navigates to the safe `next` with a full page load. Passkey management uses `authClient.passkey.addPasskey`, list via authenticated `GET /api/auth/passkey/list-user-passkeys`, delete via guarded app route calling Better Auth delete.
- Passkey error codes (`AUTH_CANCELLED`, `REGISTRATION_CANCELLED`, `PASSKEY_NOT_FOUND`, `PREVIOUSLY_REGISTERED`, `FAILED_TO_VERIFY_REGISTRATION`, `AUTHENTICATION_FAILED`, `UNKNOWN_ERROR`) map to friendly English copy in `messages/en/auth.ts`; `TWO_FACTOR_REQUIRED` copy mentions password/code or passkey.
- No changes to email confirmation, social terms acceptance, OAuth provider config, password rules, session lifetime, or `next` sanitization. English only. Code comments only when genuinely non-obvious.
- Local e2e/integration require a temporary migrated Postgres (`TEST_DATABASE_URL`/`E2E_DATABASE_URL` with database name containing `test`); never modify shared `mad_test`. Existing pre-known local test caveats from prior work apply.

## Review Focus

- A password-only session must not open admin even when the user has a passkey registered or `twoFactorEnabled` true; TOTP- or passkey-authenticated session must. Pinned by Task 2 unit/integration tests.
- Ordinary-member TOTP + Google/Apple succeeds without TOTP prompt; staff TOTP + social still fails with `TWO_FACTOR_REQUIRED`; password sign-in still requires TOTP. Pinned in Task 2 integration tests.
- Passkey authentication sets `secondFactorVerifiedAt`; social login, email verification auto-sign-in and password-only login do not. Pinned in Task 2 integration tests.
- Staff without TOTP cannot delete their last passkey (server and UI); passkey management works from old/any authenticated session. Pinned in Task 3/4 tests.
- Passkey sign-in preserves `next` and handles cancel/error; virtual authenticator tests cover register → sign out → passkey sign-in → remove. Pinned in Task 4 e2e.

---

### Task 1: Passkey dependency, schema, migration and plugin wiring

**Files:**
- Modify: `package.json`, `bun.lock`
- Modify: `lib/db/schema/accounts.ts`
- Create: `drizzle/0005_*.sql` + `drizzle/meta/0005_snapshot.json` (generated)
- Modify: `lib/auth/server.ts`
- Test: `tests/integration/passkeys.test.ts` (new)

**Interfaces:**
- Produces: `schema.passkeys` Drizzle table with plugin fields; `sessions.secondFactorVerifiedAt` nullable timestamp; passkey plugin active on `getAuth()` with drizzle schema mapping `passkey: schema.passkeys`.

- [ ] **Step 1: Add dependency and failing schema test**

Run `bun add @better-auth/passkey@1.7.30`. Create `tests/integration/passkeys.test.ts` using `tests/integration/setup.ts` (`db`, `makeUser`, `reset`): after `reset()`, insert a user, insert `schema.passkeys` row with all required fields, assert it reads back; delete the user and assert the passkey row is gone (cascade). Import `schema` and `eq`. Run it before schema change and confirm failure (table/type absent).

- [ ] **Step 2: Add schema and generate migration**

Add `secondFactorVerifiedAt: at("second_factor_verified_at")` to `sessions`. Add `passkeys = pgTable("passkeys", ...)` in `lib/db/schema/accounts.ts` with the Global Constraints fields and indexes (`index("passkeys_user_idx").on(t.userId)`, `unique("passkeys_credential_unique").on(t.credentialID)`). Run `bun run db:generate`; inspect generated SQL/meta to confirm only passkeys table + sessions column are added.

- [ ] **Step 3: Wire server plugin and adapter**

In `lib/auth/server.ts`: import `passkey` from `@better-auth/passkey`; add `passkey: schema.passkeys` to the drizzle adapter schema; add `passkey({ rpName: "MAD.", rpID: new URL(siteUrl()).hostname })` to `plugins` alongside `twoFactor` and `nextCookies`. Ensure existing auth config unchanged.

- [ ] **Step 4: Run focused test/typecheck**

Run `bun test tests/integration/passkeys.test.ts` on a temporary migrated Postgres and `bun run typecheck`; expected PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json bun.lock lib/db/schema/accounts.ts drizzle/0005_*.sql drizzle/meta/0005_snapshot.json lib/auth/server.ts tests/integration/passkeys.test.ts
git commit -m "feat: add passkey plugin schema and migration"
```

---

### Task 2: Social 2FA policy, session strength and staff gates

**Files:**
- Modify: `lib/auth/social.ts`, `lib/auth/server.ts`, `lib/permissions/check.ts`, `lib/permissions/load-actor.ts`, `lib/auth/session.ts`, `lib/auth/staff.ts`, `lib/api/dispatch.ts`
- Modify: `lib/domain/people.ts`, `app/admin/users/[id]/page.tsx`, `app/app/settings/security/page.tsx`, `scripts/seed-velishe-staging.ts` (loadActor callers)
- Modify: `messages/en/auth.ts`, `messages/en/app.ts`
- Test: `tests/unit/helpers.ts`, `tests/unit/permissions.test.ts`, `tests/integration/setup.ts`, `tests/integration/social.test.ts`, `tests/integration/administration.test.ts`

**Interfaces:**
- Consumes: `schema.staffRoles`, `schema.sessions.secondFactorVerifiedAt`, `schema.passkeys`.
- Produces: `sessionAllowed(path, twoFactorEnabled, isStaff = false): boolean`; `createsStrongSession(path: string | undefined): boolean`; `Actor.secondFactorVerified`; `loadActor(db, userId, settings, auth?: { secondFactorVerified?: boolean })`; `sessionSecondFactorVerified(db, sessionId): Promise<boolean>` exported from `lib/auth/session.ts`; `personDetail` adds `passkeyCount: number`.

- [ ] **Step 1: Update/write failing tests**

Unit/integration tests:
- `social.test.ts` replace `sessionAllowed` expectations with matrix from Global Constraints and add `createsStrongSession` tests. Update the integration tests: ordinary user with TOTP enabled + Google succeeds and creates session with `secondFactorVerifiedAt = null`; staff/admin with TOTP + Google still returns `TWO_FACTOR_REQUIRED` and no session; TOTP verify creates session with `secondFactorVerifiedAt` set; password sign-in still returns `twoFactorRedirect` when TOTP enabled.
- `permissions.test.ts`: `Actor` helper default `secondFactorVerified: false`; update staff tests to set `secondFactorVerified: true`; add cases: staff with `twoFactorEnabled: true` but `secondFactorVerified: false` denied `canStaff`; `authorizeStaff` throws `two_factor_required`; staff with `secondFactorVerified: true` allowed even when `twoFactorEnabled` false (passkey-only).
- `administration.test.ts`/test helper: `actorFor(userId, options?)` and `call` simulate a strongly authenticated session by default when the user has TOTP enabled or a passkey (or explicit option), so existing staff API tests stay meaningful; add weak-session cases (staff with passkey/TOTP enabled but `secondFactorVerified: false` → admin API `two_factor_required`, admin page redirect e2e/manual). Add super-admin invariant test with passkey-only other super admin.
- Add admin user detail assertion for `passkeyCount`/staff-waiting condition if practical.

- [ ] **Step 2: Implement auth/session/staff changes**

- `lib/auth/social.ts`: implement `sessionAllowed` + `createsStrongSession` per Global Constraints; export both.
- `lib/auth/server.ts`: in `session.create.before`, query user suspended/twoFactor/staff role existence and pass `isStaff`; add `session.create.after` setting `secondFactorVerifiedAt = new Date()` when `createsStrongSession(ctx?.path)` (update sessions row by session id; confirm hook context exposes path/session id in tests). Keep `TWO_FACTOR_REQUIRED` error code; update message if needed.
- `lib/permissions/check.ts`: add `secondFactorVerified` to Actor; update `canStaff`/`authorizeStaff` to require it for staff; preserve other checks.
- `lib/permissions/load-actor.ts`: optional auth argument; set `secondFactorVerified` from it (default false).
- `lib/auth/session.ts`: `getActor` loads session row timestamp and passes flag; export `sessionSecondFactorVerified(db, sessionId)`. `lib/api/dispatch.ts` uses same helper when loading actor from session.
- `lib/auth/staff.ts`: `requireStaff` requires `actor.secondFactorVerified`; redirect to `/app/settings/security?required=1` otherwise.
- `lib/domain/people.ts`: add passkey count query to `personDetail`; update `requireSuperAdminBesides` to require other super admin not suspended and (`twoFactorEnabled` or exists passkey).
- `app/admin/users/[id]/page.tsx`: show passkey status/count and use `twoFactorEnabled || passkeyCount > 0` for `staffWaiting`.
- `app/app/settings/security/page.tsx`: required notice when `required && !actor.secondFactorVerified`; update copy.
- `messages/en/auth.ts`/`app.ts`: update `TWO_FACTOR_REQUIRED` and `settings.required` copy to mention signing in with passkey or enabling TOTP.
- Update direct `loadActor` callers that simulate staff actions (seed script, tests) with auth flags as needed.

- [ ] **Step 3: Run focused tests**

Run unit permissions/social tests and integration `social.test.ts`, `administration.test.ts`, `passkeys.test.ts` on a temporary migrated Postgres; typecheck. Expected PASS with updated expectations.

- [ ] **Step 4: Commit**

```bash
git add lib/auth lib/permissions lib/domain/people.ts app/admin/users/[id]/page.tsx app/app/settings/security/page.tsx messages/en/auth.ts messages/en/app.ts scripts/seed-velishe-staging.ts tests/unit/helpers.ts tests/unit/permissions.test.ts tests/integration/setup.ts tests/integration/social.test.ts tests/integration/administration.test.ts
git commit -m "feat: track session strength and apply social 2FA policy for staff"
```

---

### Task 3: Passkey client and Settings → Security management

**Files:**
- Create: `lib/auth/client.ts`, `components/auth/passkey-panel.tsx`, `app/api/account/passkeys/[id]/route.ts`
- Modify: `app/app/settings/security/page.tsx`, `messages/en/auth.ts`, `messages/en/app.ts` (if needed)
- Test: `tests/e2e/helpers.ts` (virtual authenticator helper), `tests/e2e/passkeys.spec.ts` (new), `tests/integration/passkeys.test.ts`

**Interfaces:**
- Consumes: passkey plugin endpoints (`/api/auth/passkey/list-user-passkeys` GET, `/api/auth/passkey/delete-passkey` POST, plugin client add), `getAuth`, `getActor`/`requireActor`, `schema.passkeys`.
- Produces: `authClient` module; `PasskeyPanel({ isStaff, twoFactorEnabled })`; guarded delete route `DELETE /api/account/passkeys/[id]`; e2e helper `newVirtualAuthenticator(page)`.

- [ ] **Step 1: Write failing tests**

Add virtual authenticator helper to `tests/e2e/helpers.ts` using Chromium CDP (`WebAuthn.enable`, `WebAuthn.addVirtualAuthenticator` with ctap2/internal/residentKey/userVerification). Create `tests/e2e/passkeys.spec.ts`: register/login as member, open `/app/settings/security`, click "Add a passkey", see a passkey listed (name/label), remove it with inline confirmation, see empty state. Add integration/e2e guard test for staff without TOTP deleting last passkey (blocked error; list still one) or unit/helper tests for guard logic; add a test that passkey management works from an older authenticated session (no fresh restriction). Add test for list endpoint scoped to current user.

- [ ] **Step 2: Implement client, panel, guarded delete route, translations**

- `lib/auth/client.ts`: `"use client"`; `createAuthClient({ plugins: [passkeyClient()] })`.
- `components/auth/passkey-panel.tsx` (`"use client"`): load list via authenticated call to `/passkey/list-user-passkeys`; render list with readable label (`name || "Passkey"`), created date; add button calls `authClient.passkey.addPasskey()` (optional simple name input acceptable; default label), refresh list, show success/error; remove button with inline confirm calls `DELETE /api/account/passkeys/<id>` (or helper), refresh list; staff + `!twoFactorEnabled` with only one passkey: disable/remove guard message "Turn on TOTP first"; accessible labels, busy/error/empty states, no fresh-session restriction.
- `app/api/account/passkeys/[id]/route.ts`: require authenticated session via `getAuth().api.getSession({ headers })`; load actor/staff roles; if actor is staff without TOTP and passkey count <=1 return JSON error (400/proper code); ensure passkey belongs to actor; delete passkey (prefer `getAuth().api.deletePasskey({ headers, body: { id } })`; fallback direct DB delete with same user scope and audit if plugin server API unavailable); return JSON success; add audit if appropriate.
- `app/app/settings/security/page.tsx`: add `PasskeyPanel` panel for all signed-in users (social-only included), pass server-computed staff/TOTP flags; add translations for passkey panel/list/add/remove/guard/errors and map passkey error codes.
- Keep TOTP panel existing behavior/copy; social-only account can add/passkey sign in.

- [ ] **Step 3: Run focused tests**

Run e2e `passkeys.spec.ts` (Chromium virtual authenticator), relevant integration tests, typecheck, unit; ensure paths work on temporary migrated DB.

- [ ] **Step 4: Commit**

```bash
git add lib/auth/client.ts components/auth/passkey-panel.tsx "app/api/account/passkeys/[id]/route.ts" app/app/settings/security/page.tsx messages/en/auth.ts messages/en/app.ts tests/e2e/helpers.ts tests/e2e/passkeys.spec.ts tests/integration/passkeys.test.ts
git commit -m "feat: add passkey management in security settings"
```

---

### Task 4: Passkey sign-in on `/auth`, error mapping and end-to-end flow

**Files:**
- Create: `components/auth/passkey-sign-in.tsx`
- Modify: `app/(auth)/auth/page.tsx`, `messages/en/auth.ts`
- Test: `tests/e2e/passkeys.spec.ts`, `tests/e2e/auth.spec.ts`, `tests/integration/social.test.ts` (passkey session strength)

**Interfaces:**
- Consumes: `authClient.signIn.passkey({ autoFill: false })`, `safeNext` `next`, passkey error codes.
- Produces: `PasskeySignIn({ next }: { next: string })` client component rendering "Sign in with a passkey" button in sign-in mode; success full-load navigates to `next`; cancel/error friendly notices; staff passkey sign-in creates strong session (`secondFactorVerifiedAt` set).

- [ ] **Step 1: Write failing e2e tests**

In `tests/e2e/passkeys.spec.ts`: with virtual authenticator, create account + add passkey via settings, sign out (clear cookies or sign-out button), go to `/auth?next=/app/application` (or a safe target), click "Sign in with a passkey", complete virtual authenticator assertion, expect URL `next`; assert TOTP/password not prompted. Add test for cancelled passkey shows friendly error and stays on `/auth`. Add integration/e2e check that passkey-authenticated session opens `/admin` for staff (or unit/session strength test) and that password-only session with registered passkey is denied admin (Task 2 already covers core; add e2e if practical). Ensure sign-in mode shows the button, sign-up mode does not.

- [ ] **Step 2: Implement passkey sign-in button and page wiring**

- `components/auth/passkey-sign-in.tsx` (`"use client"`): button `Sign in with a passkey` with busy label; calls `authClient.signIn.passkey({ autoFill: false })`; on `data` (session/user) do `window.location.assign(next)` (full load); on error map `error.code`/message via `auth.passkeys.errors` translation (cancelled, not found, failed, generic) with alert role; no password/TOTP prompt.
- `app/(auth)/auth/page.tsx`: in sign-in mode render `PasskeySignIn` with `next` (safeNext value); keep social buttons, email/password form, mode switching, notices, 2FA/password behavior; sign-up mode unchanged.
- Add passkey-related translations (`auth.passkeys.*`) in `messages/en/auth.ts`; reuse for login errors/panel labels.
- Update existing auth e2e expectations if button placement changes accessible labels/order; ensure `/auth` noindex.

- [ ] **Step 3: Run focused tests**

Run e2e `passkeys.spec.ts`, `auth.spec.ts`, apply-flow/other auth-dependent specs; integration social/passkeys/administration; unit; typecheck; build on temp migrated Postgres. Verify all pass.

- [ ] **Step 4: Commit**

```bash
git add components/auth/passkey-sign-in.tsx "app/(auth)/auth/page.tsx" messages/en/auth.ts tests/e2e/passkeys.spec.ts tests/e2e/auth.spec.ts tests/integration/social.test.ts
git commit -m "feat: add passkey sign-in to combined auth page"
```

---

## Final verification

- `bun test tests/unit && bun test tests/integration` (temporary migrated Postgres; include new passkey/social/administration tests)
- `bun run typecheck && bun run build`
- Focused Playwright on temp migrated DB: `passkeys.spec.ts`, `auth.spec.ts`, `apply-flow.spec.ts`, `member.spec.ts`, and any affected admin/auth-dependent specs.
- Verify: ordinary TOTP + social succeeds without TOTP; staff TOTP + social blocked; password still requires TOTP; staff password-only session denied admin despite passkey/TOTP enabled; TOTP/passkey sessions set strength; passkey panel works from any signed-in session; last passkey guard blocks staff without TOTP; passkey sign-in preserves `next`.
