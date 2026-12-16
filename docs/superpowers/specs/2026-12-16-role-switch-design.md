# Role switch — design

Date: 2026-12-16
Status: approved
Workstream: member app navigation and dashboard

## Intent

One account may hold several approved roles. The member app currently shows all of them at once: the dashboard unions every role's sections, the menu mixes every role's work items, and the greeting lists them together. There is no way to look at one role's workspace.

Add a presentational “Viewing as” switch for accounts with more than one role. It changes what the member app shows — dashboard, menu and tab bar — and never changes what the account may do. Permissions remain the union of all roles, as today. It also filters the rows that record which role authored them: reviews and documented relationships follow the viewed role, and the agency search's facet set follows it too. Financial totals do not, because reports carry no role.

## Why now

- A model who is also a photographer sees model and photographer panels interleaved, and both roles' work items in one menu.
- A person with two roles cannot tell which membership, profile or queue belongs to which role at a glance.
- The union view is correct for entitlements but wrong as a workspace.

## Goals

1. A `mad-role` cookie stores the member role the person is viewing, when the account holds more than one.
2. On every member page, the effective view role is the cookie value if the account still holds that role, otherwise a deterministic default.
3. The default is the first role the person can actively use, falling back to the first held role in the canonical role order.
4. The member shell shows a “Viewing as” control when the account holds more than one role; choosing a role writes the cookie and refreshes.
5. `/app` renders the selected role's dashboard layout, greeting, sections and next steps, using a display-only actor restricted to that role. The dashboard membership panel follows the viewed role.
6. The member menu and tab bar show the selected role's research and work items; account items (notifications, membership, settings, support, admin) stay.
7. Rows that record their authoring role follow the view: reviews written as that role and relationships authored as it, on the dashboard, the Steps list, `/app/reviews` (written) and `/app/relationships`.
8. The agency search's facet set follows the viewed role, and the role-aware model/photographer lists read the same helper when built.
9. A single-role account sees no control and no change.
10. An account with no roles sees no control and no change.
11. Nothing about API authorization changes: every operation still authorizes against the real actor with all roles.
12. The cookie notice lists `mad-role`, and the policies test covers it.
13. Tests for cookie validation, the default, dashboard/menu differences, role-scoped rows, facets and the no-control cases.

## Non-goals

- Per-role sessions, separate sign-ins, or an “acting role” that restricts actions.
- URL-based role selection and shareable per-role links.
- Per-role routes such as `/app/model` or `/app/agency`.
- Changing the membership page: it keeps one card per held role.
- Role-scoping financial totals. `financial_reports` has no role column, and attributing existing reports would be guesswork; the Totals panel stays account-wide.
- Changing which rows exist; the switch only filters the lists that are shown.
- Changing `/app/application`, which lists every application the account has.
- Hiding pages the selected role would not use; direct URLs keep working.
- Changing admin navigation or any staff view.
- Storing the selection on the user record or syncing it between devices.

## Anti-goals

- Passing the display-only actor into permission checks, operations or data access on the server beyond rendering.
- Letting a crafted cookie select a role the account does not hold.
- Silently switching the view role when a role is revoked or a different role becomes active; the cookie is re-evaluated per request instead.
- Two different “current role” notions between the menu and the dashboard.

## Constraints

- The app reads cookies through `next/headers`; the theme switch already writes a preference cookie client-side (`components/site/theme-switch.tsx`), followed by a state change. The role control follows the same pattern with `router.refresh()` so server components re-render.
- `requireActor` returns the full actor; the view must be derived after it, not replace it in session handling.
- `layoutFor`, `nextSteps`, the dashboard sections and the member shell all read capabilities through `can(actor, …)`, so restricting `roles` on a copy is enough to scope the menu and layout. Section contents need the role passed explicitly.
- Role columns exist where scoping is exact: `professional_relationships.role`, `agency_reviews.reviewer_role` and `model_reviews.reviewer_role`. `financial_reports` has none.
- Guardian facts, minor status, staff roles, email verification and suspension are account-level and stay untouched.
- Admin access is account-level; the member shell's admin link stays for staff.
- The cookie carries no personal data: only a role key.
- Copy lives in `messages/en/app.ts` (nav) and `messages/en/member.ts`; the builder may reword.

## Approaches considered

- **Cookie plus display-only actor (chosen).** Small, server-rendered, no URL noise, permissions untouched.
- URL parameter `?role=…`. Bookmarkable, but it would have to be carried through every link, tab, pagination and form, and it makes the role part of every address.
- Per-role routes. Clearer workspaces, but a restructure of the member area and all its links; deferred.
- An acting role that gates operations. Rejected by the user: it would block legitimate cross-role work and require a role check in every operation.

## The how

### Reading the selection

A helper, for example `lib/auth/view-role.ts`:

- `MEMBER_ORDER` is `MEMBER_ROLES` from `lib/domain/constants.ts`.
- `readViewRole(actor, jar)`: returns the cookie value when it is a held role; otherwise the first role in `actor.activeRoles` by canonical order; otherwise the first role in `actor.roles` by canonical order; otherwise null.
- `viewActor(actor, role)`: returns a copy with
  - `roles: [role]`,
  - `activeRoles: actor.activeRoles.includes(role) ? [role] : []`,
  - `agencyIds: agency role ? actor.agencyIds : []`,
  - `modelProfileId: model role ? actor.modelProfileId : null`,
  - every other field unchanged.
  This copy is for rendering only and is never passed to an operation or a data write.

### The control

- A small client component next to the existing theme preference, rendered in the member header on desktop and inside the menu drawer on mobile.
- It appears only when `actor.roles.length > 1`. It lists the held roles by label.
- Choosing one writes `mad-role=<role>; path=/; max-age=31536000; samesite=lax` and calls `router.refresh()`.
- No server round trip beyond the refresh.

### The dashboard

- `/app` resolves the view role and passes `viewActor` to `layoutFor`, the section components and `nextSteps`.
- The header greeting names the viewed role instead of listing all roles.
- Account-level parts stay: the guardian panel, `Progress` (applications), notifications, membership and privacy sections appear as they do today when the layout includes them; `Progress` keeps showing every application, because an application for a second role is account news.
- The “Activate” panel follows the viewed role's membership, because `activeRoles` is restricted.
- `nextSteps` receives the view role so its review and evidence steps come only from that role's rows.
- The Reviews, Relationships and Membership sections receive the view actor and the view role; Reviews and Relationships filter by the authoring role. The Reports totals section receives the view actor but stays account-wide.

### Scoping rows that record a role

- `myReviews(db, userId, role?)` and `myRelationships(db, userId, role?)` gain an optional role filter on `reviewer_role` and `role`.
- The dashboard's Reviews and Relationships sections, `nextSteps`, the `/app/reviews` written list and `/app/relationships` pass the view role. Data export keeps calling them without a role.
- “Reviews about you” and replies follow the view actor's profile and agency facts, which `viewActor` already restricts.
- `/app/agencies` passes the view actor's roles to `AgencySearch`, so the facet set follows the switch. The role-aware model and photographer lists use the same helper when they are built.

### The menu and tab bar

- Research and work groups are built from `viewActor`, so only the selected role's items appear.
- Account items (notifications, membership, settings, support) and the guardian and admin items are unchanged.
- The tab bar's two role-dependent “places” are derived from `viewActor` too.
- `/app/profile` appears only for model roles with a profile; `/app/organisation` only for agency roles.

### What stays account-wide

- `/app/application` lists all applications.
- `/app/membership` shows a card per held role.
- `/app/settings` keeps the account panels and, from the pictures work, the photo panel.
- Financial totals: the Totals panel keeps every report on the account, since reports carry no role.
- Direct navigation to another role's page still works, because access is the union. The switch is presentation, not a lock.

### Cookie notice

- `content/legal.ts` gains a `mad-role` row in the cookie table and amends the paragraph about non-HttpOnly cookies: `mad-theme` and `mad-role` are both SameSite=Lax, not HttpOnly, not Secure, and hold no personal data (the role key is not personal).
- `tests/unit/policies.test.ts` asserts the new cookie name, as it does for the others.

## Tests

- Unit: `readViewRole` returns the cookie role when held; ignores an unknown, revoked or malformed value; prefers an active role for the default; falls back to the first held role; returns null with no roles.
- Unit: `viewActor` restricts roles, active roles, agency ids and the model profile id, and leaves guardian, minor, staff and account fields alone.
- Integration or e2e: a two-role member sees the switch; choosing a role changes the dashboard sections and menu items; the dashboard Reviews and Relationships lists, the Steps list and the two role-authored pages show only that role's rows; a single-role member sees no switch; a no-role member sees no switch.
- Unit: `agencyFacetKeys`, `modelFacetKeys` and `photographerFacetKeys` receive the view role rather than every active role, giving the viewed role's facet set.
- Unit: the cookie policy lists `mad-role` and the non-HttpOnly paragraph names both preference cookies.
- Integration: direct API calls from a two-role member still succeed for both roles regardless of the cookie, proving authorization is unchanged.

## What is left to the builder

- Exact control markup and where it sits beside the existing header controls.
- Whether the menu drawer repeats the control with a different label.
- The exact default preference between two active roles; the canonical order decides.
- Copy.
