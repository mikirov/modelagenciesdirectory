# Role-aware profile search — design

Date: 2026-12-16
Status: approved approach, builder review complete, pending user approval
Workstream: directory search in the member app and admin records

## Intent

Only agencies are searchable and filterable today. Models have a name-only search at `/app/models`, photographer profiles exist in the database but have no browse surface at all, and admin can filter user accounts by role but not the profile records behind them.

This project adds filterable lists of model and photographer profiles in both the member app and admin. The filter options are tailored to the viewer's professional role — a model searching agencies, an agency searching models, a photographer searching models, a brand searching models — because each cares about different facts. The UX stays clean by reusing the existing "search field + folded filters" pattern rather than introducing a new hub or a dashboard of controls.

## Why now

- `agency-search.tsx` already proves the pattern: one visible search field, everything else under "Filters and order", filters in the address, results first.
- `searchModels` already takes a `country` filter that no UI exposes.
- `photographer_profiles` is populated on approval but unreachable; photographers are a first-class member role with entitlements, reviews and relationships.
- Admin can see a person's role but has no view of the profile record itself (visibility, verified work, relationships), so moderation and support questions about a model or photographer require ad-hoc SQL.

## Goals

1. Member app: `/app/models` gains filters; a new `/app/photographers` list appears beside it. Both are role-aware.
2. Admin: new Records pages `/admin/models` and `/admin/photographers` with the full facet set, independent of the staff member's own role.
3. Facets:
   - Models: search, country, city, has verified work, has published reviews, sort by name/newest/reputation. Photographer viewers also get "worked with me".
   - Photographers: search, country, city, has verified relationship, sort by name/newest. Admin adds visibility and a three-way relationship select (any / verified / none).
4. Schema: `photographer_profiles.visibility` (`private` | `members`, default `members`) plus a supporting index.
5. Permission matrix: new `browse_photographers` capability identical to `browse_models`.
6. One shared filter panel component; the agency directory migrates to it with no behaviour change.
7. Tests covering the matrix, privacy, filters and exposure.

## Non-goals

- Public model or photographer pages. Both lists stay behind member capabilities.
- A photographer detail page. Photographer rows link to the portfolio URL externally; no internal profile route.
- Editing photographer profiles, or a photographer "my profile" section.
- Filtering models by mother agency, experience or availability. Deferred; the panel stays to one row.
- Filtering photographers by verified work or reputation; that data does not exist for them.
- API endpoints for the lists. They remain server-rendered pages; no new `/api/v1` operation.
- Changing which roles may browse which lists, beyond adding `browse_photographers`.

## Anti-goals

- Leaking a hidden city, a private profile or a hidden review signal.
- Duplicating the filter markup per list and letting the implementations drift.
- Offering a reputation or "reviewed" facet when the settings hide model reviews.
- Building tabs or a combined list that hides one roster behind a click.
- Exposing `model_private` (date of birth, legal name) to staff lists.
- Changing agency search behaviour while extracting the shared panel.

## Constraints

- **Privacy:** model `city` is shown to members only when `showCity` is true, so the member city filter must match only rows where `showCity` is true. Member lists hide suspended accounts; admin lists show them with a status. Model reviews and reputation appear to members only when `visibility.model_reviews = "eligible_members"`.
- **Permissions:** `lib/permissions/matrix.ts` is the single source of role rules and every cell is tested. `browse_models` excludes both model roles.
- **URLs:** filters live in the query string; malformed values are ignored one by one; pagination preserves filters; the form is a plain GET.
- **Role-aware panels:** derived from the viewer's currently active roles (`actor.activeRoles`), falling back to `actor.roles` when active roles are empty. Multiple roles produce the union, deduplicated in a stable order.
- **Admin access:** both new records pages use the existing `users` staff area (`membership_reviewer`), like `/admin/users`; `super_admin` sees everything.
- **No client JavaScript required:** all lists and panels are server components.
- **Next.js:** the installed version has breaking changes; read `node_modules/next/dist/docs/` before writing page code (see `AGENTS.md`).

## Approaches considered

### Arrangement of the lists

1. **Two sibling lists + shared filter panel (chosen).** `/app/models` gains filters; `/app/photographers` is its sibling; admin gets `/admin/models` and `/admin/photographers` under Records. Mirrors the agency directory and admin records exactly, adds no navigation concept, and keeps one visible search field per page.
2. **A "People" hub with Models/Photographers tabs.** One nav entry, shared filters across tabs. Rejected: rewrites `/app/models` links and tests, always hides one roster, and the panel changes shape between tabs.
3. **One combined list with a Type filter.** Rejected: rows carry different facts, cross-type sorting is meaningless, and Type duplicates the other facets.

### Filter panel implementation

1. **Extract a generic `FilterPanel` from `AgencySearch` (chosen).** A facet spec describes select/text/toggle controls; the panel owns search, the `<details>` fold, the "Any" option, the help note and the clear link. All three lists use it, so the seven-plus filters can never drift apart.
2. **Duplicate the markup per list.** Rejected: three copies of the same form markup, guaranteed drift on the next change.
3. **Separate components sharing CSS only.** Rejected: keeps the visual language but not the behaviour (empty values, open state, sort default).

## Facets by viewer role

Only non-model viewers reach the model and photographer lists (`browse_models` / `browse_photographers` exclude model roles). A model's personalized panel therefore applies to the agency list only.

| Viewer role | Agency list | Models list | Photographers list |
|---|---|---|---|
| represented / freelance model | search, country, city, kind, market, on-stay, direct booking, state, reviewed, sort — market and booking ordered first | — | — |
| mother / local agency | existing agency facets | search, country, city, verified work, reviewed, sort (name/newest/reputation) | search, country, city, has verified relationship, sort (name/newest) |
| photographer | existing agency facets, when `entitlements.photographer.browse` is on | search, country, city, worked with me, verified work, reviewed, sort (name/newest/reputation) | search, country, city, has verified relationship, sort (name/newest) |
| brand / client | existing agency facets, when `entitlements.brand_client.browse` is on | search, country, city, verified work, reviewed, sort (name/newest/reputation) | search, country, city, has verified relationship, sort (name/newest) |

Facet meanings:

- **Verified work (models):** the model has at least one `campaign_records.status = 'verified'` row.
- **Reviewed (models):** the model has at least one review in `COUNTED_REVIEW_STATUSES`. Reputation sort uses the same minimum-review setting as agencies; models with too few reviews sort last, by name. Both facets disappear when model reviews are hidden by settings.
- **Worked with me (photographer viewing models):** a verified `professional_relationships` row with `user_id = viewer`, `role = 'photographer'`, `target_model_id = model`, `status = 'verified'`.
- **Has verified relationship (photographers):** the photographer has at least one verified `professional_relationships` row with `role = 'photographer'`, `status = 'verified'`, `target_model_id is not null`, and `user_id = photographer_profiles.user_id`.
- **Visibility (admin only):** `private` / `members`.
- **Relationship (admin only):** any / verified / none.

## Deliverables

### Schema and migration

`lib/db/schema/profiles.ts`:

- Add `visibility` to `photographerProfiles`, using the existing `profileVisibility` enum, `notNull().default("members")`.
- Add `index("photographer_profiles_visibility_idx").on(t.visibility, t.professionalName)`.

Migration generated with `bun run db:generate`. Existing rows receive `members`, so approved photographers appear immediately. No other schema changes.

### Domain

`lib/domain/models.ts`:

- Add `MODEL_SORTS = ["name", "newest", "reputation"] as const` and a `modelFilterSchema` with `q`, `country`, `city`, `verifiedWork`, `reviewed`, `workedWithMe`, `sort`, `page`.
- Extend `searchModels` to accept the new filters:
  - `city`: `showCity = true and city ilike %value%`.
  - `verifiedWork`: `exists (select 1 from campaign_records c where c.model_id = model_profiles.id and c.status = 'verified')`.
  - `reviewed`: `exists (select 1 from model_reviews r where r.model_id = model_profiles.id and r.status in (counted))`, applied only when `modelReviewsVisible(settings)`; a crafted `reviewed=1` is ignored when reviews are hidden.
  - `workedWithMe` (`= 1`): `exists (select 1 from professional_relationships r where r.user_id = $viewer and r.role = 'photographer' and r.status = 'verified' and r.target_model_id = model_profiles.id)`. Pass the viewer id as an argument; the facet is rendered only for photographers.
  - `sort = "newest"`: `createdAt desc, professionalName asc`.
  - `sort = "reputation"`: same ordering shape as `searchAgencies`, only when `modelReviewsVisible(settings)`; otherwise fall back to name.
- Include `verifiedWork: boolean` in each returned row (a computed `exists`), so list rows can show why they matched.
- Add `searchModelsForStaff(db, filter)` for `/admin/models`: all visibilities, including private profiles and suspended owners; returns `userId`, `visibility`, `createdAt`, review count and `verifiedWork`; the city filter uses the stored city. Staff always sees review counts and may use `reviewed`/`reputation`, regardless of `visibility.model_reviews`.
- `attach` continues to skip reputation when reviews are hidden.

`lib/domain/photographers.ts` (new):

- `PHOTOGRAPHER_SORTS = ["name", "newest"]`, `PHOTOGRAPHERS_PER_PAGE = 24`.
- `photographerFilterSchema` with `q`, `country`, `city`, `relationship` (`"verified" | "none"`), `visibility` (`"private" | "members"`), `sort`, `page`.
- Public columns: `userId`, `professionalName`, `country`, `city`, `portfolioUrl`, `visibility`, `createdAt`. Never select account email or anything from other tables.
- Visibility condition for the member list: `visibility = 'members'`, the owning user is not suspended, and the owner still holds a non-revoked `photographer` role. This mirrors how a revoked model role hides the model profile; the profile row survives but is no longer listed.
- The `relationship` condition is `exists (select 1 from professional_relationships r where r.user_id = photographer_profiles.user_id and r.role = 'photographer' and r.status = 'verified' and r.target_model_id is not null)` for `verified`. `none` means no verified relationship — the complement of `verified`, not an absence of relationship rows.
- Include `hasVerifiedRelationship: boolean` per row for a badge, computed with a grouped `exists` or a single aggregate query over the page's user ids.
- `searchPhotographers(db, filter)` for the member list, hard-coding the visibility, suspension and role conditions above.
- `searchPhotographersForStaff(db, filter)` for admin: no visibility, suspension or role filter (private profiles and suspended owners appear because the record is the subject of support and moderation); allows the visibility and relationship selects.
- No `op()` registrations; these are internal page queries.

### Permission matrix

- Add `browse_photographers` to `CAPABILITIES` with the same row as `browse_models`: `N N Y Y Y Y`.
- Update `tests/unit/permissions.test.ts` `EXPECTED` map.
- `lib/domain/photographers.ts` calls `authorize(actor, "browse_photographers", settings)` before querying.

### Shared filter panel and facet sets

`components/directory/filter-panel.tsx` (new, server component):

- Props: `action`, `values` (parsed filter), `facets: FacetSpec[]`, `search: { name, label }`, `summary` label, `note?: ReactNode`, `open: boolean`.
- `FacetSpec` union: `select` (options, optional "Any"), `text`, `toggle` (checkbox; carries a submitted `value`, default `"1"`).
- Renders exactly what `AgencySearch` renders today: search row and submit button, `<details>` fold, two-column mobile / four-column desktop grid, optional note.
- `readFilter(schema, query)` moves to `lib/ui/filter.ts` (pure, shared by all lists).

`lib/ui/facets.ts` (new, pure and unit-testable):

- `agencyFacetKeys(roles)`, `modelFacetKeys(roles)`, `photographerFacetKeys(roles)` return an ordered list of facet keys — `search`, `country`, `city`, `kind`, `market`, `booking`, `state`, `reviewed`, `verifiedWork`, `workedWithMe`, `relationship`, `visibility`, `sort` — plus the parameter names each page owns. They are pure: no database access, no translations.
- Pages turn keys into `FacetSpec`s with translated labels and options. Country options come from the profiles being listed (`listedModelCountries`, `listedPhotographerCountries` — distinct countries among visible rows), the same way the agency list uses `listedCountries`.
- Role mapping follows the table above. Union roles, dedupe by key, and preserve first-seen order (market and booking first for a model viewing agencies).
- `FacetSpec.toggle` carries a `value` (default `"1"`), so "Has verified relationship" can submit `relationship=verified`.
- Admin does not use these builders; it uses `QueueFilters` with selects (see Admin pages).

`components/directory/agency-search.tsx`:

- Keep the page's data fetching and result rendering; replace the hand-written form with `FilterPanel` built from `agencyFacetKeys(actor.activeRoles.length ? actor.activeRoles : actor.roles)`. No visual or URL change.

### Member pages

`app/app/models/page.tsx`:

- Use `requireCapability("browse_models")`; the returned `actor` supplies active roles.
- Parse with `readFilter(modelFilterSchema, query)`; pass the filter and `actor.userId` to `searchModels`.
- Render `FilterPanel` from `modelFacetKeys(actor.activeRoles.length ? actor.activeRoles : actor.roles)` with translated labels; hide `reviewed` and the reputation sort when `!modelReviewsVisible(settings)`.
- Rows: professional name, city/country (city already hidden by the query), a "Verified work" chip when `verifiedWork`, and the review count when reputation is visible.
- Keep pagination and empty state.

`app/app/photographers/page.tsx` (new):

- `requireCapability("browse_photographers")`.
- `FilterPanel` from `photographerFacetKeys(...)`; rows show professional name, city/country, a "Verified relationship" chip, and the portfolio host as an external link (`target="_blank"`, `rel="noopener noreferrer nofollow"`).

`components/site/member-shell.tsx`:

- Add `Photographers` to Research (after Models) and to the phone tab candidates, gated by `can(actor, "browse_photographers", settings)`.

### Admin pages

`app/admin/models/page.tsx` (new):

- `requireStaff("users")`.
- `QueueFilters` with selects only (no new control types): search, country, city, visibility (Any / Private / Members), verified work (Any / Yes), reviewed (Any / Yes), sort.
- Includes private profiles and suspended owners. City is the stored city. Review count and the `reviewed`/`reputation` sort are always available to staff, regardless of `visibility.model_reviews`.
- Columns: professional name, place, visibility, owning account (link to `/admin/users/{userId}`), verified work, review count, created, suspension status.
- Never selects `model_private`, date of birth or private contact details.

`app/admin/photographers/page.tsx` (new):

- `requireStaff("users")`.
- `QueueFilters` with selects only: search, country, city, visibility (Any / Private / Members), relationship (Any / Has verified / None — `none` means no verified relationship), sort.
- Includes private profiles and suspended owners.
- Columns: professional name, place, portfolio host, visibility, owning account, relationship badge, created, suspension status.

`components/site/admin-shell.tsx`:

- Add `models` and `photographers` to the Records group, mapped to the `users` staff area.

### Messages

- `messages/en/profile.ts`: a `photographers` block (title, intro, search, apply, results, empty, no profile, portfolio, verified relationship, sorts) and additions to `models` (`verifiedWork`, `reviewed`, sort labels, relationship note).
- `messages/en/directory.ts`: reused labels (`country`, `city`, `sort`, `any`, `moreFilters`, `clear`, `results`); add `visibility` and `relationship` labels if they are not better kept under admin.
- `messages/en/admin.ts`: `nav.models`, `nav.photographers`, and page-level blocks for titles, columns and select labels.
- English is the only locale.

### Tests

- `tests/unit/permissions.test.ts`: `browse_photographers` row.
- New `tests/unit/facets.test.ts`: facet keys per role (model gets agency keys only and with market/booking first; photographer gets `workedWithMe` on models; agency and brand get the agreed sets; a multi-role viewer's union dedupes while preserving order). Admin uses `QueueFilters`, so it is covered by page/integration tests rather than facet builders.
- `tests/integration/directory.test.ts`: model filters — city respects `showCity`, verified work matches only verified campaigns, reviewed/reputation respects `visibility.model_reviews`, a crafted `reviewed=1` is ignored when reviews are hidden, reputation sort places low-sample models last, suspended profiles hidden; `workedWithMe` matches only the viewer's own verified photographer relationships; staff search sees private and suspended models.
- New `tests/integration/photographers.test.ts`: only `members` visibility appears to members; suspended and role-revoked photographers are hidden; relationship filter matches verified rows only; role gate rejects models; staff search sees private profiles and returns the expected set for relationship `none`.
- `tests/e2e/exposure.spec.ts`: add `/app/photographers`, `/admin/models`, `/admin/photographers` to the secret checks for the relevant actors.
- Existing tests must keep passing; `searchModels` gains optional fields only.

## Privacy and safety notes

- The city filter must never match a model whose `showCity` is false; otherwise the filter timing reveals the hidden city.
- Reputation sort, the Reviewed toggle and the review count must all disappear together when model reviews are hidden, so their absence cannot be inferred from a filter that produces results. A crafted `reviewed=1` is ignored in the member query, not merely hidden in the UI.
- A photographer whose role has been revoked disappears from the member list even though the profile row survives; admin still sees the record.
- Photographer portfolios are user-supplied external URLs: render the hostname only, never fetch or embed them.
- Admin lists select profile columns only; private identity data stays in `model_private`.
- Adding `visibility` with default `members` publishes existing approved photographers to members. This was agreed; a photographer opt-out toggle is out of scope but the column makes it possible later.

## What is left to the builder

- Exact chip styling and column widths; reuse existing `Chip`, `Badge`, `DataTable` primitives.
- Whether admin list rows also link to the member-facing profile page. Recommendation: link the owning account only.
- Final translation wording.
- Index choices beyond the visibility/name index if query plans warrant more.
- Whether `verifiedWork`/`hasVerifiedRelationship` badges are always shown or only when the corresponding filter is active. Recommendation: always, because they explain the list's value.

## Decisions taken in this document

- Two sibling lists, not tabs or a combined list.
- One shared `FilterPanel`, with the agency directory migrated to it.
- `browse_photographers` mirrors `browse_models`.
- Photographer profiles default to `members` visibility and have no detail page in this scope.
- Mother-agency filtering is deferred to keep the panel to one row.
- Admin lists use the `users` staff area and `QueueFilters` with selects; they do not use the shared `FilterPanel`.
- Admin model records include private profiles and suspended owners; staff sees the stored city and review data regardless of `visibility.model_reviews`.
- The member `reviewed` predicate is gated by `visibility.model_reviews`, so the address cannot reveal hidden review data.
- "Worked with me" is a `workedWithMe=1` parameter on the models list, rendered only for photographers.
- Admin `relationship=none` means no verified relationship.
- A revoked photographer role hides the profile from members but not from admin.
- Facet builders return ordered keys; pages supply translated labels and database-derived options.
