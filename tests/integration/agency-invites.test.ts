import { beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { call, db, makeAgency, makeUser, reset, upload } from "./setup";

const drizzleDir = new URL("../../drizzle/", import.meta.url);
const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, drizzleDir), "utf8"));

async function refusal(run: PromiseLike<unknown>): Promise<string> {
  try {
    await run;
    return "accepted";
  } catch (error) {
    const cause = (error as { cause?: { constraint_name?: string; message?: string } }).cause;
    return cause?.constraint_name ?? cause?.message ?? String(error);
  }
}

describe("agency invites schema", () => {
  let applicant: string, agencyId: string, applicationId: string;
  const expiresAt = new Date("2027-01-16T12:00:00.000Z");

  beforeEach(async () => {
    await reset();
    applicant = await makeUser();
    agencyId = (await makeAgency("local")).id;
    const [application] = await db.insert(schema.applications).values({ userId: applicant, role: "represented_model" }).returning();
    applicationId = application!.id;
  });

  const invite = (overrides: Record<string, unknown> = {}) => ({
    applicationId,
    agencyId,
    tokenHash: `hash-${randomUUID()}`,
    expiresAt,
    ...overrides,
  });

  test("stores an unused invite with defaults and nullable usage fields", async () => {
    const [created] = await db.insert(schema.agencyInvites).values(invite({ tokenHash: "hash-one" })).returning();
    expect(created).toMatchObject({
      applicationId, agencyId, tokenHash: "hash-one", expiresAt, usedAt: null, usedBy: null,
    });
    expect(created!.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created!.createdAt).toBeInstanceOf(Date);
  });

  test("stores invite usage by a user", async () => {
    const claimant = await makeUser();
    const usedAt = new Date("2026-12-20T09:30:00.000Z");
    const [created] = await db.insert(schema.agencyInvites).values(invite({ usedAt, usedBy: claimant })).returning();
    const [stored] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.id, created!.id));
    expect(stored).toMatchObject({ usedAt, usedBy: claimant });
  });

  test("allows only one invite per application", async () => {
    await db.insert(schema.agencyInvites).values(invite({ tokenHash: "hash-first" }));
    expect(await refusal(db.insert(schema.agencyInvites).values(invite({ tokenHash: "hash-second" }))))
      .toBe("agency_invites_application_id_unique");
  });

  test("allows only one invite per token hash", async () => {
    const otherApplicant = await makeUser();
    const [otherApplication] = await db.insert(schema.applications).values({ userId: otherApplicant, role: "represented_model" }).returning();
    await db.insert(schema.agencyInvites).values(invite({ tokenHash: "hash-shared" }));
    expect(await refusal(db.insert(schema.agencyInvites).values(invite({ applicationId: otherApplication!.id, tokenHash: "hash-shared" }))))
      .toBe("agency_invites_token_hash_unique");
  });

  test("requires an existing application, agency and user", async () => {
    expect(await refusal(db.insert(schema.agencyInvites).values(invite({ applicationId: randomUUID() }))))
      .toContain("agency_invites_application_id_applications_id_fk");
    expect(await refusal(db.insert(schema.agencyInvites).values(invite({ agencyId: randomUUID() }))))
      .toContain("agency_invites_agency_id_agency_profiles_id_fk");
    expect(await refusal(db.insert(schema.agencyInvites).values(invite({ usedBy: "missing-user" }))))
      .toContain("agency_invites_used_by_users_id_fk");
  });
});

describe("profile claims position", () => {
  let claimant: string;

  beforeEach(async () => {
    await reset();
    claimant = await makeUser();
  });

  const claim = (overrides: Record<string, unknown> = {}) => ({
    claimantId: claimant,
    targetType: "agency" as const,
    targetId: randomUUID(),
    statement: "I represent this agency and can prove it.",
    ...overrides,
  });

  test("stores an optional position and defaults to null", async () => {
    const [plain] = await db.insert(schema.profileClaims).values(claim()).returning();
    expect(plain!.position).toBeNull();

    const [withPosition] = await db.insert(schema.profileClaims).values(claim({ position: "Agency Director" })).returning();
    const [stored] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, withPosition!.id));
    expect(stored!.position).toBe("Agency Director");
  });
});

describe("migration 0008", () => {
  type Snapshot = { id: string; prevId: string; tables: Record<string, SnapshotTable>; enums: Record<string, unknown> };
  type SnapshotTable = { name: string; columns: Record<string, unknown>; [key: string]: unknown };

  test("only adds agency invites, indexes, foreign keys and the claim position column", () => {
    const journal = readJson("meta/_journal.json") as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find((item) => item.idx === 8);
    expect(entry?.tag).toMatch(/^0008_/);
    const sql = readFileSync(new URL(`${entry!.tag}.sql`, drizzleDir), "utf8");
    expect(sql).toContain(`CREATE TABLE "agency_invites"`);
    expect(sql).toContain(`ALTER TABLE "profile_claims" ADD COLUMN "position" text;`);
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\b/i);
    expect(sql).not.toMatch(/(^|;)\s*(DELETE|UPDATE)\b/i);
    expect(sql).not.toMatch(/ON DELETE (cascade|set null|set default)/i);
    const alteredTables = [...sql.matchAll(/ALTER TABLE "([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(alteredTables)).toEqual(new Set(["agency_invites", "profile_claims"]));
    const profileClaimStatements = sql.split("--> statement-breakpoint").filter((statement) => statement.includes('ALTER TABLE "profile_claims"'));
    expect(profileClaimStatements).toHaveLength(1);
    expect(profileClaimStatements[0]).toContain('ADD COLUMN "position" text;');
    expect(sql).not.toContain(`UPDATE "profile_claims"`);

    const previous = readJson("meta/0007_snapshot.json") as Snapshot;
    const current = readJson("meta/0008_snapshot.json") as Snapshot;
    expect(current.prevId).toBe(previous.id);
    expect(current.enums).toEqual(previous.enums);
    const expectedTables = [...Object.keys(previous.tables), "public.agency_invites"].sort();
    expect(Object.keys(current.tables).sort()).toEqual(expectedTables);

    for (const [key, before] of Object.entries(previous.tables)) {
      const after = current.tables[key]!;
      if (key !== "public.profile_claims") {
        expect(after).toEqual(before);
        continue;
      }
      const { columns: beforeColumns, ...beforeRest } = before;
      const { columns: afterColumns, ...afterRest } = after;
      expect(afterRest).toEqual(beforeRest);
      expect(afterColumns.position).toEqual({ name: "position", type: "text", primaryKey: false, notNull: false });
      const { position: _position, ...restColumns } = afterColumns;
      expect(restColumns).toEqual(beforeColumns);
    }

    const invites = current.tables["public.agency_invites"]!;
    expect(Object.keys(invites.columns).sort()).toEqual([
      "agency_id", "application_id", "created_at", "expires_at", "id", "token_hash", "used_at", "used_by",
    ]);
    expect(invites.columns.position).toBeUndefined();
    expect(invites.columns.id).toMatchObject({ type: "uuid", primaryKey: true, notNull: true });
    expect(invites.columns.application_id).toMatchObject({ type: "uuid", notNull: true });
    expect(invites.columns.agency_id).toMatchObject({ type: "uuid", notNull: true });
    expect(invites.columns.token_hash).toMatchObject({ type: "text", notNull: true });
    expect(invites.columns.expires_at).toMatchObject({ type: "timestamp with time zone", notNull: true });
    expect(invites.columns.used_at).toMatchObject({ type: "timestamp with time zone", notNull: false });
    expect(invites.columns.used_by).toMatchObject({ type: "text", notNull: false });
    expect(invites.columns.created_at).toMatchObject({ type: "timestamp with time zone", notNull: true });

    const uniqueConstraints = invites.uniqueConstraints as Record<string, { columns: string[] }>;
    expect(Object.keys(uniqueConstraints).sort()).toEqual([
      "agency_invites_application_id_unique", "agency_invites_token_hash_unique",
    ]);
    expect(uniqueConstraints.agency_invites_application_id_unique!.columns).toEqual(["application_id"]);
    expect(uniqueConstraints.agency_invites_token_hash_unique!.columns).toEqual(["token_hash"]);

    const foreignKeys = invites.foreignKeys as Record<string, { tableFrom: string; tableTo: string; columnsFrom: string[]; columnsTo: string[] }>;
    expect(Object.keys(foreignKeys).sort()).toEqual([
      "agency_invites_agency_id_agency_profiles_id_fk",
      "agency_invites_application_id_applications_id_fk",
      "agency_invites_used_by_users_id_fk",
    ]);
    expect(foreignKeys.agency_invites_application_id_applications_id_fk).toMatchObject({
      tableFrom: "agency_invites", tableTo: "applications", columnsFrom: ["application_id"], columnsTo: ["id"],
    });
    expect(foreignKeys.agency_invites_agency_id_agency_profiles_id_fk).toMatchObject({
      tableFrom: "agency_invites", tableTo: "agency_profiles", columnsFrom: ["agency_id"], columnsTo: ["id"],
    });
    expect(foreignKeys.agency_invites_used_by_users_id_fk).toMatchObject({
      tableFrom: "agency_invites", tableTo: "users", columnsFrom: ["used_by"], columnsTo: ["id"],
    });

    const indexes = invites.indexes as Record<string, { columns: { expression: string }[] }>;
    expect(indexes.agency_invites_agency_idx!.columns.map((column) => column.expression)).toEqual(["agency_id"]);
  });
});


describe("application agency cleanup and invites", () => {
  beforeEach(async () => {
    await reset();
  });

  const newAgencyPayload = async (user: string) => ({
    role: "represented_model", professionalName: "Synthetic Model", dateOfBirth: "1998-04-04", country: "BG", city: "Sofia",
    portfolioUrl: "https://portfolio.example.test", experience: "Synthetic experience for an automated test.",
    representedSince: "2025-01-01", motherAgencySource: "new", newAgencyName: "Invited Sample Agency",
    newAgencyKind: "local", newAgencyCountry: "IT", newAgencyCity: "Milan",
    identityFiles: [await upload(user, "identity")], proofFiles: [await upload(user, "professional_proof")],
  });

  async function submitNewApplication(user: string) {
    return call<{ id: string; status: string }>(user, "POST", "/applications", await newAgencyPayload(user));
  }

  async function createdAgencyId(user: string, applicationId: string) {
    const [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
    expect(app!.userId).toBe(user);
    return app!.answers.createdAgencyId as string;
  }

  test("withdrawing a new-agency application expires its invite with the agency archive", async () => {
    const user = await makeUser();
    const { id } = await submitNewApplication(user);
    const agencyId = await createdAgencyId(user, id);
    await db.insert(schema.agencyInvites).values({
      applicationId: id, agencyId, tokenHash: `hash-${randomUUID()}`, expiresAt: new Date(Date.now() + 86_400_000),
    });
    await call(user, "POST", `/applications/${id}/withdraw`, {});
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({ archivedAt: expect.any(Date), claimable: false });
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, id))).toBe(0);
  });

  test("rejecting preserves a created agency with a pending claim while invalidating its invite", async () => {
    const reviewer = await makeUser({ staff: ["membership_reviewer"] });
    const user = await makeUser();
    const { id } = await submitNewApplication(user);
    const agencyId = await createdAgencyId(user, id);
    const claimant = await makeUser();
    await db.insert(schema.profileClaims).values({
      claimantId: claimant, targetType: "agency", targetId: agencyId, statement: "I represent this agency and can prove it.", position: "Director",
    });
    await db.insert(schema.agencyInvites).values({
      applicationId: id, agencyId, tokenHash: `hash-${randomUUID()}`, expiresAt: new Date(Date.now() + 86_400_000),
    });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await call(reviewer, "POST", `/admin/applications/${id}/reject`, { message: "The details could not be checked." });
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({ archivedAt: null });
    expect(agency!.claimedAt).toBeNull();
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, id))).toBe(0);
  });

  test("saving a draft on an info_requested application keeps the agency reachable for withdrawal cleanup", async () => {
    const reviewer = await makeUser({ staff: ["membership_reviewer"] });
    const user = await makeUser();
    const { id } = await submitNewApplication(user);
    const agencyId = await createdAgencyId(user, id);
    await db.insert(schema.agencyInvites).values({
      applicationId: id, agencyId, tokenHash: `hash-${randomUUID()}`, expiresAt: new Date(Date.now() + 86_400_000),
    });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await call(reviewer, "POST", `/admin/applications/${id}/request-information`, { message: "Please update the agency details." });
    await call(user, "POST", "/applications", { ...(await newAgencyPayload(user)), newAgencyName: "Renamed Draft Agency", intent: "draft" });
    await call(user, "POST", `/applications/${id}/withdraw`, {});
    const [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(app).toMatchObject({ id, userId: user, status: "withdrawn" });
    expect(app!.answers.createdAgencyId).toBe(agencyId);
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({ archivedAt: expect.any(Date), claimable: false });
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, id))).toBe(0);
  });

  test("switching to an existing agency preserves a claimed old agency but invalidates the invite", async () => {
    const reviewer = await makeUser({ staff: ["membership_reviewer"] });
    const user = await makeUser();
    const { id } = await submitNewApplication(user);
    const agencyId = await createdAgencyId(user, id);
    await db.update(schema.agencyProfiles).set({ claimedAt: new Date() }).where(eq(schema.agencyProfiles.id, agencyId));
    await db.insert(schema.agencyInvites).values({
      applicationId: id, agencyId, tokenHash: `hash-${randomUUID()}`, expiresAt: new Date(Date.now() + 86_400_000),
    });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await call(reviewer, "POST", `/admin/applications/${id}/request-information`, { message: "Please use your listed agency." });
    const listing = await makeAgency("local");
    const result = await call<{ id: string; status: string }>(user, "POST", "/applications", {
      ...(await newAgencyPayload(user)), motherAgencySource: "existing", motherAgencyId: listing.id,
    });
    expect(result.status).toBe("submitted");
    const [old] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(old).toMatchObject({ archivedAt: null });
    expect(old!.claimedAt).not.toBeNull();
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, id))).toBe(0);
  });
});
