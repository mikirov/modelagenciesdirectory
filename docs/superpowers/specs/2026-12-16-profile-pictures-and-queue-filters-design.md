# Profile pictures and queue filters — design

Date: 2026-12-16
Status: approved
Workstream: member profiles, application review, administration queues

## Intent

Two independent improvements agreed together:

1. Every individual member can have one profile picture. Models already have one (`modelProfiles.profileImageFileId`) and agencies already have a logo (`agencyProfiles.logoFileId`). Photographers and brand clients have no picture at all, and the application flow never asks for one, so reviewers and administrators see only names. Agency representatives carry no personal picture; their agency logo stays on the organisation page.
2. The administration queues can be filtered by date and by what is still waiting for staff action. Today only the audit log has date filters, and “outstanding” exists only as the per-queue counts on `/admin`.

## Why now

- The application review page shows answers and documents but no face. Reviewers decide on people they cannot see.
- `photographer_profiles` and `brand_client_profiles` are populated on approval but have no picture field.
- The overview at `/admin` already computes what is waiting per queue (`lib/domain/waiting.ts`), but no queue page can filter to that set or to a date range; administrators page through history to find current work.

## Goals

1. Add `profileImageFileId` to `photographer_profiles` and `brand_client_profiles`, nullable, referencing `files`.
2. Add `applications.profileImageFileId`, nullable, carrying the picture through review.
3. Ask for a picture in the application form, optional, one image: `profile_image` purpose for models, photographers and brand clients; `agency_logo` purpose for agency applications.
4. Copy the application picture into the created profile on approval: model, photographer and brand profile images; agency logo onto a listing that has none.
5. Show the picture to staff on the application detail page and on the People list/detail pages.
6. Let photographers and brand clients replace their picture in a “Your photo” panel in `/app/settings`. Models keep `/app/profile`; agency representatives keep `/app/organisation`.
7. Add a date range (from/to) to every administration queue page, filtering on that queue’s waiting-since date.
8. Make “waiting for action” selectable wherever a queue mixes waiting and finished items — using the existing status option where it already means waiting, and adding a “Waiting for action” option to Support and Data requests — with the same predicates as the overview.
9. Keep the overview counts and the queue filters on one definition of “waiting”.
10. Tests for storage, access, approval copy, erasure and every changed queue.

## Non-goals

- Public photographer or brand directory pages, or a photographer/brand profile page.
- Showing pictures in the member app outside the pages named here (no avatars in the shell, review lists or directory cards).
- Changing model photo visibility or agency logo visibility.
- Multiple pictures, galleries, cropping or client-side resizing. The existing upload rules apply (JPG/PNG/WebP, up to 4 MB, location data stripped).
- Required pictures. Every picture is optional.
- A new “outstanding” concept on the admin overview; the overview keeps its current counts.
- Filters on Records pages (Agencies, People, Billing) except the picture work on People itself.
- New date filters on the audit log; it already has them.

## Anti-goals

- A picture that staff cannot open because the media route refuses the staff area.
- A second source of truth for “waiting” that drifts from `lib/domain/waiting.ts`.
- Date filters that silently use UTC while the administrator reads local dates (the audit log already solves this).
- Copying a picture onto an agency listing that already has a logo.
- Leaking a pending application picture to another member.
- Breaking the existing application draft or resubmission flow.

## Constraints

- **File access:** `lib/domain/files.ts` decides who may open an image. `profile_image` is currently open to staff areas `applications` and `moderation`; `agency_logo` to `claims` and `applications`. The People pages use the `users` area, so `users` must be added to `profile_image`. Agency logos stay as they are.
- **Media route:** `/api/media/:id` returns 404 unless `openImage` allows the viewer. Application pictures are open to the owner and to the `applications` staff area through `accessBasis`; they are not linked to a profile until approval.
- **Uploads:** `/api/v1/files` accepts any `FILE_PURPOSES` value, encrypted at rest, owner-checked by `ownFiles`. The form field is `type: "files"` with `purpose`, `maxFiles: 1`, `accept: ".jpg,.jpeg,.png,.webp"`.
- **Applications:** every status change goes through `moveApplication`; answers are JSON. File ids for evidence are stored both in `answers` and in `verification_records`/`verification_documents`; the admin page hides answer keys ending in `Files`.
- **Approval:** `createProfile` runs inside the approval transaction. `agencyProfiles.logoFileId` is used for public listings; `filesOf` in erasure deliberately keeps logos an agency still uses.
- **Queues:** each page composes its own query; filters live in the URL; malformed values are ignored; pagination preserves the query through `withQuery`.
- **Dates:** the audit log filters day boundaries in the reader’s time zone with `(::date at time zone $tz)`. Queue date filters copy that approach.
- **Permissions:** `lib/permissions/matrix.ts` is untouched. Staff areas are untouched except `STAFF_ACCESS.profile_image`.
- **Next.js:** read `node_modules/next/dist/docs/` before page work (see `AGENTS.md`). No client JavaScript is needed for the picture preview or filters.
- **Migrations:** Drizzle schema changes; generate with `bun run db:generate` and commit the SQL.

## Approaches considered

### Where a picture lives

- **Per-profile column (chosen).** Models already use it; add the same column to photographers and brands; agencies keep their logo. Each surface keeps its current visibility rules and the public model photo stays authoritative. Costs three columns plus one on applications.
- Single `users.avatarFileId` for everyone. Easier People view, but models and agencies would have two pictures, and the avatar would need its own visibility rules. Rejected.

### Where photographers and brands change it

- **A “Your photo” panel in `/app/settings` (chosen).** Small, always reachable, reuses the existing settings tab. Models and agencies keep richer existing editors.
- Full photographer/brand profile pages. More work, and these profiles have no other surface yet. Deferred.

### Admin display

- **Application detail and People list/detail (chosen).** Where reviewers and administrators actually look. Requires `users` in the file access map.
- Avatars in other queue rows. More queries and markup for little benefit. Deferred.

### Defining “waiting”

- **Export the predicates from `lib/domain/waiting.ts` and reuse them (chosen).** One definition shared by overview, queue filters and tests.
- Per-page definitions. Flexible but will drift. Rejected.

### Filter UI

- **Extend the shared `QueueFilters` with date inputs (chosen).** Consistent controls, plain GET form, bookmarkable URLs. Where a page needs a waiting view it uses its status select, so “waiting” has one control, not two.
- Bespoke controls per page. Rejected.
- A global outstanding list. Not what was asked.

## The how

### Schema

1. `photographer_profiles.profile_image_file_id uuid references files(id)` nullable.
2. `brand_client_profiles.profile_image_file_id uuid references files(id)` nullable.
3. `applications.profile_image_file_id uuid references files(id)` nullable.
4. Migration generated and committed.

### Application flow

- `APPLICATION_SCHEMAS` gains, optional:
  - model roles: `profileImage: singleFile` (`profile_image` purpose).
  - photographer: same.
  - brand client: same.
  - agency roles: `logo: singleFile` (`agency_logo` purpose).
  A new `singleFile` helper in `lib/api/fields.ts` is an array of at most one uuid, default empty.
- `saveApplication`:
  - chooses the purpose by role (agency roles → `agency_logo`, others → `profile_image`);
  - validates the id with `ownFiles` and stores it in `applications.profileImageFileId`; a submission without a new picture keeps the existing one;
  - removes `profileImage`/`logo` from the stored `answers` for submitted applications;
  - drafts may keep the uploaded id in `answers` (nothing is trusted until submit).
- `applicationFields` adds one picture field per role: label “Profile photo” (models, photographers, brands) or “Logo” (agencies), the image accept list, `maxFiles: 1`, optional. The default shows the already uploaded picture: `applications.profileImageFileId` for submitted applications, or the id left in draft answers.
- The apply page passes the existing picture into `applicationFields`.
- `createProfile` copies `application.profileImageFileId`:
  - model: set on insert and on the conflict update (only when the application has one);
  - photographer and brand: set on insert;
  - agency: set `agencyProfiles.logoFileId` when the listing (claimed or new) has no logo.

### Member display

- `/app/profile` is unchanged for models.
- `/app/settings` gains a “Your photo” panel for anyone with at least one photographer or brand profile, even if they also have a model profile (their model photo stays on `/app/profile`). It shows the current picture and one upload field, submitting to a new `PATCH /account/photo` operation (`{ image: singleFile }`). The operation validates `profile_image` and writes the picture to every photographer and brand profile row the account has; it rejects an account with neither. A revoked role keeps its profile row, so it can still change the picture, which is harmless because the row is no longer shown anywhere public. Audited as `profile.photo`.
- Agency representatives keep `/app/organisation`.

### Admin display

- Application detail: the picture (or logo) sits beside the applicant name in the page header, rendered from `/api/media/:id`; absent when there is none.
- Applications queue: a small thumbnail beside the applicant name. Other queues get no avatars, because the extra queries buy little there.
- People list and detail: `searchPeople` and `personDetail` return the person’s picture id (model, photographer, then brand profile) and render a thumbnail beside the name. Agency representatives therefore show no personal picture; their agency logo belongs to the organisation page.
- `STAFF_ACCESS.profile_image` gains `users`. No other access changes.

### Erasure and export

- `erasure.ts` sets `applications.profileImageFileId = null` with the other application fields. Photographer/brand profile rows are already deleted; their files are removed by the existing `filesOf` sweep. An agency logo still used by a listing is kept, as today.
- `data-export.ts` uses explicit column lists for applications, photographers and brands, so each selection gains its picture id (`applications.profileImageFileId`, `photographerProfiles.profileImageFileId`, `brandClientProfiles.profileImageFileId`). Models already export theirs through the profile spread.

### Queue filters

Shared pieces:

- `lib/domain/waiting.ts` exports a `WAITING_WHERE` map keyed by record kind (application, guardian check, claim, relationship, campaign, agency review, model review, review response, dispute, appeal, report, abuse report, support case, data request). `QUEUES` composes it for the overview, so counts and filters share one definition.
- A small helper turns `from`/`to` ISO days and the actor’s time zone into a column predicate, copying the audit implementation. `isIsoDate` rejects malformed days; the `to` day is inclusive.
- `QueueFilters` gains `from`/`to` date inputs, shown when the page passes `dates: true`, preserving existing `keep` parameters and pagination.
- Where a queue mixes waiting and finished items, the waiting view is the existing status option that already means waiting: `submitted` on Applications and Reviews, `pending` on Relationships, `waiting` on Financial reports, `open` on Abuse reports. Support and Data requests, which currently offer only `open`/`in_progress`/`closed`, gain a `Waiting for action` option (`status` not `closed`), matching the overview. No second “waiting” control is added on any page, so the two can never contradict each other.
- Pages that already show only waiting records (Guardian checks, Agency claims, Cases open, Replies, Campaigns) get date inputs only. The Cases decided tab gets a date range on `decidedAt`.

Per page:

| Page | Date field | Waiting view |
|---|---|---|
| Applications | `submittedAt` | status `submitted` (existing option) |
| Guardian checks | `createdAt` | already only pending |
| Agency claims | `createdAt` | already only pending |
| Relationships tab | `createdAt` | status `pending` (existing option) |
| Campaigns tab | `createdAt` | already only pending |
| Reviews (agency/model) | `submittedAt` | status `submitted` (existing option) |
| Replies tab | `createdAt` | already only in moderation |
| Cases (open tab) | `createdAt` | already only undecided |
| Cases (decided tab) | `decidedAt` | history, no waiting view |
| Financial reports | `submittedAt` | status `waiting` (existing option) |
| Abuse reports | `createdAt` | status `open` (existing option) |
| Support | `createdAt` | new status `waiting` option |
| Data requests | `createdAt` | new status `waiting` option |

Defaults are unchanged: pages keep their current status defaults, so no queue changes what it shows until a filter is used.

### Tests

- Integration: submit an application with a picture (and one without); the id lands on the application; approval copies it to the model/photographer/brand profile and to an agency listing only when the listing has no logo; `/api/media` opens it for the owner and applications staff, and 404s for another member; erasure clears the application id and removes the file.
- Integration: `PATCH /account/photo` works for a photographer, a brand, and an account holding both (both rows updated); rejects an account with neither profile; rejects a file uploaded for the wrong purpose.
- Integration: date range on applications, support and data requests; the `waiting` option on Support and Data requests excludes closed items; a range that excludes everything returns zero; malformed dates are ignored; pagination keeps the filters.
- Unit/integration: the overview counts and the waiting filter agree on the same fixture for each queue.
- Existing application, administration and erasure tests keep passing.

## What is left to the builder

- Exact migration SQL and column/index names.
- Whether to delete a replaced application picture immediately or leave it to the erasure sweep (the design assumes leaving it).
- The precise markup of thumbnails and the empty state, following existing primitives.
- Copy lives in `messages/en`; the names above are suggestions.
