# Campaign Description Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a model add one optional plain-text description to each campaign or booking, show it with the verified work, and show it to reviewers.

**Architecture:** One `description` column on `campaign_records`, accepted by `POST /models/me/campaigns`, rendered under the campaign on the model profile, shown in the reviewer's Campaigns tab, and carried in the data export.

**Tech Stack:** Next.js 16 App Router (server components), TypeScript, Drizzle ORM/Postgres, zod, next-intl, bun test.

**Spec:** `docs/superpowers/specs/2026-12-16-campaign-description-design.md`

## Global Constraints

- English is the only locale; add copy to `messages/en/` only.
- Do not add code comments (global instruction). Clear names only.
- This Next.js version has breaking changes. Read `node_modules/next/dist/docs/` before writing page code (see `AGENTS.md`).
- The description is optional, plain text, at most 1000 characters, rendered with `whitespace-pre-line`, never as HTML.
- Only verified campaigns show it. Pending and rejected records stay private.
- Campaigns are still added and removed, never edited.
- PostgreSQL test database: `TEST_DATABASE_URL` must contain "test" in its name. With the repo's docker container:
  ```bash
  docker compose up -d db
  docker exec -i "$(docker compose ps -q db)" psql -U mad -d postgres -c 'create database mad_test' || true
  TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run db:migrate
  ```
- Run unit tests with `bun test tests/unit`; integration with `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration`; types with `bun run typecheck`; lint with `bun run lint`.

## Review Focus

1. **A description containing HTML** — it must render as text, never markup.
2. **A pending or rejected campaign** — its description must not appear on the profile.
3. **An empty description** — the record is still valid and the profile shows nothing extra.
4. **A description longer than 1000 characters** — the API refuses it on the `description` field.
5. **Data export** — the description travels with the campaign.

---

### Task 1: Store the description

**Files:**
- Modify: `lib/db/schema/finance.ts:97-109`
- Modify: `lib/domain/models.ts:131-148`
- Modify: `lib/domain/data-export.ts:110-112`
- Create: `drizzle/0004_*.sql` (generated)
- Test: `tests/integration/administration.test.ts`

**Interfaces:**
- Produces: `campaign_records.description` (text, not null, default ""); `POST /models/me/campaigns` accepts `description?: string` (max 1000); the export's campaign rows include `description`.

- [ ] **Step 1: Add the column**

In `lib/db/schema/finance.ts`, inside `campaignRecords` after `title`:

```ts
description: text("description").notNull().default(""),
```

Run `bun run db:generate` and confirm a single `ALTER TABLE "campaign_records" ADD COLUMN "description" text DEFAULT '' NOT NULL` in the generated SQL. The number follows the latest migration present when this runs.

- [ ] **Step 2: Write the failing test**

In `tests/integration/administration.test.ts`, inside the existing campaign test, after the create call, assert:

```ts
const [created] = await db.select().from(schema.campaignRecords).where(eq(schema.campaignRecords.id, id));
expect(created!.description).toBe("Synthetic description for an automated test.");
```

and change the create body to include `description: "Synthetic description for an automated test."`. Add a second assertion in the same test that a 1001-character description fails on its field:

```ts
expect(await outcome(call(both, "POST", "/models/me/campaigns", {
  title: "Long", brandName: "Brand", category: "fashion", year: 2025, files: [await upload(both, "campaign")], description: "x".repeat(1001),
}))).toBe("invalid:description=too_long");
```

- [ ] **Step 3: Run it to verify it fails**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/administration.test.ts`
Expected: FAIL; the column is empty or the extra field is ignored.

- [ ] **Step 4: Accept and store it**

In `lib/domain/models.ts`, add to the create operation's input:

```ts
description: f.optionalText(1000),
```

and to the `campaignRecords` insert values: `description: input.description ?? ""`.

In `lib/domain/data-export.ts`, add `campaignRecords.description` to the `campaignsOf` selection.

- [ ] **Step 5: Run the test to verify it passes**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/administration.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/db/schema/finance.ts lib/domain/models.ts lib/domain/data-export.ts drizzle tests/integration/administration.test.ts
git commit -m "feat: store a campaign description"
```

---

### Task 2: Ask for it and show it

**Files:**
- Modify: `app/app/profile/page.tsx:96-108`
- Modify: `lib/domain/models.ts:61-66`
- Modify: `app/app/models/[slug]/page.tsx:50-56`
- Modify: `app/admin/relationships/page.tsx:70-95`
- Modify: `messages/en/profile.ts` (`own` and `models`)

**Interfaces:**
- Consumes: `campaignRecords.description` from Task 1.
- Produces: the add-work form has an optional description field; `provenCampaigns` returns `description`; the public profile and the reviewer's Campaigns panel render it when non-empty.

- [ ] **Step 1: Add the copy**

In `messages/en/profile.ts`:
- under `own`, after `campaignTitle`: `campaignDescription: "Description"`, `campaignDescriptionHelp: "A sentence about the work. Shown with the campaign once it is verified."`.
- under `models`, after `campaignsIntro`: `campaignDescription: "Description"` (or reuse the label).

- [ ] **Step 2: Add the form field**

In the add-work `OpForm` in `app/app/profile/page.tsx`, after `title`:

```tsx
{ name: "description", label: t("campaignDescription"), help: t("campaignDescriptionHelp"), type: "textarea", rows: 3, maxLength: 1000 },
```

- [ ] **Step 3: Show it on the profile**

In `lib/domain/models.ts`, add `description: campaignRecords.description` to `provenCampaigns`.

In `app/app/models/[slug]/page.tsx`, render it under the campaign summary when non-empty:

```tsx
{item.description ? <span className="mt-1 block whitespace-pre-line text-soft">{item.description}</span> : null}
```

- [ ] **Step 4: Show it to reviewers**

In the `Campaigns` component of `app/admin/relationships/page.tsx`, add a `Details` row after `brand`:

```tsx
{ label: p("description"), value: campaign.description ? <span className="whitespace-pre-line">{campaign.description}</span> : common("notProvided") },
```

Add `description: "Description"` to the `platform.relationships` copy if it is not present.

- [ ] **Step 5: Verify**

Run: `bun run typecheck && bun run lint && TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add app/app/profile/page.tsx lib/domain/models.ts app/app/models/[slug]/page.tsx app/admin/relationships/page.tsx messages/en/profile.ts
git commit -m "feat: show campaign descriptions"
```
