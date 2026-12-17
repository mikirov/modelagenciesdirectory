import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { today } from "@/lib/domain/dates";
import { hashToken } from "@/lib/files/crypto";
import { call, db, makeAgency, makeUser, outcome, reset, setSetting, upload } from "./setup";

const drizzleDir = new URL("../../drizzle/", import.meta.url);
const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, drizzleDir), "utf8"));
const bornYearsAgo = (years: number) => `${Number(today().slice(0, 4)) - years}${today().slice(4)}`.replace("-02-29", "-02-28");
const modelInput = (overrides: Record<string, unknown> = {}) => ({
  role: "freelance_model", professionalName: "Synthetic Model", dateOfBirth: "1998-04-04", country: "BG", city: "Sofia",
  portfolioUrl: "https://portfolio.example.test", experience: "Synthetic experience for an automated test.", ...overrides,
});

let reviewer: string, verifier: string;
beforeEach(async () => {
  await reset();
  reviewer = await makeUser({ staff: ["membership_reviewer"] });
  verifier = await makeUser({ staff: ["verification_reviewer"] });
});

async function verifyAll(applicationId: string) {
  for (const check of await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.applicationId, applicationId))) {
    await call(verifier, "POST", `/admin/verifications/${check.id}/decide`, { status: "verified" });
  }
}

describe("profile lifecycle schema", () => {
  test("profile tables default visibility, archive state and claimable flag", async () => {
    const modelUser = await makeUser();
    const [model] = await db.insert(schema.modelProfiles).values({
      userId: modelUser, slug: "default-visibility-model", professionalName: "Default Model", country: "FR",
    }).returning();
    expect(model).toMatchObject({ visibility: "members", archivedAt: null, claimable: false });

    const brandUser = await makeUser();
    const [brand] = await db.insert(schema.brandClientProfiles).values({
      userId: brandUser, companyName: "Default Brand", country: "FR", representativeName: "Representative", position: "Director",
    }).returning();
    expect(brand).toMatchObject({ visibility: "members", archivedAt: null, claimable: false });

    const photographerUser = await makeUser();
    const archivedAt = new Date("2026-06-01T10:00:00.000Z");
    const [photographer] = await db.insert(schema.photographerProfiles).values({
      userId: photographerUser, professionalName: "Default Photographer", country: "FR", portfolioUrl: "https://portfolio.example.test",
      archivedAt, claimable: true,
    }).returning();
    expect(photographer).toMatchObject({ archivedAt, claimable: true });

    const agency = await makeAgency("local");
    const [storedAgency] = await db.update(schema.agencyProfiles)
      .set({ archivedAt, claimable: true }).where(eq(schema.agencyProfiles.id, agency.id)).returning();
    expect(storedAgency).toMatchObject({ archivedAt, claimable: true });
  });

  test("professional relationships accept and default archivedAt", async () => {
    const modelUser = await makeUser();
    const model = await db.insert(schema.modelProfiles).values({
      userId: modelUser, slug: "relationship-model", professionalName: "Relationship Model", country: "FR",
    }).returning().then(([row]) => row!);
    const agency = await makeAgency("local");
    const base = {
      userId: modelUser, role: "represented_model" as const, targetAgencyId: agency.id, kind: "representation" as const,
      startedOn: "2026-01-01", description: "Synthetic relationship",
    };
    const [active] = await db.insert(schema.professionalRelationships).values(base).returning();
    expect(active!.archivedAt).toBeNull();
    const archivedAt = new Date("2026-06-02T10:00:00.000Z");
    const [archived] = await db.insert(schema.professionalRelationships).values({
      ...base, role: "photographer", targetAgencyId: null, targetModelId: model.id, kind: "photoshoot", archivedAt,
    }).returning();
    expect(archived!.archivedAt).toEqual(archivedAt);
  });

  test("migration 0006 snapshot only adds or alters the intended columns and defaults", () => {
    const journal = readJson("meta/_journal.json") as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find((item) => item.idx === 6);
    expect(entry?.tag).toMatch(/^0006_/);
    const sqlName = `${entry!.tag}.sql`;
    const sql = readFileSync(new URL(sqlName, drizzleDir), "utf8");
    expect(sql).toContain(`ALTER TABLE "model_profiles" ALTER COLUMN "visibility" SET DEFAULT 'members';`);

    const previous = readJson("meta/0005_snapshot.json") as Snapshot;
    const current = readJson(`meta/0006_snapshot.json`) as Snapshot;
    expect(current.prevId).toBe(previous.id);

    const archivedAtColumn = { name: "archived_at", type: "timestamp with time zone", primaryKey: false, notNull: false };
    const claimableColumn = { name: "claimable", type: "boolean", primaryKey: false, notNull: true, default: false };
    const expected: Record<string, { add: Record<string, Record<string, unknown>>; defaults?: Record<string, unknown> }> = {
      agency_profiles: { add: { archived_at: archivedAtColumn, claimable: claimableColumn } },
      model_profiles: { add: { archived_at: archivedAtColumn, claimable: claimableColumn }, defaults: { visibility: "'members'" } },
      photographer_profiles: { add: { archived_at: archivedAtColumn, claimable: claimableColumn } },
      brand_client_profiles: {
        add: {
          archived_at: archivedAtColumn,
          claimable: claimableColumn,
          visibility: { name: "visibility", type: "profile_visibility", typeSchema: "public", primaryKey: false, notNull: true, default: "'members'" },
        },
      },
      professional_relationships: { add: { archived_at: archivedAtColumn } },
    };

    expect(Object.keys(current.tables).sort()).toEqual(Object.keys(previous.tables).sort());
    expect(current.enums).toEqual(previous.enums);
    for (const [key, before] of Object.entries(previous.tables)) {
      const after = current.tables[key]!;
      const change = expected[before.name];
      if (!change) {
        expect(after).toEqual(before);
        continue;
      }
      const { columns: beforeColumns, ...beforeRest } = before;
      const { columns: afterColumns, ...afterRest } = after;
      expect(afterRest).toEqual(beforeRest);
      const expectedNames = [...Object.keys(beforeColumns), ...Object.keys(change.add)];
      expect(Object.keys(afterColumns).sort()).toEqual(expectedNames.sort());
      for (const [name, column] of Object.entries(beforeColumns)) {
        const wantedDefault = change.defaults?.[name];
        expect(afterColumns[name]).toEqual(wantedDefault === undefined ? column : { ...column, default: wantedDefault });
      }
      for (const [name, column] of Object.entries(change.add)) expect(afterColumns[name]).toEqual(column);
    }
  });
});

describe("model approval visibility", () => {
  test("an approved adult model becomes visible to members", async () => {
    const user = await makeUser();
    const { id } = await call<{ id: string }>(user, "POST", "/applications", modelInput());
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    await call(reviewer, "POST", `/admin/applications/${id}/approve`);
    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
    expect(profile).toMatchObject({ visibility: "members", archivedAt: null, claimable: false });
  });

  test("an approved minor model stays private", async () => {
    await setSetting("minors.registration_open", true);
    await setSetting("minors.minimum_age", 14);
    const user = await makeUser();
    const guardianEmail = "guardian@example.test";
    const { id } = await call<{ id: string }>(user, "POST", "/applications", modelInput({
      role: "represented_model", dateOfBirth: bornYearsAgo(16), guardianName: "Synthetic Guardian", guardianEmail,
      guardianRelationship: "Mother", motherAgencyName: "Sample", motherAgencyCountry: "BG", representedSince: "2025-01-01",
      identityFiles: [await upload(user, "identity")], proofFiles: [await upload(user, "professional_proof")],
    }));
    await db.update(schema.guardianRelationships).set({ inviteTokenHash: hashToken("known-token") })
      .where(eq(schema.guardianRelationships.minorUserId, user));
    const guardian = await makeUser();
    await db.update(schema.users).set({ email: guardianEmail }).where(eq(schema.users.id, guardian));
    await call(guardian, "POST", "/guardian/invitations/known-token/consent", {
      authority: true, consents: ["account", "data_processing"], files: [await upload(guardian, "guardian")],
    });

    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await verifyAll(id);
    const [guardianCheck] = await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.kind, "guardian"));
    await call(verifier, "POST", `/admin/verifications/${guardianCheck!.id}/decide`, { status: "verified" });
    expect(await outcome(call(reviewer, "POST", `/admin/applications/${id}/approve`))).toBe("ok");

    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.userId, user));
    expect(profile).toMatchObject({ visibility: "private", archivedAt: null, claimable: false });
  });
});

interface SnapshotTable {
  name: string;
  columns: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}
interface Snapshot {
  id: string;
  prevId: string;
  tables: Record<string, SnapshotTable>;
  enums: unknown;
}
