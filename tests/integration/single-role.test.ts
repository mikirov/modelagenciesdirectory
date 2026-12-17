import { beforeEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { actorFor, call, db, makeModel, makeUser, outcome, reset, upload } from "./setup";

const modelInput = (overrides: Record<string, unknown> = {}) => ({
  role: "freelance_model", professionalName: "Synthetic Single Role", dateOfBirth: "1998-04-04", country: "BG", city: "Sofia",
  portfolioUrl: "https://portfolio.example.test", experience: "Synthetic experience for an automated test.", ...overrides,
});

async function verifyAll(staff: string, applicationId: string) {
  for (const check of await db.select().from(schema.verificationRecords).where(eq(schema.verificationRecords.applicationId, applicationId))) {
    await call(staff, "POST", `/admin/verifications/${check.id}/decide`, { status: "verified" });
  }
}

describe("single member role per account", () => {
  let staff: string;
  beforeEach(async () => {
    await reset();
    staff = await makeUser({ staff: ["super_admin"] });
  });

  test("the database allows only one active member role per user", async () => {
    const user = await makeUser();
    await db.insert(schema.userRoles).values({ userId: user, role: "represented_model", grantedBy: "test" });
    const duplicate = await db.insert(schema.userRoles).values({ userId: user, role: "photographer", grantedBy: "test" }).catch((error: unknown) => error) as { cause?: { constraint_name?: string } };
    expect(duplicate.cause?.constraint_name).toBe("user_roles_one_active_idx");
    await db.update(schema.userRoles).set({ revokedAt: new Date() }).where(eq(schema.userRoles.userId, user));
    await db.insert(schema.userRoles).values({ userId: user, role: "photographer", grantedBy: "test" });
    expect((await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, user))).filter((row) => !row.revokedAt).map((row) => row.role)).toEqual(["photographer"]);
  });

  test("users with a role or an application in progress cannot start another one", async () => {
    const applicant = await makeUser();
    const first = await call<{ id: string }>(applicant, "POST", "/applications", modelInput());
    const photographerInput = async () => modelInput({
      role: "photographer", portfolioUrl: "https://photo.example.test", experience: "Synthetic photography experience.",
      identityFiles: [await upload(applicant, "identity")], proofFiles: [await upload(applicant, "professional_proof")],
    });
    expect(await outcome(call(applicant, "POST", "/applications", await photographerInput()))).toBe("application_exists");
    await call(applicant, "POST", `/applications/${first.id}/withdraw`, {});
    expect(await outcome(call(applicant, "POST", "/applications", await photographerInput()))).toBe("ok");

    const member = await makeUser({ roles: ["photographer"] });
    expect(await outcome(call(member, "POST", "/applications", modelInput()))).toBe("role_exists");
  });

  test("approving an application refuses to add a different active role", async () => {
    const user = await makeUser();
    const { id } = await call<{ id: string }>(user, "POST", "/applications", modelInput());
    await call(staff, "POST", `/admin/applications/${id}/start`);
    await verifyAll(staff, id);
    await db.insert(schema.userRoles).values({ userId: user, role: "photographer", grantedBy: "test" });
    expect(await outcome(call(staff, "POST", `/admin/applications/${id}/approve`))).toBe("role_exists");
    expect((await db.select().from(schema.applications).where(eq(schema.applications.id, id)))[0]!.status).toBe("under_review");
  });

  test("claim approval refuses to add a different active role", async () => {
    const claimant = await makeUser({ roles: ["photographer"] });
    const placeholder = await makeUser();
    await db.update(schema.users).set({ email: `unclaimed-${randomUUID().slice(0, 8)}@unclaimed.invalid` }).where(eq(schema.users.id, placeholder));
    const target = await makeModel(placeholder);
    await db.update(schema.modelProfiles).set({ claimable: true }).where(eq(schema.modelProfiles.id, target.id));
    const evidence = await upload(claimant, "claim");
    const { id } = await call<{ id: string }>(claimant, "POST", "/claims", {
      targetType: "model", targetId: target.id, statement: "I am the person behind this profile and can prove it.", files: [evidence],
    });
    expect(await outcome(call(staff, "POST", `/admin/profile-claims/${id}/decide`, { approve: true }))).toBe("role_exists");
    expect((await db.select().from(schema.profileClaims).where(eq(schema.profileClaims.id, id)))[0]!.status).toBe("pending");
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, target.id)))[0]).toMatchObject({ claimable: true, userId: placeholder });
  });

  test("a super administrator can review and approve their own application", async () => {
    const { id } = await call<{ id: string }>(staff, "POST", "/applications", modelInput());
    expect(await outcome(call(staff, "POST", `/admin/applications/${id}/start`))).toBe("ok");
    await verifyAll(staff, id);
    expect(await outcome(call(staff, "POST", `/admin/applications/${id}/request-information`, { message: "Please clarify your experience." }))).toBe("ok");
    await call(staff, "POST", "/applications", modelInput({ experience: "Updated synthetic experience for the super administrator." }));
    await call(staff, "POST", `/admin/applications/${id}/start`);
    await verifyAll(staff, id);
    expect(await outcome(call(staff, "POST", `/admin/applications/${id}/approve`))).toBe("ok");
    expect((await db.select().from(schema.applications).where(eq(schema.applications.id, id)))[0]!.status).toBe("approved");
    expect((await actorFor(staff)).roles).toEqual(["freelance_model"]);
  });

  test("migration 0009 revokes extra active roles before adding the unique index", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync(new URL("../../drizzle/0009_calm_vulcan.sql", import.meta.url), "utf8");
    const cleanup = sql.indexOf(`UPDATE "user_roles" SET "revoked_at" = now()`);
    const index = sql.indexOf(`CREATE UNIQUE INDEX "user_roles_one_active_idx"`);
    expect(cleanup).toBeGreaterThanOrEqual(0);
    expect(index).toBeGreaterThan(cleanup);
  });
});
