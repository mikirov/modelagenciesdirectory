# Profile Pictures Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every individual member one optional profile picture, asked for in the application, copied into the profile on approval, editable by photographers and brand clients, and visible to staff where they review people.

**Architecture:** Nullable `profile_image_file_id` columns on `photographer_profiles` and `brand_client_profiles`, plus `applications.profile_image_file_id`. The application schema accepts one already-uploaded file id, validates its purpose and owner, and carries it to approval, where `createProfile` writes it into the right profile (agency applications use the existing `agency_logo` column). Staff access to `profile_image` files gains the `users` area, and the member settings page gains a small photo panel backed by `PATCH /account/photo`.

**Tech Stack:** Next.js 16 App Router (server components), TypeScript, Drizzle ORM/Postgres, zod, next-intl, bun test.

**Spec:** `docs/superpowers/specs/2026-12-16-profile-pictures-and-queue-filters-design.md`

## Global Constraints

- English is the only locale; add copy to `messages/en/` only.
- Do not add code comments (global instruction). Clear names only.
- This Next.js version has breaking changes. Read `node_modules/next/dist/docs/` before writing page code (see `AGENTS.md`).
- Pictures are optional everywhere. Never make the application or profile picture required.
- One image per person profile. `maxFiles: 1`, accept `.jpg,.jpeg,.png,.webp`.
- Purposes are fixed: `profile_image` for models, photographers and brand clients; `agency_logo` for agency applications.
- Visibility is unchanged: a model photo stays member-visible under the existing rules; an agency logo is public only for a listed agency; photographer and brand photos are visible to the owner and staff.
- `lib/permissions/matrix.ts` is untouched. The only staff-area change is adding `users` to `STAFF_ACCESS.profile_image`.
- Never pass a display-only actor into a write; see the role-switch plan.
- PostgreSQL test database: `TEST_DATABASE_URL` must contain "test" in its name. With the repo's docker container:
  ```bash
  docker compose up -d db
  docker exec -i "$(docker compose ps -q db)" psql -U mad -d postgres -c 'create database mad_test' || true
  TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run db:migrate
  ```
- Run unit tests with `bun test tests/unit`; integration with `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration`; types with `bun run typecheck`; lint with `bun run lint`.

## Review Focus

1. **A PDF or any non-image uploaded as a picture** — the upload must fail with `file_type`, not be stored.
2. **A file id that belongs to someone else** — the application and the settings operation must refuse it with `bad_file`.
3. **An agency listing that already has a logo** — an approving application must not overwrite it.
4. **A pending application picture opened by another ordinary member** — `openImage` must return null (the route answers 404).
5. **An account holding both a photographer and a brand profile** — the settings operation must update both; an account with neither must get `not_found`.

---

### Task 1: Schema columns and migration

**Files:**
- Modify: `lib/db/schema/profiles.ts:96-111`
- Modify: `lib/db/schema/accounts.ts:94-114`
- Create: `drizzle/0003_*.sql` (generated; the number follows the latest migration present)
- Modify: `drizzle/meta/_journal.json`, `drizzle/meta/*_snapshot.json` (generated)

**Interfaces:**
- Produces: `photographerProfiles.profileImageFileId`, `brandClientProfiles.profileImageFileId`, `applications.profileImageFileId`, each `string | null`.

- [ ] **Step 1: Add the three nullable columns**

In `lib/db/schema/profiles.ts`, inside `photographerProfiles` and `brandClientProfiles`, add:

```ts
profileImageFileId: uuid("profile_image_file_id").references((): AnyPgColumn => files.id),
```

In `lib/db/schema/accounts.ts`, inside `applications`, add after `existingAgencyId`:

```ts
profileImageFileId: uuid("profile_image_file_id").references(() => files.id),
```

Import `files` in `lib/db/schema/accounts.ts` if it is not already imported.

- [ ] **Step 2: Generate the migration**

Run: `bun run db:generate`
Expected: a new generated SQL file with three `ALTER TABLE ... ADD COLUMN "profile_image_file_id"` statements and matching foreign keys.

- [ ] **Step 3: Inspect the SQL**

Open the generated file and confirm exactly three columns, all nullable, all referencing `files(id)`. No other table changes.

- [ ] **Step 4: Migrate the test database**

Run the commands in Global Constraints, then verify:

```bash
psql "postgres://mad:mad@localhost:5433/mad_test" -c '\d photographer_profiles' -c '\d brand_client_profiles' -c '\d applications'
```

Expected: each table lists `profile_image_file_id uuid`.

- [ ] **Step 5: Commit**

```bash
git add lib/db/schema/profiles.ts lib/db/schema/accounts.ts drizzle
git commit -m "feat: add profile picture columns"
```

---

### Task 2: Single-file field helper

**Files:**
- Modify: `lib/api/fields.ts:33`
- Test: `tests/unit/fields.test.ts` (create if absent)

**Interfaces:**
- Produces: `singleFile`, a zod schema taking `string[]`, default `[]`, at most one uuid, each failing with `bad_file`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from "bun:test";
import { singleFile } from "@/lib/api/fields";

test("singleFile takes zero or one uuid", () => {
  expect(singleFile.parse(undefined)).toEqual([]);
  expect(singleFile.parse(["0b8f6c1e-6a53-4f0f-9d5e-0d8a1f2b3c4d"])).toHaveLength(1);
  expect(() => singleFile.parse(["a", "b"])).toThrow();
});

test("singleFile refuses a malformed id", () => {
  expect(() => singleFile.parse(["not-a-uuid"])).toThrow();
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `bun test tests/unit/fields.test.ts`
Expected: FAIL, `singleFile` is not exported.

- [ ] **Step 3: Add the helper**

In `lib/api/fields.ts`, next to `files`:

```ts
export const singleFile = z.array(z.uuid(code("bad_file"))).max(1, code("bad_file")).default([]);
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test tests/unit/fields.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/api/fields.ts tests/unit/fields.test.ts
git commit -m "feat: add single-file field schema"
```

---

### Task 3: Application accepts and stores the picture

**Files:**
- Modify: `lib/domain/applications.ts:35-63`, `:78-157`
- Test: `tests/integration/pictures.test.ts` (create)

**Interfaces:**
- Consumes: `singleFile` from Task 2; `ownFiles(db, ownerId, ids, purpose, field)` from `lib/domain/files.ts`.
- Produces: model roles accept `profileImage: string[]` (`profile_image`); photographer and brand accept `profileImage: string[]` (`profile_image`); agency roles accept `logo: string[]` (`agency_logo`). `applications.profileImageFileId` holds the chosen id.

- [ ] **Step 1: Add the image helper to the test setup**

In `tests/integration/setup.ts`, next to `upload`:

```ts
/** A valid 1×1 PNG, cleaned like any image upload. */
export async function uploadImage(userId: string, purpose: Parameters<typeof import("@/lib/domain/files").storeFile>[2]): Promise<string> {
  const { storeFile } = await import("@/lib/domain/files");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  return (await storeFile(db, userId, purpose, "synthetic.png", png)).id;
}
```

- [ ] **Step 2: Write the failing test**

Create `tests/integration/pictures.test.ts`:

```ts
import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { actorFor, call, db, makeUser, outcome, reset, upload, uploadImage } from "./setup";

const model = (overrides: Record<string, unknown> = {}) => ({
  role: "freelance_model", professionalName: "Synthetic Model", dateOfBirth: "1998-04-04", country: "BG", city: "Sofia",
  portfolioUrl: "https://portfolio.example.test", experience: "Synthetic experience for an automated test.", ...overrides,
});

let reviewer: string, verifier: string;
beforeEach(async () => {
  await reset();
  reviewer = await makeUser({ staff: ["membership_reviewer"] });
  verifier = await makeUser({ staff: ["verification_reviewer"] });
});

async function approve(applicationId: string) {
  await call(reviewer, "POST", `/admin/applications/${applicationId}/start`);
  for (const check of await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.applicationId, applicationId))) {
    await call(verifier, "POST", `/admin/verifications/${check.id}/decide`, { status: "verified" });
  }
  await call(reviewer, "POST", `/admin/applications/${applicationId}/approve`);
}

describe("application pictures", () => {
  test("a submitted picture is stored on the application", async () => {
    const user = await makeUser();
    const image = await uploadImage(user, "profile_image");
    const { id } = await call<{ id: string }>(user, "POST", "/applications", { ...model(), profileImage: [image] });
    const [row] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(row!.profileImageFileId).toBe(image);
    expect(row!.answers).not.toHaveProperty("profileImage");
  });

  test("a picture is optional and a stored one survives a resubmission", async () => {
    const user = await makeUser();
    const image = await uploadImage(user, "profile_image");
    const { id } = await call<{ id: string }>(user, "POST", "/applications", { ...model(), profileImage: [image] });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await call(reviewer, "POST", `/admin/applications/${id}/request-information`, { message: "More detail, please." });
    await call(user, "POST", "/applications", model({ portfolioUrl: "https://new.example.test" }));
    const [row] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(row!.profileImageFileId).toBe(image);
  });

  test("a picture owned by someone else is refused", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const image = await uploadImage(owner, "profile_image");
    expect(await outcome(call(other, "POST", "/applications", { ...model(), profileImage: [image] }))).toBe("invalid:profileImage=bad_file");
  });

  test("a file uploaded for another purpose is refused", async () => {
    const user = await makeUser();
    const document = await upload(user, "identity");
    expect(await outcome(call(user, "POST", "/applications", { ...model(), profileImage: [document] }))).toBe("invalid:profileImage=bad_file");
  });

  test("a non-image is refused at upload, before any application", async () => {
    const user = await makeUser();
    const { storeFile } = await import("@/lib/domain/files");
    expect(await outcome(storeFile(db, user, "profile_image", "synthetic.pdf", Buffer.from("%PDF-1.4 synthetic")))).toBe("file_type");
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/pictures.test.ts`
Expected: FAIL; the picture id is not stored, or the schema refuses the field.

- [ ] **Step 4: Extend the application schemas**

In `lib/domain/applications.ts`:

```ts
const model = {
  professionalName: f.text(120), dateOfBirth: f.pastDate, country: f.country, city: f.text(80),
  portfolioUrl: f.url, instagramUrl: f.optionalUrl, experience: f.text(2000, 20), ...guardianFields,
  profileImage: f.singleFile,
};
```

Add `profileImage: f.singleFile` to the `model`, `photographer` and `brand_client` schema objects, and `logo: f.singleFile` to the `agency` object. `APPLICATION_SCHEMAS` then carries the fields for every role.

- [ ] **Step 5: Store the picture in `saveApplication`**

After parsing the input, resolve the picture before the transaction:

```ts
const pictureField = AGENCY_ROLES.includes(role) ? "logo" : "profileImage";
const picturePurpose = AGENCY_ROLES.includes(role) ? "agency_logo" : "profile_image";
const pictureIds = input[pictureField] as string[];
const uploaded = pictureIds.length ? (await ownFiles(db, actor.userId, pictureIds, picturePurpose, pictureField))[0]! : null;
const picture = uploaded?.id ?? existing?.profileImageFileId ?? null;
```

Remove both fields from the stored answers by adding `profileImage: _picture, logo: _logo` to the destructuring that builds `answers`, and pass `profileImageFileId: picture` in the `moveApplication` values object. Do not add it to the draft branch.

- [ ] **Step 6: Run the test to verify it passes**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/pictures.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add lib/domain/applications.ts tests/integration/setup.ts tests/integration/pictures.test.ts
git commit -m "feat: carry a profile picture through the application"
```

---

### Task 4: Application form and apply page

**Files:**
- Modify: `lib/forms/application-fields.ts:7-20`, `:33-96`
- Modify: `app/app/apply/[role]/page.tsx:42`
- Modify: `messages/en/apply.ts`

**Interfaces:**
- Consumes: `applications.profileImageFileId` from Task 1.
- Produces: `applicationFields(role, saved, attached, listings)` where `saved` gains `profileImageFileId: string | null`; each role's field list starts with one optional `files` field (`profileImage` or `logo`).

- [ ] **Step 1: Add the copy**

In `messages/en/apply.ts` under `form`, add:

```ts
profileImage: "Profile photo",
profileImageHelp: "Optional. JPG, PNG or WebP. Location data is removed automatically.",
logo: "Agency logo",
logoHelp: "Optional. Shown on your listing once it is public.",
```

- [ ] **Step 2: Extend the signature and add the field**

In `lib/forms/application-fields.ts`, change `saved` to include `profileImageFileId: string | null`. Build the default from the stored column, falling back to a draft answer under the same field name:

```ts
const draft = (name: string): string | null => {
  const value = saved.answers[name];
  return Array.isArray(value) && typeof value[0] === "string" ? value[0] : null;
};
const picture = (name: string, purpose: "profile_image" | "agency_logo", label: string, help: string): FieldSpec => {
  const id = saved.profileImageFileId ?? draft(name);
  return {
    name, label, help, type: "files", purpose, maxFiles: 1, accept: ".jpg,.jpeg,.png,.webp",
    defaultValue: id ? [{ id, name: label, size: 0 }] : [],
  };
};
```

For model roles, photographer and brand, prepend `picture("profileImage", "profile_image", t("profileImage"), t("profileImageHelp"))`. For agency roles, prepend `picture("logo", "agency_logo", t("logo"), t("logoHelp"))`.

- [ ] **Step 3: Pass the stored id from the page**

In `app/app/apply/[role]/page.tsx`, extend the `applicationFields` call:

```ts
{ answers: application?.answers ?? {}, dateOfBirth: application?.dateOfBirth ?? null, existingAgencyId: chosen, profileImageFileId: application?.profileImageFileId ?? null }
```

- [ ] **Step 4: Verify**

Run: `bun run typecheck`
Expected: PASS, with no other `applicationFields` callers to update.

- [ ] **Step 5: Commit**

```bash
git add lib/forms/application-fields.ts app/app/apply/[role]/page.tsx messages/en/apply.ts
git commit -m "feat: ask for a picture in the application form"
```

---

### Task 5: Copy the picture into the profile on approval

**Files:**
- Modify: `lib/domain/applications.ts:207-246`
- Modify: `tests/integration/pictures.test.ts`

**Interfaces:**
- Consumes: `applications.profileImageFileId` from Task 3.
- Produces: on approval, `modelProfiles.profileImageFileId` for model roles; `photographerProfiles.profileImageFileId`; `brandClientProfiles.profileImageFileId`; `agencyProfiles.logoFileId` only when the listing has none.

- [ ] **Step 1: Write the failing tests**

Append to `tests/integration/pictures.test.ts`:

```ts
describe("picture on approval", () => {
  test("model and photographer pictures land on their profiles", async () => {
    const modelUser = await makeUser();
    const modelImage = await uploadImage(modelUser, "profile_image");
    const { id: modelId } = await call<{ id: string }>(modelUser, "POST", "/applications", { ...model(), profileImage: [modelImage] });
    await approve(modelId);
    const [modelProfile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, modelUser));
    expect(modelProfile!.profileImageFileId).toBe(modelImage);

    const photographer = await makeUser();
    const photoImage = await uploadImage(photographer, "profile_image");
    const { id: photoId } = await call<{ id: string }>(photographer, "POST", "/applications", {
      role: "photographer", professionalName: "Synthetic Photographer", country: "BG", city: "Sofia", portfolioUrl: "https://photo.example.test",
      experience: "Synthetic experience for an automated test.", profileImage: [photoImage],
      identityFiles: [await upload(photographer, "identity")], proofFiles: [await upload(photographer, "professional_proof")],
    });
    await approve(photoId);
    const [photoProfile] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, photographer));
    expect(photoProfile!.profileImageFileId).toBe(photoImage);

    const brand = await makeUser();
    const brandImage = await uploadImage(brand, "profile_image");
    const { id: brandId } = await call<{ id: string }>(brand, "POST", "/applications", {
      role: "brand_client", companyName: "Synthetic Brand", legalName: "Synthetic Brand Ltd", registrationNumber: "SYN-4", country: "BG",
      website: "https://brand.example.test", representativeName: "Synthetic Representative", position: "Director",
      experience: "Synthetic experience for an automated test.", profileImage: [brandImage],
      businessFiles: [await upload(brand, "business")], proofFiles: [await upload(brand, "professional_proof")],
    });
    await approve(brandId);
    const [brandProfile] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, brand));
    expect(brandProfile!.profileImageFileId).toBe(brandImage);
  });

  test("an agency logo fills an empty listing and never replaces an existing one", async () => {
    const first = await makeUser();
    const logo = await uploadImage(first, "agency_logo");
    const { id } = await call<{ id: string }>(first, "POST", "/applications", {
      role: "local_agency", agencyName: "New Agency", legalName: "New Agency Ltd", registrationNumber: "SYN-2", country: "IT", city: "Milan", website: "https://new.example.test",
      contactEmail: "office@new.example.test", position: "Director", markets: ["runway"], description: "Synthetic agency for an automated test.",
      businessFiles: [await upload(first, "business")], proofFiles: [await upload(first, "professional_proof")], logo: [logo],
    });
    await approve(id);
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.name, "New Agency"));
    expect(agency!.logoFileId).toBe(logo);

    const existingLogo = await uploadImage(await makeUser(), "agency_logo");
    const listing = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ logoFileId: existingLogo }).where(eq(schema.agencyProfiles.id, listing.id));
    const second = await makeUser();
    const secondLogo = await uploadImage(second, "agency_logo");
    const { id: claimed } = await call<{ id: string }>(second, "POST", "/applications", {
      role: "local_agency", agencyName: listing.name, legalName: "Claimed Ltd", registrationNumber: "SYN-3", country: "IT", city: "Milan", website: "https://claim.example.test",
      contactEmail: "office@claim.example.test", position: "Director", markets: ["runway"], description: "Synthetic agency for an automated test.", existingAgencyId: listing.id,
      businessFiles: [await upload(second, "business")], proofFiles: [await upload(second, "professional_proof")], logo: [secondLogo],
    });
    await approve(claimed);
    const [kept] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, listing.id));
    expect(kept!.logoFileId).toBe(existingLogo);
  });
});
```

Import `makeAgency` in the test file.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/pictures.test.ts`
Expected: FAIL, both profiles have a null picture.

- [ ] **Step 3: Copy the picture in `createProfile`**

In `lib/domain/applications.ts`:
- Model insert: add `profileImageFileId: application.profileImageFileId`.
- Model conflict update: `set: { updatedAt: new Date(), ...(application.profileImageFileId ? { profileImageFileId: application.profileImageFileId } : {}) }`.
- Photographer insert: add `profileImageFileId: application.profileImageFileId`.
- Brand insert: add `profileImageFileId: application.profileImageFileId`.
- Agency claim update: add `logoFileId: sql`coalesce(${agencyProfiles.logoFileId}, ${application.profileImageFileId})``; import `sql` from `drizzle-orm`.
- Agency new listing insert: add `logoFileId: application.profileImageFileId`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/pictures.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/applications.ts tests/integration/pictures.test.ts
git commit -m "feat: copy approved pictures into profiles"
```

---

### Task 6: Staff can see the picture where they review people

**Files:**
- Modify: `lib/domain/files.ts:25-38`
- Modify: `lib/domain/applications.ts:266-279` (`applicationQueue` select)
- Modify: `lib/domain/people.ts:127-176`
- Modify: `app/admin/applications/[id]/page.tsx:45-67`
- Modify: `app/admin/applications/page.tsx:36-50`
- Modify: `app/admin/users/page.tsx:28-40`
- Modify: `app/admin/users/[id]/page.tsx:37-44`
- Modify: `tests/integration/pictures.test.ts`

**Interfaces:**
- Produces: `openImage` allows the `users` staff area to open `profile_image`; `applicationQueue` rows include `profileImageFileId`; `searchPeople` rows and `personDetail` include `photoFileId: string | null`.

- [ ] **Step 1: Write the failing tests**

Append:

```ts
import { openImage } from "@/lib/domain/files";
import { loadSettings } from "@/lib/domain/settings";
import { personDetail, searchPeople } from "@/lib/domain/people";

describe("staff access to pictures", () => {
  test("applications and people staff can open a pending picture; another member cannot", async () => {
    const applicant = await makeUser();
    const image = await uploadImage(applicant, "profile_image");
    const settings = await loadSettings(db);
    const applicationsStaff = await actorFor(await makeUser({ staff: ["membership_reviewer"] }));
    const peopleStaff = await actorFor(await makeUser({ staff: ["membership_reviewer"] }));
    const stranger = await actorFor(await makeUser());
    expect(await openImage(db, applicationsStaff, settings, image)).not.toBeNull();
    expect(await openImage(db, peopleStaff, settings, image)).not.toBeNull();
    expect(await openImage(db, stranger, settings, image)).toBeNull();
  });

  test("people rows and detail carry the picture id", async () => {
    const user = await makeUser({ name: "Picture Person" });
    const image = await uploadImage(user, "profile_image");
    await db.insert(schema.photographerProfiles).values({ userId: user, profileImageFileId: image, professionalName: "Picture Person", country: "BG", portfolioUrl: "https://p.example.test" });
    const { rows } = await searchPeople(db, { q: "Picture Person", page: 1 });
    expect(rows[0]!.photoFileId).toBe(image);
    expect((await personDetail(db, user))!.photoFileId).toBe(image);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/pictures.test.ts`
Expected: FAIL; `openImage` refuses the `users` staff area and the rows lack `photoFileId`.

- [ ] **Step 3: Extend access and queries**

- `lib/domain/files.ts`: `profile_image: ["applications", "moderation", "users"]`.
- `lib/domain/applications.ts` `applicationQueue` select: add `profileImageFileId: applications.profileImageFileId`.
- `lib/domain/people.ts`: add a batched `photosOf(db, ids): Promise<Map<string, string>>` that queries the three profile tables and prefers model, then photographer, then brand. Add `photoFileId: photos.get(row.id) ?? null` to `searchPeople` rows and to `personDetail`'s returned object (top level, beside `person`).
- Admin pages: render a small `<img>` beside the applicant or person name when the id exists, using `/api/media/${id}`, fixed square size, `loading="lazy"`, and the existing alt text for the person's name. `app/admin/applications/[id]/page.tsx` shows the image in the header.

- [ ] **Step 4: Run the tests and typecheck**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/pictures.test.ts && bun run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/files.ts lib/domain/applications.ts lib/domain/people.ts app/admin
git commit -m "feat: show pictures to staff reviewing people"
```

---

### Task 7: Photographers and brand clients can change their picture

**Files:**
- Modify: `lib/domain/account.ts:1-10`, `:43-80`
- Modify: `app/app/settings/page.tsx:20-60`
- Modify: `messages/en/member.ts` (settings namespace)
- Modify: `tests/integration/pictures.test.ts`

**Interfaces:**
- Produces:
  - `myPhoto(db: Db, userId: string): Promise<{ fileId: string | null } | null>` — null when the account has neither a photographer nor a brand profile; the photographer row wins for the displayed picture.
  - `PATCH /account/photo`, input `{ image: string[] }`, writes the picture to every photographer and brand row the account has, `null` clears, audits `profile.photo`.

- [ ] **Step 1: Write the failing tests**

Append:

```ts
describe("account photo", () => {
  test("a person with both profiles updates both, and an empty list clears them", async () => {
    const user = await makeUser();
    await db.insert(schema.photographerProfiles).values({ userId: user, professionalName: "P", country: "BG", portfolioUrl: "https://p.example.test" });
    await db.insert(schema.brandClientProfiles).values({ userId: user, companyName: "B", country: "BG", representativeName: "R", position: "Director" });
    const image = await uploadImage(user, "profile_image");
    await call(user, "PATCH", "/account/photo", { image: [image] });
    const [photographer] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, user));
    const [brand] = await db.select().from(schema.brandClientProfiles).where(eq(schema.brandClientProfiles.userId, user));
    expect(photographer!.profileImageFileId).toBe(image);
    expect(brand!.profileImageFileId).toBe(image);
    await call(user, "PATCH", "/account/photo", { image: [] });
    const [cleared] = await db.select().from(schema.photographerProfiles).where(eq(schema.photographerProfiles.userId, user));
    expect(cleared!.profileImageFileId).toBeNull();
  });

  test("a model with no photographer or brand profile is refused", async () => {
    const user = await makeUser();
    await db.insert(schema.modelProfiles).values({ userId: user, slug: "model-photo", professionalName: "M", country: "BG" });
    expect(await outcome(call(user, "PATCH", "/account/photo", { image: [] }))).toBe("not_found");
  });

  test("a file uploaded for another purpose is refused", async () => {
    const user = await makeUser();
    await db.insert(schema.photographerProfiles).values({ userId: user, professionalName: "P", country: "BG", portfolioUrl: "https://p.example.test" });
    const document = await upload(user, "identity");
    expect(await outcome(call(user, "PATCH", "/account/photo", { image: [document] }))).toBe("invalid:image=bad_file");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/pictures.test.ts`
Expected: FAIL with "No operation PATCH /account/photo".

- [ ] **Step 3: Add the operation and the reader**

In `lib/domain/account.ts`:

```ts
export async function myPhoto(db: Db, userId: string): Promise<{ fileId: string | null } | null> {
  const [photographer] = await db.select({ fileId: photographerProfiles.profileImageFileId }).from(photographerProfiles).where(eq(photographerProfiles.userId, userId)).limit(1);
  const [brand] = await db.select({ fileId: brandClientProfiles.profileImageFileId }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, userId)).limit(1);
  if (!photographer && !brand) return null;
  return { fileId: photographer?.fileId ?? brand?.fileId ?? null };
}
```

Add to `accountOperations`:

```ts
op({
  method: "PATCH", path: "/account/photo", tag: "Account", summary: "Change your profile picture", auth: "user", output: dto.emptyDto,
  input: z.object({ image: f.singleFile }),
  handler: async ({ db, actor, input }) => {
    const image = input.image[0] ?? null;
    if (image) await ownFiles(db, actor.userId, [image], "profile_image", "image");
    const [photographer] = await db.select({ id: photographerProfiles.userId }).from(photographerProfiles).where(eq(photographerProfiles.userId, actor.userId)).limit(1);
    const [brand] = await db.select({ id: brandClientProfiles.userId }).from(brandClientProfiles).where(eq(brandClientProfiles.userId, actor.userId)).limit(1);
    if (!photographer && !brand) throw new DomainError("not_found");
    await db.transaction(async (tx) => {
      if (photographer) await tx.update(photographerProfiles).set({ profileImageFileId: image }).where(eq(photographerProfiles.userId, actor.userId));
      if (brand) await tx.update(brandClientProfiles).set({ profileImageFileId: image }).where(eq(brandClientProfiles.userId, actor.userId));
      await audit(tx, { actorId: actor.userId, action: "profile.photo", entityType: "user", entityId: actor.userId, details: { cleared: image === null } });
    });
  },
}),
```

Import the two profile tables and `ownFiles`.

- [ ] **Step 4: Add the settings panel**

In `app/app/settings/page.tsx`, read `myPhoto(getDb(), actor.userId)`; when it is not null, render a `Panel` above the account panel with the current image (if any) and an `OpForm`:

```tsx
<OpForm
  action="/api/v1/account/photo" method="PATCH" submitLabel={t("photoSave")} success={t("photoSaved")}
  fields={[{ name: "image", label: t("photoLabel"), help: t("photoHelp"), type: "files", purpose: "profile_image", maxFiles: 1, accept: ".jpg,.jpeg,.png,.webp", defaultValue: photo.fileId ? [{ id: photo.fileId, name: t("photoLabel"), size: 0 }] : [] }]}
/>
```

Add `photoTitle`, `photoBody`, `photoSave`, `photoSaved`, `photoLabel`, `photoHelp` to the `member.settings` namespace in `messages/en/member.ts`.

- [ ] **Step 5: Run the tests and typecheck**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/pictures.test.ts && bun run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/domain/account.ts app/app/settings/page.tsx messages/en/member.ts tests/integration/pictures.test.ts
git commit -m "feat: let photographers and brands change their picture"
```

---

### Task 8: Erasure, export and the full suite

**Files:**
- Modify: `lib/domain/erasure.ts:167-170`
- Modify: `lib/domain/data-export.ts:37-39`
- Modify: `tests/integration/pictures.test.ts`

**Interfaces:**
- Consumes: all picture columns from Task 1.
- Produces: erasure clears `applications.profileImageFileId`; the export carries the three picture ids.

- [ ] **Step 1: Write the failing export test**

Append:

```ts
import { buildExport } from "@/lib/domain/data-export";

test("the export carries picture ids", async () => {
  const user = await makeUser();
  const image = await uploadImage(user, "profile_image");
  const { id } = await call<{ id: string }>(user, "POST", "/applications", { ...model(), profileImage: [image] });
  const data = await buildExport(db, user, { forGuardian: false });
  const application = data.applications.find((row) => row.id === id)!;
  expect(application).toMatchObject({ profileImageFileId: image });
});
```

If `buildExport` has a different signature, read `lib/domain/data-export.ts` and use its exported entry point; the assertion stays the same.

- [ ] **Step 2: Run it to verify it fails**

Run: `TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun test tests/integration/pictures.test.ts`
Expected: FAIL; the export lacks the field.

- [ ] **Step 3: Update erasure and export**

- `erasure.ts`: in the `applications` update, add `profileImageFileId: null` beside `dateOfBirth: null`. Extend the existing erasure test in `tests/integration/member.test.ts` with an application picture and assert the column is null after erasure, and that the file row is soft-deleted by the existing sweep.
- `data-export.ts`: add `profileImageFileId: applications.profileImageFileId` to the applications selection; add `profileImageFileId: photographerProfiles.profileImageFileId` and `profileImageFileId: brandClientProfiles.profileImageFileId` to their selections.

- [ ] **Step 4: Run the full checks**

```bash
bun run lint
bun run typecheck
bun test tests/unit
TEST_DATABASE_URL=postgres://mad:mad@localhost:5433/mad_test bun run test:integration
```

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add lib/domain/erasure.ts lib/domain/data-export.ts tests/integration/pictures.test.ts
git commit -m "feat: erase and export profile pictures"
```
