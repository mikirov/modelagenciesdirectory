import { beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { schema } from "@/lib/db";
import {
  AGENCY_INVITE_DAYS, hashAgencyInviteToken, lookupAgencyInvite, submitAgencyInviteClaim,
} from "@/lib/domain/agency-invites";
import { claimCtaHref, claimCtaHrefFor } from "@/lib/domain/profile-claim-links";
import {
  adminProfileClaims, isApprovableTarget, isClaimableTarget, myProfileClaims, profileClaimForStaff, resolveClaimTarget,
} from "@/lib/domain/profile-claims";
import { siteUrl } from "@/lib/env";
import { actorFor, call, db, makeAgency, makeUser, outcome, reset, upload } from "./setup";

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

  test("locks the application before agency cleanup when resubmitting", async () => {
    const reviewer = await makeUser({ staff: ["membership_reviewer"] });
    const user = await makeUser();
    const { id } = await submitNewApplication(user);
    const agencyId = await createdAgencyId(user, id);
    await db.insert(schema.agencyInvites).values({
      applicationId: id, agencyId, tokenHash: `hash-${randomUUID()}`, expiresAt: new Date(Date.now() + 86_400_000),
    });
    await call(reviewer, "POST", `/admin/applications/${id}/start`);
    await call(reviewer, "POST", `/admin/applications/${id}/request-information`, { message: "Please use a listed agency." });
    const listing = await makeAgency("local");
    const payload = { ...(await newAgencyPayload(user)), motherAgencySource: "existing", motherAgencyId: listing.id };
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
    const submissions: Array<Promise<{ id: string; status: string }>> = [];
    try {
      await sql.begin(async (locked) => {
        await locked`select id from applications where id = ${id} for update`;
        submissions.push(call<{ id: string; status: string }>(user, "POST", "/applications", payload));
        let waiting = false;
        for (let attempt = 0; attempt < 100; attempt += 1) {
          const [row] = await locked<{ n: number }[]>`
            select count(*)::int as n from pg_locks where not granted`;
          if ((row?.n ?? 0) > 0) {
            waiting = true;
            break;
          }
          await Bun.sleep(20);
        }
        expect(waiting).toBe(true);
        await locked.unsafe("SET LOCAL lock_timeout = '1000ms'");
        const lockedAgency = await locked<{ id: string }[]>`
          select id from agency_profiles where id = ${agencyId} for update`;
        expect(lockedAgency[0]!.id).toBe(agencyId);
        const lockedInvite = await locked<{ id: string }[]>`
          select id from agency_invites where application_id = ${id} for update`;
        expect(lockedInvite).toHaveLength(1);
      });
    } catch (error) {
      for (const submission of submissions) await submission.catch(() => undefined);
      await sql.end({ timeout: 5 });
      throw error;
    }
    const result = await submissions[0]!;
    await sql.end({ timeout: 5 });
    expect(result).toEqual({ id, status: "submitted" });
    const [application] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    expect(application!.answers).toMatchObject({ motherAgencySource: "existing", motherAgencyId: listing.id });
    expect(application!.answers.createdAgencyId).toBeUndefined();
    const [old] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(old).toMatchObject({ archivedAt: expect.any(Date), claimable: false });
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, id))).toBe(0);
  });
});

const claimStatement = "I represent this agency and can prove it with the attached documents.";
const claimPosition = "Agency Director";

describe("agency invite generation and claim submission", () => {
  let owner: string, claimant: string, other: string, claimsStaff: string;

  beforeEach(async () => {
    await reset();
    owner = await makeUser({ name: "Invite Owner" });
    claimant = await makeUser({ name: "Invite Claimant" });
    other = await makeUser({ name: "Other Person" });
    claimsStaff = await makeUser({ staff: ["verification_reviewer"] });
  });

  async function representedPayload(user: string, kind: "local" | "mother" = "local") {
    return {
      role: "represented_model", professionalName: "Represented Model", dateOfBirth: "1998-04-04", country: "BG", city: "Sofia",
      portfolioUrl: "https://portfolio.example.test", experience: "Synthetic experience for an automated test.",
      representedSince: "2025-01-01", motherAgencySource: "new", newAgencyName: "Invite Claim Agency",
      newAgencyKind: kind, newAgencyCountry: "IT", newAgencyCity: "Milan",
      identityFiles: [await upload(user, "identity")], proofFiles: [await upload(user, "professional_proof")],
    };
  }

  async function submitNewAgency(user: string, kind: "local" | "mother" = "local") {
    const { id } = await call<{ id: string; status: string }>(user, "POST", "/applications", await representedPayload(user, kind));
    const [application] = await db.select().from(schema.applications).where(eq(schema.applications.id, id));
    return { applicationId: id, agencyId: application!.answers.createdAgencyId as string };
  }

  async function issueInvite(applicationId: string, by = owner) {
    const result = await call<{ url: string; expiresAt: string }>(by, "POST", `/applications/${applicationId}/agency-invite`, {});
    return { ...result, token: result.url.split("/").at(-1)! };
  }

  async function claimWithInvite(token: string, user = claimant, overrides: Record<string, unknown> = {}) {
    const files = "files" in overrides ? overrides.files : [await upload(user, "claim")];
    return call<{ id: string }>(user, "POST", `/agency-invites/${token}/claim`, {
      position: claimPosition, statement: claimStatement, files, ...overrides,
    });
  }

  test("generates a hashed single-use invite link with a 30-day expiry", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    const before = Date.now();
    const result = await issueInvite(applicationId);
    const after = Date.now();
    expect(result.url).toStartWith(`${siteUrl()}/agency-invite/`);
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const expiresAt = new Date(result.expiresAt);
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + AGENCY_INVITE_DAYS * 86_400_000 - 1_000);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(after + AGENCY_INVITE_DAYS * 86_400_000 + 1_000);

    const invites = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect(invites).toHaveLength(1);
    const invite = invites[0]!;
    expect(invite).toMatchObject({ applicationId, agencyId, tokenHash: hashAgencyInviteToken(result.token), usedAt: null, usedBy: null });
    expect(invite.tokenHash).not.toBe(result.token);
    expect(JSON.stringify(invite)).not.toContain(result.token);
    expect(invite.expiresAt.getTime()).toBe(expiresAt.getTime());

    const [auditEntry] = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "agency.invite"));
    expect(auditEntry).toMatchObject({
      actorId: owner, asStaff: false, entityType: "agency", entityId: agencyId,
      details: { applicationId, inviteId: invite.id },
    });
    expect(JSON.stringify(auditEntry)).not.toContain(result.token);
  });

  test("allows only the owner and only eligible application statuses", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    expect(await outcome(call(null, "POST", `/applications/${applicationId}/agency-invite`, {}))).toBe("not_signed_in");
    expect(await outcome(call(other, "POST", `/applications/${applicationId}/agency-invite`, {}))).toBe("not_found");
    expect(await outcome(call(owner, "POST", `/applications/${randomUUID()}/agency-invite`, {}))).toBe("not_found");

    for (const status of ["submitted", "under_review", "info_requested", "approved"] as const) {
      await db.update(schema.applications).set({ status }).where(eq(schema.applications.id, applicationId));
      const result = await issueInvite(applicationId);
      expect(result.url).toStartWith(`${siteUrl()}/agency-invite/`);
    }
    for (const status of ["draft", "awaiting_guardian", "rejected", "withdrawn"] as const) {
      await db.update(schema.applications).set({ status }).where(eq(schema.applications.id, applicationId));
      expect(await outcome(issueInvite(applicationId)), status).toBe("wrong_state");
    }

    await db.update(schema.applications).set({ status: "submitted" }).where(eq(schema.applications.id, applicationId));
    const [stored] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
    const { createdAgencyId: _removed, ...withoutAgency } = stored!.answers;
    await db.update(schema.applications).set({ answers: withoutAgency }).where(eq(schema.applications.id, applicationId));
    expect(await outcome(issueInvite(applicationId))).toBe("wrong_state");

    const otherOwner = await makeUser();
    const [otherApplication] = await db.insert(schema.applications).values({
      userId: otherOwner, role: "local_agency", status: "submitted", answers: { createdAgencyId: agencyId },
    }).returning();
    expect(await outcome(issueInvite(otherApplication!.id, otherOwner))).toBe("wrong_state");
    expect(await db.$count(schema.agencyInvites)).toBe(1);
  });

  test("refuses claimed, archived and inactive agencies and pending claims", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    await issueInvite(applicationId);
    const [before] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));

    await db.update(schema.agencyProfiles).set({ claimedAt: new Date() }).where(eq(schema.agencyProfiles.id, agencyId));
    expect(await outcome(issueInvite(applicationId))).toBe("wrong_state");
    await db.update(schema.agencyProfiles).set({ claimedAt: null, businessVerifiedAt: new Date() }).where(eq(schema.agencyProfiles.id, agencyId));
    expect(await outcome(issueInvite(applicationId))).toBe("wrong_state");
    await db.update(schema.agencyProfiles).set({ businessVerifiedAt: null, archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, agencyId));
    expect(await outcome(issueInvite(applicationId))).toBe("wrong_state");
    await db.update(schema.agencyProfiles).set({ archivedAt: null, claimable: false }).where(eq(schema.agencyProfiles.id, agencyId));
    expect(await outcome(issueInvite(applicationId))).toBe("wrong_state");
    await db.update(schema.agencyProfiles).set({ claimable: true }).where(eq(schema.agencyProfiles.id, agencyId));
    const [unchanged] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect(unchanged).toEqual(before);

    const pendingClaim = await db.insert(schema.profileClaims).values({
      claimantId: claimant, targetType: "agency", targetId: agencyId, statement: claimStatement,
    }).returning();
    expect(await outcome(issueInvite(applicationId))).toBe("wrong_state");
    await db.delete(schema.profileClaims).where(eq(schema.profileClaims.id, pendingClaim[0]!.id));

    await db.insert(schema.agencyClaims).values({
      agencyId, userId: claimant, position: claimPosition, statement: claimStatement,
    });
    expect(await outcome(issueInvite(applicationId))).toBe("wrong_state");
    await db.delete(schema.agencyClaims).where(eq(schema.agencyClaims.agencyId, agencyId));

    const regenerated = await issueInvite(applicationId);
    expect(regenerated.url).toStartWith(`${siteUrl()}/agency-invite/`);
  });

  test("rotates the token, invalidates the old link and clears usage", async () => {
    const { applicationId } = await submitNewAgency(owner);
    const first = await issueInvite(applicationId);
    const [firstRow] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));

    const second = await issueInvite(applicationId);
    expect(second.token).not.toBe(first.token);
    expect(await lookupAgencyInvite(db, first.token)).toBeNull();
    expect(await lookupAgencyInvite(db, second.token)).toMatchObject({ state: "valid", application: { id: applicationId, userId: owner } });
    const rows = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: firstRow!.id, tokenHash: hashAgencyInviteToken(second.token), usedAt: null, usedBy: null });
    expect(rows[0]!.expiresAt.getTime()).toBeGreaterThanOrEqual(firstRow!.expiresAt.getTime());

    await db.update(schema.agencyInvites).set({ usedAt: new Date(), usedBy: claimant }).where(eq(schema.agencyInvites.id, firstRow!.id));
    const third = await issueInvite(applicationId);
    expect(third.token).not.toBe(second.token);
    expect(await lookupAgencyInvite(db, second.token)).toBeNull();
    const [afterUsed] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect(afterUsed).toMatchObject({ id: firstRow!.id, tokenHash: hashAgencyInviteToken(third.token), usedAt: null, usedBy: null });
  });

  test("blocks regeneration while a claim is pending and allows it after rejection", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    const first = await issueInvite(applicationId);
    const claim = await claimWithInvite(first.token);
    expect(await outcome(issueInvite(applicationId))).toBe("wrong_state");

    await call(claimsStaff, "POST", `/admin/profile-claims/${claim.id}/decide`, { approve: false, reason: "The document could not be read." });
    const regenerated = await issueInvite(applicationId);
    expect(regenerated.token).not.toBe(first.token);
    expect(await lookupAgencyInvite(db, first.token)).toBeNull();
    const [row] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect(row).toMatchObject({ agencyId, tokenHash: hashAgencyInviteToken(regenerated.token), usedAt: null, usedBy: null });
    expect(await outcome(call(claimant, "POST", "/claims", {
      targetType: "agency", targetId: agencyId, statement: claimStatement, files: [await upload(claimant, "claim")],
    }))).toBe("wrong_state");

    const nextClaimant = await makeUser({ name: "Next Claimant" });
    const next = await claimWithInvite(regenerated.token, nextClaimant);
    const [nextRow] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, next.id));
    expect(nextRow).toMatchObject({ claimantId: nextClaimant, targetId: agencyId, position: claimPosition, status: "pending" });
  });

  test("looks up invite states and reports invalid, expired and used links", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    const { token } = await issueInvite(applicationId);
    expect(await lookupAgencyInvite(db, "not-a-real-token")).toBeNull();
    expect(await lookupAgencyInvite(db, "")).toBeNull();
    expect(await lookupAgencyInvite(db, `${token}x`)).toBeNull();

    const valid = await lookupAgencyInvite(db, token);
    expect(valid).toMatchObject({
      state: "valid", application: { id: applicationId, userId: owner },
      agency: { id: agencyId, name: "Invite Claim Agency", kind: "local", country: "IT", city: "Milan", claimable: true },
    });
    expect(valid!.invite.tokenHash).toBe(hashAgencyInviteToken(token));

    expect(await outcome(claimWithInvite("not-a-real-token"))).toBe("not_found");

    await db.update(schema.agencyInvites).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect((await lookupAgencyInvite(db, token))?.state).toBe("expired");
    expect(await outcome(claimWithInvite(token))).toBe("invite_expired");
    await db.update(schema.agencyInvites).set({ expiresAt: new Date(Date.now() + 60_000) }).where(eq(schema.agencyInvites.applicationId, applicationId));

    await db.update(schema.agencyInvites).set({ usedAt: new Date(), usedBy: other }).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect((await lookupAgencyInvite(db, token))?.state).toBe("used");
    expect(await outcome(claimWithInvite(token))).toBe("invite_used");
    await db.update(schema.agencyInvites).set({ usedAt: null, usedBy: null }).where(eq(schema.agencyInvites.applicationId, applicationId));

    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, agencyId));
    expect((await lookupAgencyInvite(db, token))?.state).toBe("archived");
    expect(await outcome(claimWithInvite(token))).toBe("wrong_state");
    await db.update(schema.agencyProfiles).set({ archivedAt: null, claimedAt: new Date() }).where(eq(schema.agencyProfiles.id, agencyId));
    expect((await lookupAgencyInvite(db, token))?.state).toBe("claimed");
    expect(await outcome(claimWithInvite(token))).toBe("wrong_state");
    await db.update(schema.agencyProfiles).set({ claimedAt: null, claimable: false }).where(eq(schema.agencyProfiles.id, agencyId));
    expect((await lookupAgencyInvite(db, token))?.state).toBe("unavailable");
    expect(await outcome(claimWithInvite(token))).toBe("wrong_state");
    await db.update(schema.agencyProfiles).set({ claimable: true }).where(eq(schema.agencyProfiles.id, agencyId));
    expect((await lookupAgencyInvite(db, token))?.state).toBe("valid");
  });

  test("submits an invite claim, marks the invite used and records the position", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    const { token } = await issueInvite(applicationId);
    const [invite] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    const file = await upload(claimant, "claim");
    const { id } = await claimWithInvite(token, claimant, { files: [file] });

    const [claim] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id));
    expect(claim).toMatchObject({
      id, claimantId: claimant, targetType: "agency", targetId: agencyId,
      position: claimPosition, statement: claimStatement, status: "pending", reason: null, decidedBy: null, decidedAt: null,
    });
    expect(await db.select().from(schema.profileClaimDocuments).where(eq(schema.profileClaimDocuments.claimId, id)))
      .toEqual([{ claimId: id, fileId: file }]);
    const [used] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.id, invite!.id));
    expect(used!.usedAt).toBeInstanceOf(Date);
    expect(used!.usedBy).toBe(claimant);
    expect((await lookupAgencyInvite(db, token))?.state).toBe("used");

    const [auditEntry] = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "profile_claim.submit"));
    expect(auditEntry).toMatchObject({
      actorId: claimant, entityType: "profile_claim", entityId: id,
      details: { targetType: "agency", targetId: agencyId, source: "invite", inviteId: invite!.id, applicationId },
    });
    expect(JSON.stringify(auditEntry)).not.toContain(token);

    const notices = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, owner));
    expect(notices.map((notice) => notice.type)).toContain("agency_invite_used");

    const queued = await adminProfileClaims(db, { status: "pending", targetType: "agency" });
    expect(queued.rows.find((row) => row.id === id)).toMatchObject({ position: claimPosition, target: { id: agencyId, inviteOnly: true } });
    expect(await profileClaimForStaff(db, id)).toMatchObject({ position: claimPosition });
    expect((await myProfileClaims(db, claimant)).find((row) => row.id === id)).toMatchObject({ position: claimPosition });

    expect(await outcome(claimWithInvite(token, other))).toBe("invite_used");
    expect(await outcome(issueInvite(applicationId))).toBe("wrong_state");
  });

  test("blocks the inviting applicant, unverified or suspended claimants and existing representatives", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    const { token } = await issueInvite(applicationId);

    expect(await outcome(claimWithInvite(token, owner))).toBe("wrong_state");

    const unverified = await makeUser();
    await db.update(schema.users).set({ emailVerified: false }).where(eq(schema.users.id, unverified));
    expect(await outcome(claimWithInvite(token, unverified))).toBe("email_unverified");
    expect(await outcome(submitAgencyInviteClaim(db, await actorFor(unverified), token, {
      position: claimPosition, statement: claimStatement, files: [await upload(unverified, "claim")],
    }))).toBe("email_unverified");

    const suspended = await makeUser();
    await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, suspended));
    expect(await outcome(claimWithInvite(token, suspended))).toBe("suspended");
    expect(await outcome(submitAgencyInviteClaim(db, await actorFor(suspended), token, {
      position: claimPosition, statement: claimStatement, files: [await upload(suspended, "claim")],
    }))).toBe("suspended");

    const representative = await makeUser();
    await db.insert(schema.agencyRepresentatives).values({ agencyId, userId: representative });
    expect(await outcome(claimWithInvite(token, representative))).toBe("own_profile");

    expect(await db.select().from(schema.profileClaims)).toEqual([]);
    const [invite] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect(invite!.usedAt).toBeNull();
    expect(invite!.usedBy).toBeNull();
  });

  test("validates invite claim position, statement and evidence files", async () => {
    const { applicationId } = await submitNewAgency(owner);
    const { token } = await issueInvite(applicationId);

    expect(await outcome(claimWithInvite(token, claimant, { position: " " }))).toBe("invalid:position=required");
    expect(await outcome(claimWithInvite(token, claimant, { position: "x".repeat(81) }))).toBe("invalid:position=too_long");
    expect(await outcome(claimWithInvite(token, claimant, { statement: "too short" }))).toBe("invalid:statement=too_short");
    expect(await outcome(claimWithInvite(token, claimant, { statement: "x".repeat(1501) }))).toBe("invalid:statement=too_long");
    expect(await outcome(claimWithInvite(token, claimant, { files: [] }))).toBe("invalid:files=files_required");
    expect(await outcome(claimWithInvite(token, claimant, { files: [await upload(claimant, "identity")] }))).toBe("invalid:files=bad_file");
    expect(await outcome(claimWithInvite(token, claimant, { files: [await upload(other, "claim")] }))).toBe("invalid:files=bad_file");
    expect(await outcome(claimWithInvite(token, claimant, { files: [randomUUID()] }))).toBe("invalid:files=bad_file");

    expect(await db.select().from(schema.profileClaims)).toEqual([]);
    const [invite] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect(invite!.usedAt).toBeNull();
    expect(invite!.usedBy).toBeNull();
  });

  test("rejects duplicate pending claims and duplicate targets without consuming the invite", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    const { token } = await issueInvite(applicationId);

    const [legacyPending] = await db.insert(schema.agencyClaims).values({
      agencyId, userId: other, position: claimPosition, statement: claimStatement,
    }).returning();
    expect(await outcome(claimWithInvite(token, claimant))).toBe("already_exists");
    await db.delete(schema.agencyClaims).where(eq(schema.agencyClaims.id, legacyPending!.id));

    const [pending] = await db.insert(schema.profileClaims).values({
      claimantId: other, targetType: "agency", targetId: agencyId, statement: claimStatement,
    }).returning();
    expect(await outcome(claimWithInvite(token, claimant))).toBe("already_exists");
    await db.update(schema.profileClaims).set({ claimantId: claimant }).where(eq(schema.profileClaims.id, pending!.id));
    expect(await outcome(claimWithInvite(token, claimant))).toBe("already_exists");

    const [invite] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    expect(invite!.usedAt).toBeNull();

    await db.update(schema.profileClaims).set({ status: "rejected", reason: "Insufficient evidence.", decidedBy: claimsStaff, decidedAt: new Date() })
      .where(eq(schema.profileClaims.id, pending!.id));
    const { id } = await claimWithInvite(token, claimant);
    const [created] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id));
    expect(created).toMatchObject({ claimantId: claimant, targetId: agencyId, status: "pending" });
  });

  test("locks application before agency and invite when submitting an invite claim", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    const { token } = await issueInvite(applicationId);
    const [invite] = await db.select().from(schema.agencyInvites).where(eq(schema.agencyInvites.applicationId, applicationId));
    const file = await upload(claimant, "claim");
    const actor = await actorFor(claimant);
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
    const submissions: Array<Promise<{ id: string }>> = [];
    try {
      await sql.begin(async (locked) => {
        await locked`select id from applications where id = ${applicationId} for update`;
        submissions.push(submitAgencyInviteClaim(db, actor, token, {
          position: claimPosition, statement: claimStatement, files: [file],
        }));
        let waiting = false;
        for (let attempt = 0; attempt < 100; attempt += 1) {
          const [row] = await locked<{ n: number }[]>`
            select count(*)::int as n from pg_locks where not granted`;
          if ((row?.n ?? 0) > 0) {
            waiting = true;
            break;
          }
          await Bun.sleep(20);
        }
        expect(waiting).toBe(true);
        await locked.unsafe("SET LOCAL lock_timeout = '1000ms'");
        const lockedInvite = await locked<{ id: string }[]>`
          select id from agency_invites where id = ${invite!.id} for update`;
        expect(lockedInvite[0]!.id).toBe(invite!.id);
      });
    } catch (error) {
      for (const submission of submissions) await submission.catch(() => undefined);
      await sql.end({ timeout: 5 });
      throw error;
    }
    const claim = await submissions[0]!;
    await sql.end({ timeout: 5 });
    const [stored] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, claim.id));
    expect(stored).toMatchObject({ claimantId: claimant, targetId: agencyId, position: claimPosition, status: "pending" });
  });

  test("hides invite-only agencies from generic claims while admin-created agencies stay claimable", async () => {
    const { applicationId, agencyId } = await submitNewAgency(owner);
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    const beforeInvite = await resolveClaimTarget(db, "agency", agencyId);
    expect(beforeInvite).toMatchObject({ inviteOnly: false, claimable: true });
    expect(isClaimableTarget(beforeInvite!)).toBe(true);

    await issueInvite(applicationId);
    const target = await resolveClaimTarget(db, "agency", agencyId);
    expect(target).toMatchObject({ inviteOnly: true, claimable: true, archived: false });
    expect(isClaimableTarget(target!)).toBe(false);
    expect(isApprovableTarget(target!)).toBe(true);
    expect(claimCtaHref(target!, agency!.slug, null)).toBeNull();
    expect(await claimCtaHrefFor(db, "agency", agency!.slug, null)).toBeUndefined();
    expect(await claimCtaHrefFor(db, "agency", agency!.slug, await actorFor(claimant))).toBeUndefined();

    expect(await outcome(call(claimant, "POST", "/claims", {
      targetType: "agency", targetId: agencyId, statement: claimStatement, files: [await upload(claimant, "claim")],
    }))).toBe("wrong_state");
    const legacyClaimant = await makeUser({ roles: ["local_agency"], paid: false });
    expect(await outcome(call(legacyClaimant, "POST", `/agencies/${agencyId}/claims`, {
      position: claimPosition, statement: claimStatement, files: [await upload(legacyClaimant, "claim")],
    }))).toBe("wrong_state");
    expect(await db.$count(schema.profileClaims)).toBe(0);
    expect(await db.$count(schema.agencyClaims)).toBe(0);

    const listing = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ claimable: true }).where(eq(schema.agencyProfiles.id, listing.id));
    const generic = await resolveClaimTarget(db, "agency", listing.id);
    expect(generic).toMatchObject({ inviteOnly: false, claimable: true });
    expect(isClaimableTarget(generic!)).toBe(true);
    expect(claimCtaHref(generic!, listing.slug, await actorFor(claimant))).toBe(`/app/claims/new?type=agency&key=${encodeURIComponent(listing.slug)}`);
    const { id: genericClaim } = await call<{ id: string }>(claimant, "POST", "/claims", {
      targetType: "agency", targetId: listing.id, statement: claimStatement, files: [await upload(claimant, "claim")],
    });
    expect((await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, genericClaim)))[0]).toMatchObject({
      targetId: listing.id, position: null, status: "pending",
    });
  });

  test("blocks the applicant from generically claiming their own created agency before invite generation", async () => {
    const { agencyId } = await submitNewAgency(owner);
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    const beforeInvite = await resolveClaimTarget(db, "agency", agencyId);
    expect(beforeInvite).toMatchObject({ inviteOnly: false, claimable: true, archived: false });
    expect(isClaimableTarget(beforeInvite!)).toBe(true);

    expect(await claimCtaHrefFor(db, "agency", agency!.slug, await actorFor(owner))).toBeUndefined();
    expect(await claimCtaHrefFor(db, "agency", agency!.slug, await actorFor(claimant)))
      .toBe(`/app/claims/new?type=agency&key=${encodeURIComponent(agency!.slug)}`);
    expect(await outcome(call(owner, "POST", "/claims", {
      targetType: "agency", targetId: agencyId, statement: claimStatement, files: [await upload(owner, "claim")],
    }))).toBe("own_profile");
    await db.insert(schema.userRoles).values({ userId: owner, role: "local_agency", grantedBy: "test" });
    expect(await outcome(call(owner, "POST", `/agencies/${agencyId}/claims`, {
      position: claimPosition, statement: claimStatement, files: [await upload(owner, "claim")],
    }))).toBe("own_profile");
    expect(await db.$count(schema.profileClaims)).toBe(0);
    expect(await db.$count(schema.agencyClaims)).toBe(0);

    const { id } = await call<{ id: string }>(claimant, "POST", "/claims", {
      targetType: "agency", targetId: agencyId, statement: claimStatement, files: [await upload(claimant, "claim")],
    });
    expect((await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id)))[0]).toMatchObject({
      claimantId: claimant, targetId: agencyId, status: "pending",
    });
  });

  test("approves an invite claim with position, role, claimed and verified business state", async () => {
    for (const [kind, role] of [["local", "local_agency"], ["mother", "mother_agency"]] as const) {
      const loopOwner = await makeUser({ name: `Invite Owner ${kind}` });
      const loopClaimant = await makeUser({ name: `Invite Claimant ${kind}` });
      const { applicationId, agencyId } = await submitNewAgency(loopOwner, kind);
      const { token } = await issueInvite(applicationId, loopOwner);
      const { id } = await claimWithInvite(token, loopClaimant, {
        position: kind === "local" ? "Agency Director" : "Head of Mother Agency",
        files: [await upload(loopClaimant, "claim")],
      });
      const position = kind === "local" ? "Agency Director" : "Head of Mother Agency";

      const queue = await adminProfileClaims(db, { status: "pending", targetType: "agency" });
      expect(queue.rows.find((row) => row.id === id)).toMatchObject({ position, target: { inviteOnly: true } });
      expect(await profileClaimForStaff(db, id)).toMatchObject({ position });

      await call(claimsStaff, "POST", `/admin/profile-claims/${id}/decide`, { approve: true });

      const [claim] = await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id));
      expect(claim).toMatchObject({ status: "verified", decidedBy: claimsStaff, position });
      const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
      expect(agency).toMatchObject({ claimable: false, archivedAt: null });
      expect(agency!.claimedAt).toBeInstanceOf(Date);
      expect(agency!.businessVerifiedAt).toBeInstanceOf(Date);
      const representatives = await db.select().from(schema.agencyRepresentatives).where(eq(schema.agencyRepresentatives.agencyId, agencyId));
      expect(representatives).toHaveLength(1);
      expect(representatives[0]).toMatchObject({ userId: loopClaimant, position, revokedAt: null });
      expect(representatives[0]!.verifiedAt).toBeInstanceOf(Date);
      expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, loopClaimant))).map((row) => row.role)).toEqual([role]);
      expect(await db.select().from(schema.memberships).where(eq(schema.memberships.userId, loopClaimant))).toEqual([]);

      const [approvalAudit] = await db.select().from(schema.auditLogs).where(and(
        eq(schema.auditLogs.action, "profile_claim.approve"), eq(schema.auditLogs.entityId, id),
      ));
      expect(approvalAudit).toMatchObject({
        actorId: claimsStaff, asStaff: true,
        details: { targetType: "agency", targetId: agencyId, outcome: "claimed", role, position },
      });
      expect((await db.select().from(schema.auditLogs).where(and(
        eq(schema.auditLogs.action, "agency.claim"), eq(schema.auditLogs.entityId, agencyId),
      )))).toHaveLength(1);
      const notices = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, loopClaimant));
      expect(notices.map((notice) => notice.type)).toContain("profile_claim_approved");
      expect((await myProfileClaims(db, loopClaimant)).find((row) => row.id === id)).toMatchObject({
        status: "verified", position, editHref: "/app/organisation",
      });
      expect(await outcome(issueInvite(applicationId, loopOwner))).toBe("wrong_state");
    }
  });
});
