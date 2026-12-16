# Role Switch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an account holding more than one role switch which role the member app shows, without changing what the account is allowed to do.

**Architecture:** A `mad-role` cookie holds the viewed role. A server helper validates it against the held roles and produces a display-only copy of the actor restricted to that role; the dashboard, menu, tab bar and role-recorded lists render from that copy. Authorization never sees the copy. Reviews and relationships filter by the role that authored them, and the agency search's facet set follows the viewed role.

**Tech Stack:** Next.js 16 App Router (server components), TypeScript, Drizzle ORM/Postgres, next-intl, bun test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-role-switch-design.md`

## Global Constraints

- English is the only locale; add copy to `messages/en/` only.
- Do not add code comments (global instruction). Clear names only.
- This Next.js version has breaking changes. Read `node_modules/next/dist/docs/` before writing page code (see `AGENTS.md`).
- The display-only actor is for rendering only. Never pass it to an operation, a write or a permission decision.
- The cookie is a preference: value is a role key, `path=/`, one year, `SameSite=Lax`. An unknown, malformed or no-longer-held value is ignored.
- Default: the first active role in `MEMBER_ROLES` order, else the first held role in that order, else null.
- Single-role and no-role accounts see no control and no change.
- Financial totals stay account-wide; `financial_reports` has no role column and must not gain one here.
- The cookie notice in `content/legal.ts` lists `mad-role`.
- PostgreSQL test database: `TEST_DATABASE_URL` must contain "test" in its name. With the repo's docker container:
  ```bash
  docker compose up -d db
  docker exec -i "$(docker compose ps -q db)" psql -U mad -d postgres -c 'create database mad_test' || true
  TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run db:migrate
  ```
- Run unit tests with `bun test tests/unit`; integration with `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration`; e2e with `bun run test:e2e`; types with `bun run typecheck`; lint with `bun run lint`.

## Review Focus

1. **A crafted `mad-role=super_admin` or a revoked role** — it must be ignored, never selected.
2. **A member with two active roles** — the default must be deterministic, not the first row the database returns.
3. **A two-role member calls an operation for the other role while viewing one** — it must still succeed; only rendering is scoped.
4. **A role-scoped review or relationship list** — rows written under the other role must not appear, and the account-wide pages must still show what they should.
5. **A member whose selected role is revoked while the cookie remains** — the next request falls back to the default instead of showing an empty or wrong workspace.

---

### Task 1: View-role helper

**Files:**
- Create: `lib/auth/view-role.ts`
- Test: `tests/unit/view-role.test.ts` (create)

**Interfaces:**
- Produces:
  - `interface CookieSource { get(name: string): { value: string } | undefined }`
  - `readViewRole(actor: Actor, cookies: CookieSource): MemberRole | null`
  - `viewFor(actor: Actor, role: MemberRole): Actor` — display-only.

- [ ] **Step 1: Write the failing tests**

```ts
import { expect, test } from "bun:test";
import { readViewRole, viewFor } from "@/lib/auth/view-role";
import type { Actor } from "@/lib/permissions/check";

const actor = (overrides: Partial<Actor> = {}): Actor => ({
  userId: "user_1", name: "Synthetic", email: "synthetic@example.test", emailVerified: true, suspended: false, twoFactorEnabled: false,
  timeZone: "UTC", staffRoles: [], roles: [], activeRoles: [], agencyIds: [], modelProfileId: null, isMinor: false, guardianRelationshipId: null,
  ...overrides,
});
const jar = (value?: string): { get: (name: string) => { value: string } | undefined } => ({ get: () => (value === undefined ? undefined : { value }) });

test("a held cookie role wins", () => {
  expect(readViewRole(actor({ roles: ["represented_model", "photographer"] }), jar("photographer"))).toBe("photographer");
});

test("unknown, malformed and empty cookie values are ignored", () => {
  const two = actor({ roles: ["represented_model", "photographer"] });
  expect(readViewRole(two, jar("super_admin"))).toBe("represented_model");
  expect(readViewRole(two, jar(""))).toBe("represented_model");
  expect(readViewRole(two, jar("../../etc"))).toBe("represented_model");
});

test("the default prefers an active role in canonical order", () => {
  expect(readViewRole(actor({ roles: ["photographer", "represented_model"], activeRoles: ["photographer"] }), jar())).toBe("photographer");
  expect(readViewRole(actor({ roles: ["photographer", "represented_model"] }), jar())).toBe("represented_model");
});

test("no roles means no view role", () => {
  expect(readViewRole(actor(), jar("photographer"))).toBeNull();
});

test("viewFor restricts role facts for rendering", () => {
  const real = actor({ roles: ["represented_model", "photographer"], activeRoles: ["represented_model", "photographer"], agencyIds: ["a1"], modelProfileId: "m1", guardianRelationshipId: "g1", isMinor: true });
  const model = viewFor(real, "represented_model");
  expect(model).toMatchObject({ roles: ["represented_model"], activeRoles: ["represented_model"], agencyIds: [], modelProfileId: "m1", guardianRelationshipId: "g1", isMinor: true });
  const photo = viewFor(real, "photographer");
  expect(photo).toMatchObject({ roles: ["photographer"], activeRoles: ["photographer"], agencyIds: [], modelProfileId: null });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `bun test tests/unit/view-role.test.ts`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement the helper**

```ts
import "server-only";
import { AGENCY_ROLES, MEMBER_ROLES, MODEL_ROLES, type MemberRole } from "@/lib/domain/constants";
import type { Actor } from "@/lib/permissions/check";

export interface CookieSource { get(name: string): { value: string } | undefined }

const firstInOrder = (roles: readonly MemberRole[]): MemberRole | null => MEMBER_ROLES.find((role) => roles.includes(role)) ?? null;
const isRole = (value: string | undefined): value is MemberRole => MEMBER_ROLES.includes(value as MemberRole);

export function readViewRole(actor: Actor, cookies: CookieSource): MemberRole | null {
  const stored = cookies.get("mad-role")?.value;
  if (isRole(stored) && actor.roles.includes(stored)) return stored;
  return firstInOrder(actor.activeRoles) ?? firstInOrder(actor.roles);
}

export function viewFor(actor: Actor, role: MemberRole): Actor {
  return {
    ...actor,
    roles: [role],
    activeRoles: actor.activeRoles.includes(role) ? [role] : [],
    agencyIds: AGENCY_ROLES.includes(role) ? actor.agencyIds : [],
    modelProfileId: MODEL_ROLES.includes(role) ? actor.modelProfileId : null,
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `bun test tests/unit/view-role.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/auth/view-role.ts tests/unit/view-role.test.ts
git commit -m "feat: resolve the viewed role"
```

---

### Task 2: The switch control

**Files:**
- Create: `components/site/role-switch.tsx`
- Modify: `messages/en/ui.ts`

**Interfaces:**
- Produces: `RoleSwitch({ current, roles }: { current: MemberRole; roles: Array<{ value: MemberRole; label: string }> })` — a client select that writes `mad-role` and refreshes.

- [ ] **Step 1: Add the copy**

In `messages/en/ui.ts`, add `viewingAs: "Viewing as"`.

- [ ] **Step 2: Build the component**

```tsx
"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { MemberRole } from "@/lib/domain/constants";

export function RoleSwitch({ current, roles }: { current: MemberRole; roles: Array<{ value: MemberRole; label: string }> }) {
  const t = useTranslations("ui");
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-soft">{t("viewingAs")}</span>
      <select
        value={current}
        onChange={(event) => {
          document.cookie = `mad-role=${event.target.value}; path=/; max-age=31536000; samesite=lax`;
          router.refresh();
        }}
        className="control !w-auto !py-1.5 !text-base"
      >
        {roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
      </select>
    </label>
  );
}
```

- [ ] **Step 3: Verify**

Run: `bun run typecheck && bun run lint`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add components/site/role-switch.tsx messages/en/ui.ts
git commit -m "feat: add the role switch control"
```

---

### Task 3: Scope the member shell

**Files:**
- Modify: `components/site/member-shell.tsx:15-125`
- Modify: `test/e2e/member.spec.ts` (later, Task 8)

**Interfaces:**
- Consumes: `readViewRole`, `viewFor`, `RoleSwitch`.
- Produces: the shell renders research and work items from the viewed role and shows the control when more than one role is held.

- [ ] **Step 1: Resolve the view role**

Import `cookies` from `next/headers`, `getTranslations` already present, `labels` from `getTranslations("labels")`, the helper and the control. Near the top of `MemberShell`:

```ts
const jar = await cookies();
const role = readViewRole(actor, jar);
const display = role ? viewFor(actor, role) : actor;
```

- [ ] **Step 2: Use the display actor for capability-driven items**

Replace `actor` with `display` in `member`, `canReview`, `isAgency`, every `can(display, …)` call, `actor.modelProfileId !== null`, and `actor.roles` inside `groups` and `places`. Keep the real `actor` for the unread count, the guardian count, `actor.email`, `actor.staffRoles` (the admin link), and sign-out.

- [ ] **Step 3: Render the control**

In the header's right-side `<div className="flex items-center gap-6">`, before the notifications link:

```tsx
{role && actor.roles.length > 1 ? (
  <RoleSwitch current={role} roles={actor.roles.map((value) => ({ value, label: labels(`role.${value}`) }))} />
) : null}
```

- [ ] **Step 4: Verify**

Run: `bun run typecheck && bun run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/site/member-shell.tsx
git commit -m "feat: scope member navigation to the viewed role"
```

---

### Task 4: Scope the dashboard

**Files:**
- Modify: `app/app/page.tsx:22-56`
- Modify: `components/dashboard/sections.tsx:22`, `:104-126`, `:200-212`
- Modify: `lib/domain/dashboard.ts:60-90`
- Modify: `messages/en/member.ts` (`home`)

**Interfaces:**
- Consumes: `readViewRole`, `viewFor`.
- Produces: `Props` in `components/dashboard/sections.tsx` becomes `{ actor: Actor; settings: Settings; role: MemberRole | null }`; `nextSteps(db, actor, settings, wardModelIds?, role?)`.

- [ ] **Step 1: Resolve the display actor**

In `app/app/page.tsx`, after `requireActor`:

```ts
const jar = await cookies();
const role = readViewRole(actor, jar);
const display = role ? viewFor(actor, role) : actor;
```

Use `display` for `paused`, `active`, `sections`, `steps`, `Activate`, the `Steps` actor, and each `SECTIONS` component. Keep `actor` for `wardsOf`, the guardian panel, `Progress`, and `Start`.

Greeting: when `role` exists, show `t("viewingAs", { role: labels(\`role.${role}\`) })` where `member.home.viewingAs` is `"You are viewing your {role} account."`; otherwise keep the joined role list.

- [ ] **Step 2: Pass the role to sections**

Change `Props` to include `role: MemberRole | null` and pass it at the render site:

```tsx
<Part key={name} actor={display} settings={settings} role={role} />
```

`Reviews` calls `myReviews(db, actor.userId, role ?? undefined)`; `Relationships` calls `myRelationships(getDb(), actor.userId, role ?? undefined)`. Every other section ignores `role`.

- [ ] **Step 3: Scope next steps**

In `lib/domain/dashboard.ts`, add `role?: MemberRole` after `wardModelIds` to `nextSteps` and pass it to `myReviews` and `myRelationships`. Keep `reportTotals`, `savedAgencyIds`, `recentlyViewed` and profile checks as they are.

- [ ] **Step 4: Verify**

Run: `bun run typecheck && bun run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/app/page.tsx components/dashboard/sections.tsx lib/domain/dashboard.ts messages/en/member.ts
git commit -m "feat: scope the dashboard to the viewed role"
```

---

### Task 5: Filter rows that record their role

**Files:**
- Modify: `lib/domain/reviews.ts:349-352`
- Modify: `lib/domain/relationships.ts:66-80`
- Modify: `app/app/reviews/page.tsx:20-34`
- Modify: `app/app/relationships/page.tsx:18-30`
- Test: `tests/integration/role-scope.test.ts` (create)

**Interfaces:**
- Produces: `myReviews(db, userId, role?: MemberRole)` filters on `reviewer_role`; `myRelationships(db, userId, role?: MemberRole)` filters on `role`. Both keep working with no role for account-wide callers.

- [ ] **Step 1: Write the failing test**

Create `tests/integration/role-scope.test.ts`:

```ts
import { beforeEach, describe, expect, test } from "bun:test";
import { schema } from "@/lib/db";
import { myRelationships } from "@/lib/domain/relationships";
import { myReviews } from "@/lib/domain/reviews";
import { db, makeAgency, makeModel, makeUser, reset } from "./setup";

let user: string, other: string;
beforeEach(async () => {
  await reset();
  user = await makeUser();
  other = await makeUser();
});

describe("rows that record their role", () => {
  test("relationships filter by the role that recorded them", async () => {
    const agency = await makeAgency("local");
    const model = await makeModel(other);
    await db.insert(schema.professionalRelationships).values([
      { userId: user, role: "represented_model", targetAgencyId: agency.id, kind: "placement", startedOn: "2024-01-01", description: "Worked with the agency", status: "verified" },
      { userId: user, role: "photographer", targetModelId: model.id, kind: "photoshoot", startedOn: "2024-01-01", description: "Photographed the model", status: "verified" },
    ]);
    expect((await myRelationships(db, user, "photographer")).map((row) => row.role)).toEqual(["photographer"]);
    expect((await myRelationships(db, user)).length).toBe(2);
  });

  test("reviews filter by the role that wrote them", async () => {
    const agency = await makeAgency("local");
    const model = await makeModel(other);
    const [agencyRelationship] = await db.insert(schema.professionalRelationships)
      .values({ userId: user, role: "represented_model", targetAgencyId: agency.id, kind: "placement", startedOn: "2024-01-01", description: "Worked with the agency", status: "verified" }).returning();
    const [modelRelationship] = await db.insert(schema.professionalRelationships)
      .values({ userId: user, role: "photographer", targetModelId: model.id, kind: "photoshoot", startedOn: "2024-01-01", description: "Photographed the model", status: "verified" }).returning();
    await db.insert(schema.agencyReviews).values({ reviewerId: user, reviewerRole: "represented_model", agencyId: agency.id, relationshipId: agencyRelationship!.id, title: "Agency review", body: "Synthetic body for an automated test." });
    await db.insert(schema.modelReviews).values({ reviewerId: user, reviewerRole: "photographer", modelId: model.id, relationshipId: modelRelationship!.id, title: "Model review", body: "Synthetic body for an automated test." });
    expect((await myReviews(db, user, "photographer")).map((row) => row.reviewerRole)).toEqual(["photographer"]);
    expect((await myReviews(db, user)).length).toBe(2);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/role-scope.test.ts`
Expected: FAIL, the role parameter is ignored.

- [ ] **Step 3: Add the optional filters**

- `myReviews`: `.where(and(eq(t.reviewerId, userId), role ? eq(t.reviewerRole, role) : undefined))`.
- `myRelationships`: `.where(and(eq(professionalRelationships.userId, userId), role ? eq(professionalRelationships.role, role) : undefined))`.
- Data export keeps calling both without a role.

- [ ] **Step 4: Use the view role on the member pages**

- `/app/reviews`: resolve `role` and `display` as in Task 4; `writes` from `display.roles`; `rows = view === "mine" ? await myReviews(db, actor.userId, role ?? undefined) : await reviewsAbout(db, display, wardModels)`; pass `display` to `About`.
- `/app/relationships`: resolve `role` and `display`; `myRelationships(db, actor.userId, role ?? undefined)`; use `can(display, …)`.

- [ ] **Step 5: Run the test and typecheck**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/role-scope.test.ts && bun run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/domain/reviews.ts lib/domain/relationships.ts app/app/reviews/page.tsx app/app/relationships/page.tsx tests/integration/role-scope.test.ts
git commit -m "feat: filter reviews and relationships by the viewed role"
```

---

### Task 6: Facets follow the viewed role

**Files:**
- Modify: `app/app/agencies/page.tsx:15-19`

**Interfaces:**
- Consumes: `readViewRole`, `viewFor` (whose role restriction is unit-tested in Task 1).
- Produces: `AgencySearch` receives the viewed role's list, not every active role.

- [ ] **Step 1: Wire the page**

In `app/app/agencies/page.tsx`, import `cookies`, `readViewRole` and `viewFor`; after `requireCapability`:

```ts
const role = readViewRole(actor, await cookies());
const display = role ? viewFor(actor, role) : actor;
```

Pass `roles={display.roles.length ? display.roles : actor.activeRoles.length ? actor.activeRoles : actor.roles}` to `AgencySearch`.

- [ ] **Step 2: Verify**

Run: `bun run typecheck && bun test tests/unit/view-role.test.ts`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add app/app/agencies/page.tsx
git commit -m "feat: agency facets follow the viewed role"
```

---

### Task 7: Cookie notice

**Files:**
- Modify: `content/legal.ts:281-290`
- Modify: `tests/unit/policies.test.ts:53-55`

**Interfaces:**
- Produces: the cookie table lists `mad-role`; the non-HttpOnly paragraph names both preference cookies.

- [ ] **Step 1: Update the policy**

Add a row after `mad-theme`:

```md
| mad-role | Remembers which of your account types you are viewing | When you switch account type | 1 year |
```

Amend the paragraph to say `mad-theme` and `mad-role` are SameSite=Lax, not HttpOnly, not Secure, and contain no personal data (an appearance choice and a role key).

- [ ] **Step 2: Update the test**

In `tests/unit/policies.test.ts`, add `"mad-role"` to the asserted cookie names.

- [ ] **Step 3: Run the test**

Run: `bun test tests/unit/policies.test.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add content/legal.ts tests/unit/policies.test.ts
git commit -m "docs: list the role cookie in the cookie notice"
```

---

### Task 8: End-to-end proof

**Files:**
- Modify: `tests/e2e/member.spec.ts`

- [ ] **Step 1: Add the test**

After the existing phone test, add a test that registers a person, grants two roles and both memberships:

```ts
await sql`insert into user_roles (user_id, role, granted_by) select id, 'represented_model', 'browser test' from users where email = ${email}`;
await sql`insert into user_roles (user_id, role, granted_by) select id, 'photographer', 'browser test' from users where email = ${email}`;
await sql`insert into memberships (user_id, product, status) select id, 'represented_model', 'active' from users where email = ${email}`;
await sql`insert into memberships (user_id, product, status) select id, 'photographer', 'active' from users where email = ${email}`;
```

Then:
- `page.goto("/app")`, expect `getByLabel("Viewing as")` to be visible and its value `represented_model`.
- Select `photographer`, wait for the refresh.
- Expect the work menu (desktop: `SideNav`; or the drawer) to no longer show `Model profile` or `Reports`, and to show the photographer items.
- Select back `represented_model` and expect `Model profile` and `Reports` to return.
- A single-role account (the existing phone test's member) must not show `Viewing as`.

- [ ] **Step 2: Run the e2e**

Run: `bun run test:e2e -- tests/e2e/member.spec.ts`
Expected: PASS.

- [ ] **Step 3: Run the full checks**

```bash
bun run lint
bun run typecheck
bun test tests/unit
TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration
```

Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add tests/e2e/member.spec.ts
git commit -m "test: switching the viewed role"
```
