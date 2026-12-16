# Admin Queue Filters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a date range to every administration queue page and a “Waiting for action” view wherever a queue mixes waiting and finished items, using the same predicates as the admin overview.

**Architecture:** One exported `WAITING_WHERE` map in `lib/domain/waiting.ts` feeds both the overview counts and the queue queries. A small `lib/domain/queue-filters.ts` turns from/to days and the reader's time zone into a column predicate and reads valid days from the URL. `QueueFilters` renders the date pair; Support and Data requests gain a `waiting` status option that means “not closed”.

**Tech Stack:** Next.js 16 App Router (server components), TypeScript, Drizzle ORM/Postgres, next-intl, bun test.

**Spec:** `docs/superpowers/specs/2026-12-16-profile-pictures-and-queue-filters-design.md`

## Global Constraints

- English is the only locale; add copy to `messages/en/` only.
- Do not add code comments (global instruction). Clear names only.
- This Next.js version has breaking changes. Read `node_modules/next/dist/docs/` before writing page code (see `AGENTS.md`).
- Dates are calendar days in the administrator's time zone, and the `to` day is inclusive. Copy the audit log's SQL shape.
- A malformed `from` or `to` is ignored; it never becomes a 500 or an empty page.
- Defaults are unchanged. No page changes what it shows until a filter is used.
- One waiting control per page. Never add a second control that can contradict the status select.
- Pagination and the tab parameters survive every filter through `withQuery`.
- PostgreSQL test database: `TEST_DATABASE_URL` must contain "test" in its name. With the repo's docker container:
  ```bash
  docker compose up -d db
  docker exec -i "$(docker compose ps -q db)" psql -U mad -d postgres -c 'create database mad_test' || true
  TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run db:migrate
  ```
- Run unit tests with `bun test tests/unit`; integration with `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration`; types with `bun run typecheck`; lint with `bun run lint`.

## Review Focus

1. **A finished queue with a date range** — `status=closed` plus a range must still return the closed items in it; the date filter must not force the waiting set.
2. **A malformed day in the address** — `?from=yesterday` is ignored; the page renders with the other filters intact.
3. **The end of the range is today in the admin's zone** — an item created this morning in `Europe/Sofia` is inside `to=today`, not outside it.
4. **The waiting view on Support and Data requests** — it includes `open` and `in_progress`, excludes `closed`, and matches the overview count.
5. **A page with a tab (`type`, `view`)** — applying a date or waiting filter keeps the tab and pagination.

---

### Task 1: One definition of “waiting”

**Files:**
- Modify: `lib/domain/waiting.ts`
- Test: `tests/integration/queue-filters.test.ts` (create)

**Interfaces:**
- Produces: `WAITING_WHERE: Record<WaitingKind, (db: Db) => SQL | undefined>` with kinds `application`, `guardianCheck`, `claim`, `relationship`, `campaign`, `agencyReview`, `modelReview`, `reviewResponse`, `dispute`, `appeal`, `report`, `abuseReport`, `supportCase`, `dataRequest`.
- `waitingWork` keeps its signature and counts.

- [ ] **Step 1: Write the failing test**

Create `tests/integration/queue-filters.test.ts`:

```ts
import { beforeEach, describe, expect, test } from "bun:test";
import { schema } from "@/lib/db";
import { waitingWork } from "@/lib/domain/waiting";
import { db, makeUser, reset } from "./setup";

beforeEach(async () => {
  await reset();
});

describe("overview counts", () => {
  test("each queue counts only its waiting rows", async () => {
    const user = await makeUser();
    await db.insert(schema.applications).values({ userId: user, role: "freelance_model", status: "submitted", submittedAt: new Date() });
    await db.insert(schema.supportCases).values({ userId: user, topic: "other", subject: "Open", status: "open" });
    await db.insert(schema.supportCases).values({ userId: user, topic: "other", subject: "Closed", status: "closed" });
    await db.insert(schema.dataRequests).values({ userId: user, kind: "correction", details: "Fix my name", status: "open" });
    await db.insert(schema.dataRequests).values({ userId: user, kind: "correction", details: "Done", status: "closed" });

    const work = await waitingWork(db, ["applications", "support", "privacy"]);
    expect(Object.fromEntries(work.map((row) => [row.queue, row.count]))).toEqual({ applications: 1, support: 1, privacy: 1 });
  });
});
```

The queue-agreement assertions are added in Tasks 3 and 4, after those filters exist.

- [ ] **Step 2: Run it to verify it fails**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/queue-filters.test.ts`
Expected: FAIL; `supportQueue` does not accept `waiting` and the filter objects lack `timeZone`.

- [ ] **Step 3: Export the predicates**

In `lib/domain/waiting.ts`, replace the inline conditions in `QUEUES` with one map:

```ts
export type WaitingKind = "application" | "guardianCheck" | "claim" | "relationship" | "campaign" | "agencyReview" | "modelReview" | "reviewResponse" | "dispute" | "appeal" | "report" | "abuseReport" | "supportCase" | "dataRequest";

export const WAITING_WHERE: Record<WaitingKind, (db: Db) => SQL | undefined> = {
  application: () => eq(applications.status, "submitted"),
  guardianCheck: (db) => and(
    eq(verificationRecords.kind, "guardian"), eq(verificationRecords.status, "pending"),
    inArray(verificationRecords.guardianRelationshipId, db.select({ id: guardianRelationships.id }).from(guardianRelationships).where(eq(guardianRelationships.status, "consented"))),
  ),
  claim: () => eq(agencyClaims.status, "pending"),
  relationship: () => eq(professionalRelationships.status, "pending"),
  campaign: () => eq(campaignRecords.status, "pending"),
  agencyReview: () => eq(agencyReviews.status, "submitted"),
  modelReview: () => eq(modelReviews.status, "submitted"),
  reviewResponse: () => eq(reviewResponses.status, "in_moderation"),
  dispute: () => ne(reviewDisputes.status, "decided"),
  appeal: () => ne(reviewAppeals.status, "decided"),
  report: () => inArray(financialReports.status, ["submitted", "amended", "disputed"]),
  abuseReport: () => ne(abuseReports.status, "closed"),
  supportCase: () => ne(supportCases.status, "closed"),
  dataRequest: () => ne(dataRequests.status, "closed"),
};
```

`QUEUES` calls `WAITING_WHERE.<kind>(db)` in the same places the inline conditions were; nothing else changes.

- [ ] **Step 4: Run the existing overview tests**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/administration.test.ts`
Expected: PASS; the overview counts are unchanged.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/waiting.ts tests/integration/queue-filters.test.ts
git commit -m "refactor: one definition of waiting work"
```

---

### Task 2: Date range helper and URL reader

**Files:**
- Create: `lib/domain/queue-filters.ts`
- Test: `tests/unit/queue-filters.test.ts` (create)

**Interfaces:**
- Produces:
  - `interface DayRange { from?: string; to?: string }`
  - `readDays(query: Query): DayRange` — keeps only valid ISO days.
  - `dayWhere(column: PgColumn, days: DayRange, timeZone: string): SQL | undefined` — `column >= from 00:00` and `column < to+1 day 00:00`, both in `timeZone`.

- [ ] **Step 1: Write the failing unit test**

```ts
import { expect, test } from "bun:test";
import { readDays } from "@/lib/domain/queue-filters";

test("readDays keeps real days and ignores the rest", () => {
  expect(readDays({ from: "2026-03-01", to: "2026-03-31" })).toEqual({ from: "2026-03-01", to: "2026-03-31" });
  expect(readDays({ from: "yesterday", to: "2026-02-31" })).toEqual({ from: undefined, to: undefined });
  expect(readDays({})).toEqual({ from: undefined, to: undefined });
});

test("readDays ignores an empty value", () => {
  expect(readDays({ from: "", to: "" })).toEqual({ from: undefined, to: undefined });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `bun test tests/unit/queue-filters.test.ts`
Expected: FAIL, module missing.

- [ ] **Step 3: Implement the helper**

```ts
import "server-only";
import { and, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { isIsoDate } from "./dates";
import { one, type Query } from "@/lib/ui/query";

export interface DayRange { from?: string; to?: string }

export const readDays = (query: Query): DayRange => {
  const day = (key: string): string | undefined => {
    const value = one(query, key);
    return value && isIsoDate(value) ? value : undefined;
  };
  return { from: day("from"), to: day("to") };
};

export const dayWhere = (column: PgColumn, days: DayRange, timeZone: string): SQL | undefined => and(
  days.from ? sql`${column} >= (${days.from}::date::timestamp at time zone ${timeZone})` : undefined,
  days.to ? sql`${column} < ((${days.to}::date + 1)::timestamp at time zone ${timeZone})` : undefined,
);
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test tests/unit/queue-filters.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/queue-filters.ts tests/unit/queue-filters.test.ts
git commit -m "feat: shared queue date filter"
```

---

### Task 3: Date inputs in the shared filter panel and the applications queue

**Files:**
- Modify: `components/admin/filters.tsx:9-63`
- Modify: `messages/en/admin.ts` (`common`)
- Modify: `lib/domain/applications.ts:266-279`
- Modify: `app/admin/applications/page.tsx:16-34`
- Modify: `tests/integration/queue-filters.test.ts`

**Interfaces:**
- Produces: `QueueFilters` accepts `dates?: boolean`; `applicationQueue` filter gains `from?: string; to?: string; timeZone: string`.

- [ ] **Step 1: Add copy**

In `messages/en/admin.ts` under `common`, add `from: "From"`, `to: "To"`, `waiting: "Waiting for action"`.

- [ ] **Step 2: Write the failing test**

Append to `tests/integration/queue-filters.test.ts`:

```ts
describe("application date range", () => {
  test("from and to select the submitted day, and to is inclusive", async () => {
    const user = await makeUser();
    const today = new Date("2026-03-10T12:00:00Z");
    const old = new Date("2026-02-01T12:00:00Z");
    await db.insert(schema.applications).values({ userId: user, role: "freelance_model", status: "submitted", submittedAt: today });
    await db.insert(schema.applications).values({ userId: user, role: "photographer", status: "submitted", submittedAt: old });

    const range = { from: "2026-03-10", to: "2026-03-10", timeZone: "UTC", page: 1 };
    expect((await applicationQueue(db, range)).total).toBe(1);
    expect((await applicationQueue(db, { ...range, from: "2026-03-11", to: undefined })).total).toBe(0);
    expect((await applicationQueue(db, { ...range, from: undefined, to: "2026-02-01" })).total).toBe(1);
  });

  test("the range is read in the administrator's time zone", async () => {
    const user = await makeUser();
    await db.insert(schema.applications).values({ userId: user, role: "freelance_model", status: "submitted", submittedAt: new Date("2026-03-10T22:30:00Z") });
    expect((await applicationQueue(db, { from: "2026-03-11", to: "2026-03-11", timeZone: "Europe/Sofia", page: 1 })).total).toBe(1);
    expect((await applicationQueue(db, { from: "2026-03-11", to: "2026-03-11", timeZone: "UTC", page: 1 })).total).toBe(0);
  });

  test("the overview count matches the queue", async () => {
    await db.insert(schema.applications).values({ userId: await makeUser(), role: "freelance_model", status: "submitted", submittedAt: new Date() });
    const [work] = await waitingWork(db, ["applications"]);
    expect((await applicationQueue(db, { status: "submitted", page: 1, timeZone: "UTC" })).total).toBe(work!.count);
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/queue-filters.test.ts`
Expected: FAIL, `applicationQueue` ignores the days.

- [ ] **Step 4: Add the dates prop**

In `components/admin/filters.tsx`, extend the props with `dates?: boolean` (default false) and render two date inputs before `inputs`:

```tsx
{dates ? (
  <>
    <label className="space-y-1.5"><span className="block text-sm">{t("from")}</span><input name="from" type="date" defaultValue={one(query, "from")} className="control" /></label>
    <label className="space-y-1.5"><span className="block text-sm">{t("to")}</span><input name="to" type="date" defaultValue={one(query, "to")} className="control" /></label>
  </>
) : null}
```

- [ ] **Step 5: Filter the applications query and page**

- `applicationQueue` filter type: add `from?: string; to?: string; timeZone: string`; include `dayWhere(applications.submittedAt, filter, filter.timeZone)` in the `where`.
- `app/admin/applications/page.tsx`: `const days = readDays(query);` pass `...days` and `timeZone: actor.timeZone` to `applicationQueue`; pass `dates` to `QueueFilters`.

- [ ] **Step 6: Run the test and typecheck**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/queue-filters.test.ts && bun run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add components/admin/filters.tsx messages/en/admin.ts lib/domain/applications.ts app/admin/applications/page.tsx tests/integration/queue-filters.test.ts
git commit -m "feat: filter applications by submitted date"
```

---

### Task 4: Support and Data requests get the waiting view

**Files:**
- Modify: `lib/domain/support.ts:57-70`
- Modify: `lib/domain/privacy.ts:125-134`
- Modify: `app/admin/support/page.tsx:15-27`
- Modify: `app/admin/privacy/page.tsx:19-34`
- Modify: `tests/integration/queue-filters.test.ts`

**Interfaces:**
- Consumes: `dayWhere` and `readDays` from Task 2.
- Produces: `supportQueue` and `requestQueue` accept `status: QueueStatus | "waiting"`, plus `from?: string; to?: string; timeZone: string`; `waiting` means “not closed”.

- [ ] **Step 1: Write the failing tests**

Append:

```ts
describe("waiting option and dates on support and data requests", () => {
  test("waiting includes open and in progress, excludes closed, and honours dates", async () => {
    const user = await makeUser();
    const now = new Date("2026-03-10T12:00:00Z");
    await db.insert(schema.supportCases).values({ userId: user, topic: "other", subject: "Open", status: "open", createdAt: now });
    await db.insert(schema.supportCases).values({ userId: user, topic: "other", subject: "Working", status: "in_progress", createdAt: now });
    await db.insert(schema.supportCases).values({ userId: user, topic: "other", subject: "Closed", status: "closed", createdAt: now });
    const waiting = await supportQueue(db, { status: "waiting", page: 1, timeZone: "UTC" });
    expect(waiting.total).toBe(2);
    expect((await supportQueue(db, { status: "closed", page: 1, timeZone: "UTC" })).total).toBe(1);
    expect((await supportQueue(db, { status: "waiting", page: 1, timeZone: "UTC", from: "2026-03-11" })).total).toBe(0);
    const [work] = await waitingWork(db, ["support"]);
    expect(waiting.total).toBe(work!.count);
  });

  test("data requests use the same waiting meaning", async () => {
    const user = await makeUser();
    const staffActor = await actorFor(staff);
    await db.insert(schema.dataRequests).values({ userId: user, kind: "correction", details: "A", status: "open" });
    await db.insert(schema.dataRequests).values({ userId: user, kind: "restriction", details: "B", status: "in_progress" });
    await db.insert(schema.dataRequests).values({ userId: user, kind: "correction", details: "C", status: "closed" });
    expect((await requestQueue(db, staffActor, { status: "waiting", page: 1, timeZone: "UTC" })).total).toBe(2);
    expect((await requestQueue(db, staffActor, { status: "closed", page: 1, timeZone: "UTC" })).total).toBe(1);
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/queue-filters.test.ts`
Expected: FAIL, `waiting` is not an accepted status and the filters lack dates.

- [ ] **Step 3: Extend both queries**

Support:

```ts
filter.status === "waiting" ? ne(supportCases.status, "closed") : filter.status ? eq(supportCases.status, filter.status) : undefined,
dayWhere(supportCases.createdAt, filter, filter.timeZone),
```

Change the filter type to `{ status?: QueueStatus | "waiting"; topic?: SupportTopic; q?: string; page: number; from?: string; to?: string; timeZone: string }`.

Privacy does the same on `dataRequests.status` and `dataRequests.createdAt`, keeping the existing export-kind default.

- [ ] **Step 4: Add the option and dates to both pages**

For each page: `const days = readDays(query);` pass `...days` and `timeZone: actor.timeZone`; add `{ value: "waiting", label: common("waiting") }` as the first status option; pass `dates` to `QueueFilters`. Keep the existing default (none selected, so all statuses).

- [ ] **Step 5: Run the tests and typecheck**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/queue-filters.test.ts && bun run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/domain/support.ts lib/domain/privacy.ts app/admin/support/page.tsx app/admin/privacy/page.tsx tests/integration/queue-filters.test.ts
git commit -m "feat: waiting view and dates for support and data requests"
```

---

### Task 5: Dates on reports and abuse reports

**Files:**
- Modify: `lib/domain/reports.ts:367-380`
- Modify: `lib/domain/cases.ts:241-260`
- Modify: `app/admin/reports/page.tsx:15-32`
- Modify: `app/admin/abuse/page.tsx:27-42`

**Interfaces:**
- Consumes: `dayWhere`, `readDays`.
- Produces: `reportQueue` and `abuseQueue` accept `from?: string; to?: string; timeZone: string`. Their existing `waiting`/`open` options already mean waiting and stay the only waiting control.

- [ ] **Step 1: Add the date predicates**

Reports: `dayWhere(financialReports.submittedAt, filter, filter.timeZone)` in the `where`. Abuse: `dayWhere(abuseReports.createdAt, filter, filter.timeZone)`.

- [ ] **Step 2: Wire both pages**

Each page: `const days = readDays(query);`, pass `...days` and `timeZone: actor.timeZone`, and add `dates` to `QueueFilters`.

- [ ] **Step 3: Verify**

Run: `bun run typecheck && TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/domain/reports.ts lib/domain/cases.ts app/admin/reports/page.tsx app/admin/abuse/page.tsx
git commit -m "feat: date filters for reports and abuse queues"
```

---

### Task 6: Dates on relationships, campaigns, reviews and replies

**Files:**
- Modify: `lib/domain/relationships.ts:89-98`
- Modify: `lib/domain/models.ts:69-76`
- Modify: `lib/domain/reviews.ts:368-380`, `:377-390`
- Modify: `app/admin/relationships/page.tsx:27-95`
- Modify: `app/admin/reviews/page.tsx:28-80`

**Interfaces:**
- Produces, with `from?: string; to?: string; timeZone: string` added to each:
  - `relationshipQueue(db, filter: { status?: (typeof RELATIONSHIP_QUEUE)[number]; page: number; from?: string; to?: string; timeZone: string })`
  - `campaignQueue(db, filter: { from?: string; to?: string; timeZone: string })`
  - `moderationQueue(db, type: ReviewType, filter: { status?: ReviewStatus; page: number; from?: string; to?: string; timeZone: string })`
  - `pendingResponses(db, filter: { from?: string; to?: string; timeZone: string })`

- [ ] **Step 1: Change the signatures and add predicates**

- `relationshipQueue`: `dayWhere(professionalRelationships.createdAt, filter, filter.timeZone)`.
- `campaignQueue`: `dayWhere(campaignRecords.createdAt, filter, filter.timeZone)`.
- `moderationQueue`: `dayWhere(tableOf(type).submittedAt, filter, filter.timeZone)`.
- `pendingResponses`: `dayWhere(reviewResponses.createdAt, filter, filter.timeZone)`.

Update every caller in the two admin pages and anywhere else TypeScript finds.

- [ ] **Step 2: Wire both pages**

`Relationships` and `Campaigns` components receive `query`; each reads `readDays(query)`, passes the days and `actor.timeZone`, and renders `QueueFilters` with `dates` (Campaigns gets its first `QueueFilters`; the relationships tab keeps its status select). `Queue` and `Replies` in the reviews page do the same; Replies gets a `QueueFilters` with dates only.

- [ ] **Step 3: Verify**

Run: `bun run typecheck && TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/domain/relationships.ts lib/domain/models.ts lib/domain/reviews.ts app/admin/relationships/page.tsx app/admin/reviews/page.tsx
git commit -m "feat: date filters for relationships, campaigns, reviews and replies"
```

---

### Task 7: Dates on claims, guardian checks and cases

**Files:**
- Modify: `app/admin/claims/page.tsx:10-24`
- Modify: `app/admin/verification/page.tsx:11-25`
- Modify: `lib/domain/cases.ts:172-200`, `:200-240`
- Modify: `app/admin/cases/page.tsx:28-95`

**Interfaces:**
- Produces: `caseQueue(db, filter: { from?: string; to?: string; timeZone: string })` and `decidedCases(db, filter: { from?: string; to?: string; timeZone: string; page: number })`; claims and guardian checks get their date predicate inline.

- [ ] **Step 1: Add the case predicates**

- `caseQueue`: `dayWhere(reviewDisputes.createdAt, filter, filter.timeZone)` and `dayWhere(reviewAppeals.createdAt, filter, filter.timeZone)` in the two queries.
- `decidedCases`: `dayWhere(reviewDisputes.decidedAt, filter, filter.timeZone)`.

- [ ] **Step 2: Wire the pages**

- Claims: accept `searchParams`, read days, add `dayWhere(agencyClaims.createdAt, days, actor.timeZone)` to the existing `where`, and render `QueueFilters` with `dates` and no selects (`search={false}`).
- Guardian checks: accept `searchParams`, read days, add `dayWhere(verificationRecords.createdAt, days, actor.timeZone)`, render `QueueFilters` with `dates`.
- Cases: `OpenCases` and `Decided` receive `query`; read days, pass them with `actor.timeZone`, and render `QueueFilters` with `dates` (OpenCases gets its first filter bar; Decided too).

- [ ] **Step 3: Verify**

Run: `bun run typecheck && bun run lint && TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add app/admin/claims/page.tsx app/admin/verification/page.tsx lib/domain/cases.ts app/admin/cases/page.tsx
git commit -m "feat: date filters for claims, guardian checks and cases"
```

---

### Task 8: Pagination keeps the filters

**Files:**
- Test: `tests/unit/query.test.ts` (create)

**Interfaces:**
- Consumes: `withQuery` from `lib/ui/query.ts`, unchanged.

- [ ] **Step 1: Write the test**

```ts
import { expect, test } from "bun:test";
import { withQuery } from "@/lib/ui/query";

test("pagination keeps day, status and tab filters", () => {
  const next = withQuery("/admin/reviews", { type: "model", from: "2026-03-01", to: "2026-03-31", status: "submitted", page: "1" }, { page: 2 });
  expect(next).toBe("/admin/reviews?type=model&from=2026-03-01&to=2026-03-31&status=submitted&page=2");
});
```

- [ ] **Step 2: Run it**

Run: `bun test tests/unit/query.test.ts`
Expected: PASS. If it fails, fix `withQuery`, not the test.

- [ ] **Step 3: Commit**

```bash
git add tests/unit/query.test.ts
git commit -m "test: pagination keeps queue filters"
```
