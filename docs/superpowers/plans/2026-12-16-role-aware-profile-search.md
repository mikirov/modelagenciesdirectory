# Role-Aware Profile Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add filterable model and photographer lists to the member app and admin, with facets chosen by the viewer's professional role, reusing the agency directory's search-plus-folded-filters UX.

**Architecture:** Two sibling member lists (`/app/models` gains filters, `/app/photographers` is new) and two admin Records pages, all driven by domain queries in `lib/domain/models.ts` and a new `lib/domain/photographers.ts`. A shared server `FilterPanel` renders facet specs; pure `lib/ui/facets.ts` decides which facet keys each viewer role sees.

**Tech Stack:** Next.js 16 App Router (server components), TypeScript, Drizzle ORM/Postgres, zod, next-intl, bun test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-role-aware-profile-search-design.md`

## Global Constraints

- English is the only locale; add keys to `messages/en/` only.
- Do not add code comments (global instruction). Clear names only.
- This Next.js version has breaking changes. Read `node_modules/next/dist/docs/` before writing page code (see `AGENTS.md`).
- Member lists hide suspended accounts and revoked roles; admin lists show them.
- A model's city is filtered and shown to members only when `showCity` is true.
- Reputation sort, the Reviewed toggle and review counts disappear for members when `visibility.model_reviews = "subject_only"`; a crafted `reviewed=1` must be ignored in the query, not only hidden in the UI.
- PostgreSQL test database: `TEST_DATABASE_URL` must contain "test" in its name. With the repo's docker container:
  ```bash
  docker compose up -d db
  docker exec -i "$(docker compose ps -q db)" psql -U mad -d postgres -c 'create database mad_test' || true
  TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run db:migrate
  ```
- Run unit tests with `bun test tests/unit`; integration with `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration`; types with `bun run typecheck`; lint with `bun run lint`.
- Never render photographer `portfolioUrl` as an embed or fetch it; show only its hostname.

## Review Focus

1. **A model who hid their city is searched by city** — they must not appear, and the timing of the filter must not reveal the hidden value.
2. **A member crafts `?reviewed=1` or `?sort=reputation` while model reviews are hidden** — results, counts and ordering must be exactly what an unfiltered query returns.
3. **A photographer whose role was revoked, or whose account is suspended, still has a profile row with `visibility = 'members'`** — members must not see them; staff must.
4. **A model-role account requests `/app/models` or `/app/photographers` directly** — the capability check must redirect/refuse, not merely hide the nav.
5. **A photographer has only pending or rejected relationships** — the verified-relationship filter must exclude them and the badge must be false.

---

### Task 1: Facet keys, facet specs and forgiving filter parsing

**Files:**
- Create: `lib/ui/facets.ts`
- Create: `lib/ui/filter.ts`
- Test: `tests/unit/facets.test.ts`

**Interfaces:**
- Consumes: `MEMBER_ROLES`, `MODEL_ROLES`, `MemberRole` from `@/lib/domain/constants`.
- Produces:
  - `type FacetKey = "search" | "country" | "city" | "kind" | "market" | "booking" | "state" | "reviewed" | "verifiedWork" | "workedWithMe" | "relationship" | "visibility" | "sort"`
  - `interface FacetOption { value: string; label: string }`
  - `interface FacetSpec { key: FacetKey; label: string; kind: "select" | "text" | "toggle"; options?: FacetOption[]; any?: boolean; value?: string; maxLength?: number; toggleValue?: string }`
  - `agencyFacetKeys(roles: readonly MemberRole[]): FacetKey[]`
  - `modelFacetKeys(roles: readonly MemberRole[]): FacetKey[]`
  - `photographerFacetKeys(roles: readonly MemberRole[]): FacetKey[]`
  - `activeFacets(values: object, keys: readonly FacetKey[], defaultSort?: string): boolean`
  - `facetValue(values: object, key: FacetKey): string | undefined`
  - `facetSpec(key: FacetKey, label: string, options?: FacetOption[], value?: string): FacetSpec`
  - `readFilter<T extends z.ZodType>(schema: T, query: Query): z.output<T>`

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/facets.test.ts`:

```ts
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { activeFacets, agencyFacetKeys, facetSpec, facetValue, modelFacetKeys, photographerFacetKeys } from "@/lib/ui/facets";
import { readFilter } from "@/lib/ui/filter";

const model = "represented_model" as const;
const agency = "local_agency" as const;
const photographer = "photographer" as const;
const brand = "brand_client" as const;

describe("facet keys by viewer role", () => {
  test("a model sees market and booking first on the agency list", () => {
    expect(agencyFacetKeys([model])).toEqual(["search", "market", "booking", "country", "city", "kind", "state", "reviewed", "sort"]);
  });
  test("an agency sees the standard agency list", () => {
    expect(agencyFacetKeys([agency])).toEqual(["search", "country", "city", "kind", "market", "booking", "state", "reviewed", "sort"]);
  });
  test("model roles get no model or photographer panels", () => {
    expect(modelFacetKeys([model])).toEqual([]);
    expect(photographerFacetKeys([model])).toEqual([]);
  });
  test("only a photographer gets worked with me on the models list", () => {
    expect(modelFacetKeys([photographer])).toEqual(["search", "country", "city", "workedWithMe", "verifiedWork", "reviewed", "sort"]);
    expect(modelFacetKeys([agency])).not.toContain("workedWithMe");
    expect(modelFacetKeys([brand])).not.toContain("workedWithMe");
  });
  test("multi-role panels are a deduped union in first-seen order", () => {
    expect(agencyFacetKeys([model, agency])).toEqual(["search", "market", "booking", "country", "city", "kind", "state", "reviewed", "sort"]);
    expect(modelFacetKeys([photographer, agency])).toEqual(["search", "country", "city", "workedWithMe", "verifiedWork", "reviewed", "sort"]);
  });
});

describe("active facets", () => {
  test("search and the default sort do not count", () => {
    expect(activeFacets({ q: "x" }, ["search", "country"], "name")).toBe(false);
    expect(activeFacets({ sort: "name" }, ["search", "sort"], "name")).toBe(false);
  });
  test("any other value counts", () => {
    expect(activeFacets({ country: "FR" }, ["search", "country"], "name")).toBe(true);
    expect(activeFacets({ sort: "newest" }, ["search", "sort"], "name")).toBe(true);
  });
});

describe("facet specs", () => {
  test("control kinds are chosen by key", () => {
    expect(facetSpec("country", "Country")).toMatchObject({ kind: "select", any: true });
    expect(facetSpec("city", "City")).toMatchObject({ kind: "text", maxLength: 80 });
    expect(facetSpec("verifiedWork", "Verified work")).toMatchObject({ kind: "toggle", toggleValue: "1" });
    expect(facetSpec("relationship", "Has a verified relationship")).toMatchObject({ kind: "toggle", toggleValue: "verified" });
    expect(facetSpec("sort", "Sort by", [{ value: "name", label: "Name" }])).toMatchObject({ kind: "select", any: false });
  });
  test("facetValue reads a filter object without widening its type", () => {
    expect(facetValue({ country: "FR" }, "country")).toBe("FR");
    expect(facetValue({}, "city")).toBeUndefined();
  });
});

const schema = z.object({
  country: z.string().length(2).optional(),
  sort: z.enum(["name", "newest"]).default("name"),
  page: z.coerce.number().int().min(1).default(1),
});

describe("readFilter", () => {
  test("drops unusable values one by one", () => {
    expect(readFilter(schema, { country: "FRA", sort: "nope", page: "2" })).toEqual({ sort: "name", page: 2 });
  });
  test("keeps valid values and applies defaults", () => {
    expect(readFilter(schema, { country: "FR", sort: "newest", page: "3" })).toEqual({ country: "FR", sort: "newest", page: 3 });
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `bun test tests/unit/facets.test.ts`
Expected: FAIL — module `@/lib/ui/facets` not found.

- [ ] **Step 3: Implement `lib/ui/facets.ts`**

- `FACETS` for agencies: `["search","country","city","kind","market","booking","state","reviewed","sort"]`.
- Agencies when the viewer holds any `MODEL_ROLES`: `["search","market","booking","country","city","kind","state","reviewed","sort"]`.
- Models for non-model roles: `["search","country","city","verifiedWork","reviewed","sort"]`; if any held role is `photographer`, insert `"workedWithMe"` after `"city"`.
- Photographers for non-model roles: `["search","country","city","relationship","sort"]`; model roles contribute nothing.
- Union held roles in the order given, concatenate their key lists, dedupe with `Set`, preserve order.
- `activeFacets` ignores `search` and ignores `sort` when it equals `defaultSort` or is empty.
- `facetValue` reads `(values as Record<string, unknown>)[key]` and returns it only when it is a string.
- `facetSpec`: `country`, `kind`, `market`, `booking`, `state`, `visibility` are `select` with `any: true`; `sort` is `select` with `any: false`; `city` is `text` with `maxLength: 80`; `search` is `text` with `maxLength: 100`; `reviewed` and `verifiedWork` are `toggle` with `toggleValue: "1"`; `workedWithMe` is `toggle` with `toggleValue: "1"`; `relationship` is `toggle` with `toggleValue: "verified"`.

- [ ] **Step 4: Implement `lib/ui/filter.ts`**

Move the existing `readFilter` body from `components/directory/agency-search.tsx:15-21`, typed as `readFilter<T extends z.ZodType>(schema: T, query: Query): z.output<T>`: keep string values, parse, delete the failing path one issue at a time, parse again.

- [ ] **Step 5: Run the test and make it pass**

Run: `bun test tests/unit/facets.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/ui/facets.ts lib/ui/filter.ts tests/unit/facets.test.ts
git commit -m "feat: role-aware facet keys and shared filter parsing"
```

---

### Task 2: Shared FilterPanel; migrate the agency directory

**Files:**
- Create: `components/directory/filter-panel.tsx`
- Modify: `components/directory/agency-search.tsx`
- Modify: `app/app/agencies/page.tsx`
- Test: none new; the refactor is covered by the existing agency tests and typecheck.

**Interfaces:**
- Consumes: `FacetSpec` from `@/lib/ui/facets`; `readFilter` from `@/lib/ui/filter`.
- Produces: `FilterPanel({ action, search, facets, summary, applyLabel, anyLabel, note, open })` where `search` is `{ name: string; label: string; value?: string }` and `facets` is `FacetSpec[]`.

- [ ] **Step 1: Implement `components/directory/filter-panel.tsx`**

Server component. It renders the same markup as today's `AgencySearch` form:

- A search row: label, `input type="search"`, and `<Button type="submit"><SearchIcon className="size-4" />{applyLabel}</Button>`.
- `<details className="filters mt-3" open={open}>` with `<summary>` showing `summary`.
- Inside, a `<div className="mt-2 grid grid-cols-2 items-end gap-x-3 gap-y-4 lg:grid-cols-4 lg:gap-x-4">`.
- Each facet:
  - `select`: label with `span`, then `<select name={key} defaultValue={value ?? ""} className="control">`; when `any`, first option `<option value="">{anyLabel}</option>`.
  - `text`: label with `span`, then `<input name={key} defaultValue={value} maxLength={maxLength} className="control" />`.
  - `toggle`: `<label className="flex min-h-11 items-center gap-3"><input type="checkbox" name={key} value={toggleValue ?? "1"} defaultChecked={value === (toggleValue ?? "1")} className="size-5 shrink-0 accent-ink" />{label}</label>`.
- Optional `note` rendered after the grid with `className="mt-3 text-sm text-soft"`.

- [ ] **Step 2: Migrate `components/directory/agency-search.tsx`**

- Import `readFilter` and `agencyFacetKeys`, `facetSpec`, `activeFacets`.
- Add prop `roles?: MemberRole[]` to `AgencySearch`; default `[]`.
- Keep fetching `searchAgencies`, `listedCountries`, translations.
- Build `keys = agencyFacetKeys(roles)`; `search` is the `q` facet; `facets` is the remaining keys mapped through `facetSpec` with translated labels and, for `country`, options from `listedCountries`. Sort options come from `AGENCY_SORTS` with `t("sorts.<value>")`.
- `open = activeFacets(filter, keys, "name")`.
- `filtered = Boolean(filter.q) || open`.
- Replace the whole `<form>` with `<FilterPanel … note={t("bookingHelp")} />`.
- No other behaviour changes.

- [ ] **Step 3: Pass roles from the member agencies page**

In `app/app/agencies/page.tsx`, capture the result of `requireCapability("browse_directory")` and pass `roles={actor.activeRoles.length ? actor.activeRoles : actor.roles}` to `AgencySearch`. The public `app/(public)/agencies/page.tsx` keeps the default `roles={[]}`.

- [ ] **Step 4: Verify**

Run: `bun run typecheck && bun run lint && bun test tests/unit && bun run build`
Expected: all pass. If `bun run build` needs environment variables, set the same placeholders used by `playwright.config.ts` or skip the build and rely on typecheck for this refactor.

- [ ] **Step 5: Commit**

```bash
git add components/directory/filter-panel.tsx components/directory/agency-search.tsx app/app/agencies/page.tsx
git commit -m "refactor: one filter panel for directory search"
```

---

### Task 3: `browse_photographers` capability

**Files:**
- Modify: `lib/permissions/matrix.ts`
- Test: `tests/unit/permissions.test.ts`

**Interfaces:**
- Produces: `"browse_photographers"` in `CAPABILITIES`, with the same rules as `browse_models`.

- [ ] **Step 1: Write the failing test**

Add to `tests/unit/permissions.test.ts` inside the matrix describe block:

```ts
test("photographers are browsable by the same roles as models", () => {
  expect(CAPABILITIES).toContain("browse_photographers");
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `bun test tests/unit/permissions.test.ts -t "photographers are browsable"`
Expected: FAIL — `browse_photographers` absent.

- [ ] **Step 3: Add the capability and matrix row**

In `lib/permissions/matrix.ts`, append `"browse_photographers"` to `CAPABILITIES` and add:

```ts
browse_photographers: {
  freelance_model: "no", represented_model: "no", mother_agency: "yes", local_agency: "yes", photographer: "yes", brand_client: "yes",
},
```

Add the matching line to `EXPECTED` in `tests/unit/permissions.test.ts`:

```ts
browse_photographers: "N N Y Y Y Y",
```

- [ ] **Step 4: Run the permission tests**

Run: `bun test tests/unit/permissions.test.ts`
Expected: PASS, including every cell of the new row.

- [ ] **Step 5: Commit**

```bash
git add lib/permissions/matrix.ts tests/unit/permissions.test.ts
git commit -m "feat: photographers are browsable by agencies, photographers and brands"
```

---

### Task 4: Photographer profile visibility and migration

**Files:**
- Modify: `lib/db/schema/profiles.ts`
- Create: generated `drizzle/*.sql` and snapshot via `bun run db:generate`
- Test: `tests/integration/photographers.test.ts`

**Interfaces:**
- Produces: `photographer_profiles.visibility` (`profileVisibility` enum, not null, default `members`), typed on `schema.photographerProfiles`.

- [ ] **Step 1: Write the failing test**

Create `tests/integration/photographers.test.ts`:

```ts
import { beforeEach, describe, expect, test } from "bun:test";
import { schema } from "@/lib/db";
import { db, makeUser, reset } from "./setup";

beforeEach(reset);

describe("photographer profile defaults", () => {
  test("an approved photographer is visible to members by default", async () => {
    const userId = await makeUser({ roles: ["photographer"] });
    const [row] = await db.insert(schema.photographerProfiles).values({
      userId, professionalName: "Sample Photographer", country: "BG", city: "Sofia", portfolioUrl: "https://portfolio.example.test",
    }).returning();
    expect(row!.visibility).toBe("members");
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/photographers.test.ts`
Expected: FAIL — column `visibility` does not exist (or TypeScript rejects the insert).

- [ ] **Step 3: Add the column and index**

In `lib/db/schema/profiles.ts`, add to `photographerProfiles`:

```ts
visibility: e.profileVisibility("visibility").notNull().default("members"),
```

and to its table extras:

```ts
index("photographer_profiles_visibility_idx").on(t.visibility, t.professionalName),
```

- [ ] **Step 4: Generate and apply the migration**

Run:

```bash
bun run db:generate
TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run db:migrate
```

Expected: a new SQL file under `drizzle/` adding `visibility` and the index; migration prints `migrate: up to date`.

- [ ] **Step 5: Run the test and make it pass**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/photographers.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/db/schema/profiles.ts drizzle tests/integration/photographers.test.ts
git commit -m "feat: photographer profiles carry a visibility setting"
```

---

### Task 5: Photographer search domain

**Files:**
- Create: `lib/domain/photographers.ts`
- Modify: `tests/integration/photographers.test.ts`

**Interfaces:**
- Consumes: `photographerProfiles`, `users`, `userRoles`, `professionalRelationships`; `authorize`, `Actor`, `Settings`, `DomainError`.
- Produces:
  - `PHOTOGRAPHER_SORTS = ["name", "newest"] as const`
  - `PHOTOGRAPHERS_PER_PAGE = 24`
  - `photographerFilterSchema` with `q`, `country`, `city`, `relationship` (`"verified" | "none"`), `visibility` (`"private" | "members"`), `sort`, `page`
  - `type PhotographerFilter = z.input<typeof photographerFilterSchema>`
  - `interface PublicPhotographer { userId: string; professionalName: string; country: string; city: string | null; portfolioUrl: string; visibility: "private" | "members"; createdAt: Date; hasVerifiedRelationship: boolean }`
  - `searchPhotographers(db: Db, actor: Actor, settings: Settings, filter: PhotographerFilter): Promise<{ rows: PublicPhotographer[]; total: number }>`
  - `searchPhotographersForStaff(db: Db, filter: PhotographerFilter): Promise<{ rows: PublicPhotographer[]; total: number }>`
  - `listedPhotographerCountries(db: Db): Promise<string[]>`
  - `photographerCountriesForStaff(db: Db): Promise<string[]>`

- [ ] **Step 1: Write the failing tests**

Extend `tests/integration/photographers.test.ts` with helpers and cases:

```ts
import { and, eq } from "drizzle-orm";
import { loadSettings } from "@/lib/domain/settings";
import { searchPhotographers, listedPhotographerCountries, searchPhotographersForStaff } from "@/lib/domain/photographers";
import { actorFor, makeModel, outcome } from "./setup";

let counter = 0;
async function makePhotographer(options: { visibility?: "private" | "members"; suspended?: boolean; revoked?: boolean } = {}) {
  counter += 1;
  const userId = await makeUser({ roles: ["photographer"] });
  const [profile] = await db.insert(schema.photographerProfiles).values({
    userId, professionalName: `Photographer ${counter}`, country: "BG", city: "Sofia",
    portfolioUrl: `https://portfolio-${counter}.example.test`, visibility: options.visibility ?? "members",
  }).returning();
  if (options.suspended) await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, userId));
  if (options.revoked) await db.update(schema.userRoles).set({ revokedAt: new Date() }).where(and(eq(schema.userRoles.userId, userId), eq(schema.userRoles.role, "photographer")));
  return profile!;
}
async function relate(photographerUserId: string, status: "verified" | "pending") {
  const owner = await makeUser({ roles: ["represented_model"] });
  const model = await makeModel(owner);
  await db.insert(schema.professionalRelationships).values({
    userId: photographerUserId, role: "photographer", targetModelId: model.id, kind: "photoshoot",
    startedOn: "2026-01-01", description: "Synthetic photoshoot", status,
  });
}

test("members see only listed, non-suspended photographers with a live role", async () => {
  const visible = await makePhotographer();
  await makePhotographer({ visibility: "private" });
  await makePhotographer({ suspended: true });
  await makePhotographer({ revoked: true });
  const settings = await loadSettings(db);
  const { rows } = await searchPhotographers(db, await actorFor(await makeUser({ roles: ["local_agency"] })), settings, { page: 1 });
  expect(rows.map((row) => row.userId)).toEqual([visible.userId]);
});

test("the relationship filter and badge count only verified relationships", async () => {
  const [verified, pending, none] = [await makePhotographer(), await makePhotographer(), await makePhotographer()];
  await relate(verified.userId, "verified");
  await relate(pending.userId, "pending");
  const settings = await loadSettings(db);
  const actor = await actorFor(await makeUser({ roles: ["local_agency"] }));
  const withVerified = (await searchPhotographers(db, actor, settings, { relationship: "verified", page: 1 })).rows;
  const withoutVerified = (await searchPhotographers(db, actor, settings, { relationship: "none", page: 1 })).rows;
  expect(withVerified.map((row) => row.userId)).toEqual([verified.userId]);
  expect(new Set(withoutVerified.map((row) => row.userId))).toEqual(new Set([pending.userId, none.userId]));
  expect(withVerified[0]!.hasVerifiedRelationship).toBe(true);
  expect(withoutVerified.every((row) => !row.hasVerifiedRelationship)).toBe(true);
});

test("model roles are refused", async () => {
  const settings = await loadSettings(db);
  const modelActor = await actorFor(await makeUser({ roles: ["represented_model"] }));
  expect(await outcome(searchPhotographers(db, modelActor, settings, { page: 1 }))).toBe("role_not_allowed");
});

test("staff see private, suspended and revoked profiles and can filter visibility", async () => {
  const listed = await makePhotographer();
  const privateOne = await makePhotographer({ visibility: "private" });
  await makePhotographer({ suspended: true });
  await makePhotographer({ revoked: true });
  const all = await searchPhotographersForStaff(db, { page: 1 });
  expect(all.total).toBe(4);
  const onlyPrivate = await searchPhotographersForStaff(db, { visibility: "private", page: 1 });
  expect(onlyPrivate.rows.map((row) => row.userId)).toEqual([privateOne.userId]);
  expect(all.rows.some((row) => row.userId === listed.userId)).toBe(true);
});

test("country options come only from listed photographers", async () => {
  await makePhotographer();
  await makePhotographer({ visibility: "private" });
  expect(await listedPhotographerCountries(db)).toEqual(["BG"]);
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/photographers.test.ts`
Expected: FAIL — module `@/lib/domain/photographers` not found.

- [ ] **Step 3: Implement `lib/domain/photographers.ts`**

- `searchPhotographers` calls `authorize(actor, "browse_photographers", settings)` first.
- Shared conditions: `visibility = 'members'`, `exists (select 1 from users u where u.id = user_id and u.suspended_at is null)`, `exists (select 1 from user_roles ur where ur.user_id = user_id and ur.role = 'photographer' and ur.revoked_at is null)`.
- `q` matches `professionalName` contains, escaping `\`, `%`, `_`.
- `country` equality; `city` contains.
- Relationship condition: `exists (select 1 from professional_relationships r where r.user_id = photographer_profiles.user_id and r.role = 'photographer' and r.status = 'verified' and r.target_model_id is not null)` for `verified`; `not (…)` for `none`.
- `hasVerifiedRelationship` is the same `exists` selected as a boolean.
- Order: `name` → `professionalName asc, userId asc`; `newest` → `createdAt desc, professionalName asc`.
- Staff variant uses the same conditions except the visibility/suspension/role predicates, and applies `visibility` when given.
- Grouped paginated select + count, `limit/offset` from `PHOTOGRAPHERS_PER_PAGE`.
- Country helpers use `selectDistinct` over the corresponding visibility set.

- [ ] **Step 4: Run the tests and make them pass**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/photographers.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/photographers.ts tests/integration/photographers.test.ts
git commit -m "feat: photographer search with visibility and relationship filters"
```

---

### Task 6: Model filters and staff query

**Files:**
- Modify: `lib/domain/models.ts`
- Modify: `tests/integration/directory.test.ts`

**Interfaces:**
- Produces:
  - `MODEL_SORTS = ["name", "newest", "reputation"] as const`
  - `modelFilterSchema` with `q`, `country`, `city`, `verifiedWork` (`"1"`), `reviewed` (`"1"`), `workedWithMe` (`"1"`), `sort`, `page`
  - `type ModelFilter = z.input<typeof modelFilterSchema>`
  - `staffModelFilterSchema = modelFilterSchema.omit({ workedWithMe: true }).extend({ visibility: z.enum(["private", "members"]).optional() })`
  - `VisibleModel` gains `verifiedWork: boolean`
  - `interface StaffModel { id: string; slug: string; professionalName: string; country: string; city: string | null; showCity: boolean; visibility: "private" | "members"; userId: string; createdAt: Date; suspended: boolean; verifiedWork: boolean; reviewCount: number }`
  - `searchModels(db, actor, settings, filter: ModelFilter)` (existing name, widened filter)
  - `searchModelsForStaff(db: Db, settings: Settings, filter: z.input<typeof staffModelFilterSchema>)`
  - `listedModelCountries(db: Db): Promise<string[]>`
  - `modelCountriesForStaff(db: Db): Promise<string[]>`

- [ ] **Step 1: Write the failing tests**

Add to the top of `tests/integration/directory.test.ts`: `actorFor, setSetting` to the `./setup` import, and `import { loadSettings } from "@/lib/domain/settings";`. Add to `tests/integration/directory.test.ts` (inside the model profiles describe):

```ts
import { MODEL_DIMENSIONS } from "@/lib/domain/constants";
import { modelReviewsVisible, searchModels, searchModelsForStaff } from "@/lib/domain/models";

async function addCampaign(modelId: string, status: "verified" | "pending") {
  await db.insert(schema.campaignRecords).values({ modelId, title: "Synthetic campaign", category: "editorial", year: 2026, status });
}
async function addModelReviews(modelId: string, scores: number[], status: "published" | "submitted" = "published") {
  for (const score of scores) {
    const reviewer = await makeUser({ roles: ["photographer"] });
    const [relationship] = await db.insert(schema.professionalRelationships).values({
      userId: reviewer, role: "photographer", targetModelId: modelId, kind: "photoshoot", startedOn: "2026-01-01", description: "Synthetic", status: "verified",
    }).returning();
    const [review] = await db.insert(schema.modelReviews).values({
      reviewerId: reviewer, reviewerRole: "photographer", modelId, relationshipId: relationship!.id, title: "Synthetic", body: "Synthetic", status, publishedAt: new Date(),
    }).returning();
    await db.insert(schema.reviewScores).values(MODEL_DIMENSIONS.map((dimension) => ({ modelReviewId: review!.id, dimension, score })));
  }
}

test("the city filter never matches a model who hides their city", async () => {
  const settings = await loadSettings(db);
  const viewer = await actorFor(await makeUser({ roles: ["local_agency"] }));
  const hidden = await makeModel(await makeUser({ roles: ["represented_model"] }));
  const shown = await makeModel(await makeUser({ roles: ["represented_model"] }));
  await db.update(schema.modelProfiles).set({ showCity: true }).where(eq(schema.modelProfiles.id, shown.id));
  const { rows } = await searchModels(db, viewer, settings, { city: "Paris", page: 1 });
  expect(rows.map((row) => row.id)).toEqual([shown.id]);
  expect(hidden.showCity).toBe(false);
});

test("verified work ignores pending campaigns", async () => {
  const settings = await loadSettings(db);
  const viewer = await actorFor(await makeUser({ roles: ["local_agency"] }));
  const verified = await makeModel(await makeUser({ roles: ["represented_model"] }));
  const pending = await makeModel(await makeUser({ roles: ["represented_model"] }));
  await addCampaign(verified.id, "verified");
  await addCampaign(pending.id, "pending");
  const { rows } = await searchModels(db, viewer, settings, { verifiedWork: "1", page: 1 });
  expect(rows.map((row) => row.id)).toEqual([verified.id]);
  expect(rows[0]!.verifiedWork).toBe(true);
});

test("reviewed and reputation are gated by the review-visibility setting", async () => {
  const reviewer = await makeUser({ roles: ["photographer"] });
  const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
  const other = await makeModel(await makeUser({ roles: ["represented_model"] }));
  await addModelReviews(model.id, [5, 5, 5]);
  const viewer = await actorFor(await makeUser({ roles: ["local_agency"] }));
  await setSetting("visibility.model_reviews", "subject_only");
  const closed = await loadSettings(db);
  expect(modelReviewsVisible(closed)).toBe(false);
  const ignored = await searchModels(db, viewer, closed, { reviewed: "1", page: 1 });
  expect(ignored.total).toBe(2);
  const byName = (await searchModels(db, viewer, closed, { sort: "name", page: 1 })).rows.map((row) => row.id);
  const byReputation = (await searchModels(db, viewer, closed, { sort: "reputation", page: 1 })).rows.map((row) => row.id);
  expect(byReputation).toEqual(byName);
  await setSetting("visibility.model_reviews", "eligible_members");
  const open = await loadSettings(db);
  const filtered = await searchModels(db, viewer, open, { reviewed: "1", page: 1 });
  expect(filtered.rows.map((row) => row.id)).toEqual([model.id]);
});
```

Add a staff test:

```ts
test("staff search includes private and suspended models and filters visibility", async () => {
  const settings = await loadSettings(db);
  const listed = await makeModel(await makeUser({ roles: ["represented_model"] }));
  const privateOne = await makeModel(await makeUser({ roles: ["represented_model"] }));
  await db.update(schema.modelProfiles).set({ visibility: "private" }).where(eq(schema.modelProfiles.id, privateOne.id));
  const suspendedOwner = await makeUser({ roles: ["represented_model"] });
  await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspendedOwner));
  await makeModel(suspendedOwner);
  const all = await searchModelsForStaff(db, settings, { page: 1 });
  expect(all.total).toBe(3);
  const onlyPrivate = await searchModelsForStaff(db, settings, { visibility: "private", page: 1 });
  expect(onlyPrivate.rows.map((row) => row.id)).toEqual([privateOne.id]);
  expect(all.rows.some((row) => row.id === listed.id && row.suspended === false)).toBe(true);
});
```

Add the `worked with me` test:

```ts
test("worked with me matches only the viewer's verified photographer relationships", async () => {
  const settings = await loadSettings(db);
  const photographerUser = await makeUser({ roles: ["photographer"] });
  const viewer = await actorFor(photographerUser);
  const worked = await makeModel(await makeUser({ roles: ["represented_model"] }));
  const pending = await makeModel(await makeUser({ roles: ["represented_model"] }));
  for (const [modelId, status] of [[worked.id, "verified"], [pending.id, "pending"]] as const) {
    await db.insert(schema.professionalRelationships).values({
      userId: photographerUser, role: "photographer", targetModelId: modelId, kind: "photoshoot", startedOn: "2026-01-01", description: "Synthetic", status,
    });
  }
  const { rows } = await searchModels(db, viewer, settings, { workedWithMe: "1", page: 1 });
  expect(rows.map((row) => row.id)).toEqual([worked.id]);
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/directory.test.ts`
Expected: FAIL — missing filters/functions.

- [ ] **Step 3: Implement the schema, filters and queries**

- `modelFilterSchema` defaults `sort: "name"`, `page: 1`; all other fields optional.
- `workedWithMe` condition uses the `actor.userId` already available in `searchModels`.
- `reviewed` is added only when `modelReviewsVisible(settings)`.
- Reputation sort uses `COUNTED_REVIEW_STATUSES`, `settings["reputation.minimum_reviews"]`, and falls back to name order when reviews are hidden.
- Add `verifiedWork` to `visibleColumns` as an `exists` over `campaignRecords` with `status = 'verified'`.
- Add `listedModelCountries` (distinct countries among `shown`) and `modelCountriesForStaff` (distinct among all).
- `searchModelsForStaff` selects `StaffModel` columns: profile id/slug/name/country/city/showCity/visibility/userId/createdAt, plus `suspended` from `users`, `verifiedWork`, and a `reviewCount` subquery. It applies `visibility` when given, ignores `showCity` for the city filter, and always honours `reviewed`.
- Keep `modelBySlug` behaviour; it may return the extra `verifiedWork` field.

- [ ] **Step 4: Run the tests and make them pass**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/directory.test.ts`
Expected: PASS. Existing model tests must still pass, including the hidden-profile test and `role_not_allowed` for freelance models.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/models.ts tests/integration/directory.test.ts
git commit -m "feat: model filters for city, verified work, reviews and relationships"
```

---

### Task 7: Member models page filters

**Files:**
- Modify: `app/app/models/page.tsx`
- Modify: `messages/en/profile.ts`
- Modify: `messages/en/directory.ts`

**Interfaces:**
- Consumes: `modelFilterSchema`, `searchModels`, `listedModelCountries`, `modelReviewsVisible`; `modelFacetKeys`, `facetSpec`, `activeFacets`, `readFilter`; `FilterPanel`.
- Produces: the filterable member models list.

- [ ] **Step 1: Add message keys**

In `messages/en/directory.ts` add shared labels:

```ts
verifiedWork: "Has verified work",
workedWithMe: "Worked with me",
relationshipVerified: "Has a verified relationship",
```

Under `sorts` add `newest: "Newest"`.

In `messages/en/profile.ts` add under `models`:

```ts
verifiedWork: "Verified work",
verifiedRelationship: "Verified relationship",
```

- [ ] **Step 2: Rewrite `app/app/models/page.tsx`**

- `const { actor, settings } = await requireCapability("browse_models")`.
- `const filter = readFilter(modelFilterSchema, query)`.
- `const keys = modelFacetKeys(actor.activeRoles.length ? actor.activeRoles : actor.roles)`.
- Fetch rows with `searchModels(getDb(), actor, settings, filter)` and countries with `listedModelCountries(getDb())`.
- Build `facets` from `keys` excluding `"search"` through `facetSpec(key, label, options, facetValue(filter, key))`. Labels: `search`, `apply` from `profile.models`; `country`, `city`, `market`, `kind`, `booking`, `state`, `reviewed`, `verifiedWork`, `workedWithMe`, `sort`, `any`, `moreFilters` from `directory`. Sort options include `reputation` only when `modelReviewsVisible(settings)`; drop the `reviewed` key and the reputation option when reviews are hidden.
- Render `<FilterPanel action="/app/models" search={{ name: "q", label: t("search"), value: filter.q }} facets={facets} summary={d("moreFilters")} applyLabel={t("apply")} anyLabel={d("any")} open={activeFacets(filter, keys)} />`.
- Keep the results count, Clear link (`Boolean(filter.q) || activeFacets(filter, keys)`), empty state, rows and pagination.
- Rows show the existing name/place; add `<Chip>{t("verifiedWork")}</Chip>` when `model.verifiedWork`.
- When `filter.sort === "reputation"` and reviews are visible, render the existing sort note with the minimum-review setting.

- [ ] **Step 3: Verify**

Run: `bun run typecheck && bun run lint && bun test tests/unit`
Expected: PASS. Read the Next.js 16 docs first if any page API is unfamiliar.

- [ ] **Step 4: Commit**

```bash
git add app/app/models/page.tsx messages/en/profile.ts messages/en/directory.ts
git commit -m "feat: role-aware filters on the member models list"
```

---

### Task 8: Member photographers list and navigation

**Files:**
- Create: `app/app/photographers/page.tsx`
- Modify: `components/site/member-shell.tsx`
- Modify: `messages/en/profile.ts`
- Modify: `messages/en/directory.ts`

**Interfaces:**
- Consumes: `photographerFilterSchema`, `searchPhotographers`, `listedPhotographerCountries`; `photographerFacetKeys`; `FilterPanel`.
- Produces: `/app/photographers` behind `browse_photographers`.

- [ ] **Step 1: Add message keys**

Add a `photographers` block to `messages/en/profile.ts`:

```ts
photographers: {
  title: "Photographers",
  intro: "Professional profiles that members have chosen to show. Only photographers who have chosen to be listed appear here.",
  search: "Professional name",
  results: "{count, plural, =0 {No photographers} one {# photographer} other {# photographers}}",
  empty: "No photographer matches this search",
  emptyBody: "Try fewer filters or another spelling.",
  portfolio: "Portfolio",
  verifiedRelationship: "Verified relationship",
  sorts: { name: "Name", newest: "Newest" },
},
```

The photographers page uses `profile.photographers.sorts`; the models page keeps using `directory.sorts` so no key is defined twice.

- [ ] **Step 2: Create the page**

- `const { actor, settings } = await requireCapability("browse_photographers")`.
- Parse with `readFilter(photographerFilterSchema, query)`; fetch `searchPhotographers(getDb(), actor, settings, filter)` and `listedPhotographerCountries(getDb())`.
- Facets from `photographerFacetKeys(...)` through `facetSpec` with `facetValue(filter, key)`. Labels: `search`, `results`, `empty`, `emptyBody`, `verifiedRelationship`, `sorts` from `profile.photographers`; `country`, `city`, `relationshipVerified`, `sort`, `any`, `moreFilters` from `directory`.
- Rows: professional name, city/country (skip empty city), `<Chip>{t("verifiedRelationship")}</Chip>` when `hasVerifiedRelationship`, and the portfolio host as `<a className="link" href={portfolioUrl} target="_blank" rel="noopener noreferrer nofollow">{new URL(portfolioUrl).hostname.replace(/^www\./, "")}</a>`.
- Empty state and `Pagination` with `withQuery("/app/photographers", query, { page })`.

- [ ] **Step 3: Add navigation**

In `components/site/member-shell.tsx`:

- Research group: after the models item, add `...item("/app/photographers", t("photographers"), can(actor, "browse_photographers", settings))`.
- Phone tab candidates: add `...tab("/app/photographers", m("tabs.photographers"), "people", can(actor, "browse_photographers", settings))`.
- Add `nav.photographers` to `messages/en/app.ts` and `tabs.photographers` to `messages/en/member.ts`.

- [ ] **Step 4: Verify**

Run: `bun run typecheck && bun run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/app/photographers/page.tsx components/site/member-shell.tsx messages/en
git commit -m "feat: member photographers list with filters"
```

---

### Task 9: Admin model records page

**Files:**
- Create: `app/admin/models/page.tsx`
- Modify: `components/site/admin-shell.tsx`
- Modify: `messages/en/admin.ts`

**Interfaces:**
- Consumes: `requireStaff("users")`, `getSettings`, `staffModelFilterSchema`, `searchModelsForStaff`, `modelCountriesForStaff`, `QueueFilters`, `QueuePages`, `DataTable`.
- Produces: `/admin/models` linked from Records.

- [ ] **Step 1: Add messages**

In `messages/en/admin.ts`:

- `nav.models: "Models"`, `nav.photographers: "Photographers"`.
- A `models` block with `title`, `intro`, `name`, `place`, `visibility`, `account`, `work`, `reviews`, `created`, `suspended`, `active`, `visible`, `hidden`, `verified`, `notVerified`.

- [ ] **Step 2: Create the page**

- `await requireStaff("users")`; parse with `readFilter(staffModelFilterSchema, query)`.
- Fetch `searchModelsForStaff(getDb(), await getSettings(), filter)` and `modelCountriesForStaff(getDb())`, importing `getSettings` from `@/lib/auth/session`.
- `QueueFilters` selects: country (`countryName` labels sorted), city as an `inputs` text field, visibility (Private / Members), verifiedWork (Yes), reviewed (Yes), sort (Name / Newest / Reputation). Use `common("all")` as the empty option; `QueueFilters` supplies it.
- `DataTable` columns: professional name, place, visibility, owning account as a link to `/admin/users/{userId}`, verified work badge, review count, created date, suspension badge. Never select or render `model_private`.
- `QueuePages path="/admin/models"`.

- [ ] **Step 3: Add the Records link**

In `components/site/admin-shell.tsx`: add `"models"` to `Key`, map it to `users` in `AREAS`, and add it to `RECORDS` before `users`.

- [ ] **Step 4: Verify**

Run: `bun run typecheck && bun run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/admin/models/page.tsx components/site/admin-shell.tsx messages/en/admin.ts
git commit -m "feat: admin model profile records with filters"
```

---

### Task 10: Admin photographer records page

**Files:**
- Create: `app/admin/photographers/page.tsx`
- Modify: `components/site/admin-shell.tsx`
- Modify: `messages/en/admin.ts`

**Interfaces:**
- Consumes: `searchPhotographersForStaff`, `photographerCountriesForStaff`, `QueueFilters`, `QueuePages`, `DataTable`.
- Produces: `/admin/photographers` linked from Records.

- [ ] **Step 1: Add messages**

In `messages/en/admin.ts` add a `photographers` block: `title`, `intro`, `name`, `place`, `portfolio`, `visibility`, `account`, `relationship`, `hasRelationship`, `noRelationship`, `created`, `suspended`.

- [ ] **Step 2: Create the page**

- `await requireStaff("users")`; parse with `readFilter(photographerFilterSchema, query)`.
- Fetch `searchPhotographersForStaff(getDb(), filter)` and `photographerCountriesForStaff(getDb())`.
- `QueueFilters` selects: country, city text, visibility (Private / Members), relationship (Has verified / None), sort (Name / Newest).
- `DataTable` columns: professional name, place, portfolio host, visibility, owning account link, relationship badge, created date, suspension badge.
- `QueuePages path="/admin/photographers"`.

- [ ] **Step 3: Add the Records link**

In `components/site/admin-shell.tsx`: add `"photographers"` to `Key`, map it to `users`, and add it to `RECORDS` after `models`.

- [ ] **Step 4: Verify**

Run: `bun run typecheck && bun run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/admin/photographers/page.tsx components/site/admin-shell.tsx messages/en/admin.ts
git commit -m "feat: admin photographer records with filters"
```

---

### Task 11: Exposure checks and full verification

**Files:**
- Modify: `tests/e2e/exposure.spec.ts`

**Interfaces:**
- Consumes: the pages and capabilities from Tasks 1–10.

- [ ] **Step 1: Extend the exposure routes**

In `tests/e2e/exposure.spec.ts`:

- Add `/app/photographers` to the member `check(...)` path list.
- Add a records-staff visitor: register, `grantStaff(email, "membership_reviewer")`, `turnOnTwoFactor(page)`, then check `/admin/models` and `/admin/photographers` with the same secret filter.

- [ ] **Step 2: Run the full verification**

Run:

```bash
bun run typecheck
bun run lint
bun test tests/unit
TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration
```

Expected: all pass.

Run the browser suite only when a build and database are available:

```bash
bun run build
bun run test:e2e
```

Expected: PASS, including the extended exposure checks.

- [ ] **Step 3: Commit**

```bash
git add tests/e2e/exposure.spec.ts
git commit -m "test: model and photographer pages expose no private data"
```

### Task 12: Playwright role-aware filter flow

**Files:**
- Create: `tests/e2e/filters.spec.ts`
- Modify: `tests/e2e/fixtures.ts`

**Interfaces:**
- Consumes: `newEmail`, `newVisitor`, `register`, `signIn`, `turnOnTwoFactor` from `tests/e2e/helpers`; `sql`, `grantStaff`, `setSetting` from `tests/e2e/fixtures`; `ROLE_PRODUCT`, `MemberRole` from `@/lib/domain/constants`.
- Produces fixture helpers:
  - `grantRole(email: string, role: MemberRole): Promise<void>` — inserts the role and an active membership for its product.
  - `sampleModelProfile(ownerEmail: string, options?: { city?: string; showCity?: boolean; visibility?: "private" | "members" }): Promise<{ id: string; slug: string; name: string }>`
  - `samplePhotographerProfile(ownerEmail: string, options?: { visibility?: "private" | "members" }): Promise<{ userId: string; name: string }>`
  - `sampleCampaign(modelId: string, status: "verified" | "pending"): Promise<void>`
  - `sampleRelationship(reviewerEmail: string, modelId: string, status: "verified" | "pending"): Promise<void>`

- [ ] **Step 1: Add fixture helpers**

Follow the existing `sampleAgency` and `grantStaff` style: raw `sql` inserts, unique names/slugs from `randomUUID().slice(0, 6)`, and no cleanup (staging accounts use the `staging-e2e-` prefix via `newEmail` and are removed by `scripts/staging-cleanup.ts --apply`). Model profiles also need a `model_private` row with a synthetic date of birth.

- [ ] **Step 2: Write the failing flow spec**

Create `tests/e2e/filters.spec.ts` with five tests. Seed unique people per test so staging runs do not collide.

1. **Agency filters models by verified work, city and review visibility.**
   - Register an agency member; `grantRole(email, "local_agency")`.
   - Create three models: one with a verified campaign, one with a pending campaign, one with `showCity: true`. All three `visibility: "members"`.
   - `/app/models` shows the folded "Filters and order" panel and the "Has verified work" checkbox.
   - `?verifiedWork=1` shows only the verified-work model.
   - `?city=Paris` shows only the `showCity` model.
   - `setSetting("visibility.model_reviews", "subject_only")`; reload `/app/models` — no "Has published reviews" control and no "Average review score" sort option; `?reviewed=1` does not reduce the list.
2. **A photographer finds models they have worked with.**
   - Register and `grantRole(email, "photographer")`.
   - One model with a verified relationship from this photographer, one with a pending relationship.
   - `/app/models?workedWithMe=1` shows only the verified one.
3. **A model cannot open either list.**
   - Register and `grantRole(email, "represented_model")`.
   - `/app/models` and `/app/photographers` both redirect away from those paths.
   - The member menu has no "Models" or "Photographers" links.
4. **The photographers list respects visibility, role and relationship.**
   - Register and `grantRole(email, "local_agency")`.
   - Create: a listed photographer with a verified relationship, a listed photographer with only a pending relationship, a private photographer, a suspended photographer, and one whose photographer role is revoked.
   - `/app/photographers` shows exactly the first two.
   - `?relationship=verified` shows only the first.
5. **Staff see private and suspended records in admin.**
   - Register, `grantStaff(email, "membership_reviewer")`, `turnOnTwoFactor(page)`.
   - Create a private and a suspended model, and a private and a suspended photographer.
   - `/admin/models` shows both models; the Visibility filter set to Private shows only the private one.
   - `/admin/photographers` shows both photographers; the Visibility filter set to Private shows only the private one.

- [ ] **Step 3: Run locally and watch it fail, then pass**

Run:

```bash
bun run build
bunx playwright test tests/e2e/filters.spec.ts
```

Expected first run: FAIL on the new routes/controls. After Tasks 1–10 are in place: PASS. The local run uses `E2E_DATABASE_URL`; migrate that database with the same migrations.

- [ ] **Step 4: Run against staging**

Deploy the branch to the staging project first — the staging browser tests run against the deployed site, not the local build. Then:

```bash
bunx playwright test -c playwright.staging-e2e.config.ts tests/e2e/filters.spec.ts
```

`VERCEL_BYPASS` comes from `.env.local`. Expected: PASS. Afterwards list leftover synthetic accounts with `bun run scripts/staging-cleanup.ts`.

- [ ] **Step 5: Commit**

```bash
git add tests/e2e/filters.spec.ts tests/e2e/fixtures.ts
git commit -m "test: playwright flow for role-aware model and photographer filters"
```

---

## Self-Review Notes

- Spec coverage: facet-by-role table → Tasks 1, 7, 8; shared panel and agency migration → Task 2; capability → Task 3; photographer visibility schema → Task 4; photographer domain → Task 5; model facets, worked-with-me, staff query → Task 6; admin pages → Tasks 9, 10; exposure and full verification → Task 11; Playwright role-aware flow (local and staging) → Task 12.
- Type consistency: `FacetSpec` is defined once in `lib/ui/facets.ts`; `FilterPanel` consumes it. `searchModels` keeps its name and widens its filter type. Staff queries are `searchModelsForStaff(db, settings, filter)` and `searchPhotographersForStaff(db, filter)`.
- Review Focus: each line is pinned by a test in Tasks 5 or 6, except the capability bypass (Task 3 matrix test plus Task 5's `role_not_allowed` test).
