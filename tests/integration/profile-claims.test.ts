import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { db, makeUser, reset, upload } from "./setup";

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

describe("profile claims schema", () => {
  let claimant: string, otherClaimant: string, fileId: string;

  beforeEach(async () => {
    await reset();
    claimant = await makeUser();
    otherClaimant = await makeUser();
    fileId = await upload(claimant, "claim");
  });

  const claim = (overrides: Record<string, unknown> = {}) => ({
    claimantId: claimant,
    targetType: "model" as const,
    targetId: "model-target-1",
    statement: "I am the person behind this profile and can prove it.",
    ...overrides,
  });

  test("stores a pending claim and its evidence document", async () => {
    const [created] = await db.insert(schema.profileClaims).values(claim()).returning();
    expect(created).toMatchObject({
      claimantId: claimant, targetType: "model", targetId: "model-target-1",
      statement: "I am the person behind this profile and can prove it.",
      status: "pending", reason: null, decidedBy: null, decidedAt: null,
    });
    expect(created!.createdAt).toBeInstanceOf(Date);

    await db.insert(schema.profileClaimDocuments).values({ claimId: created!.id, fileId });
    const [document] = await db.select().from(schema.profileClaimDocuments).where(eq(schema.profileClaimDocuments.claimId, created!.id));
    expect(document).toEqual({ claimId: created!.id, fileId });
  });

  test("stores each allowed target type", async () => {
    for (const targetType of ["model", "photographer", "brand", "agency"] as const) {
      const [stored] = await db.insert(schema.profileClaims).values(claim({ targetType, targetId: `target-${targetType}` })).returning();
      expect(stored!.targetType).toBe(targetType);
    }
  });

  test("refuses an unknown target type", async () => {
    expect(await refusal(db.insert(schema.profileClaims).values(claim({ targetType: "unknown" as never })))).toBe("profile_claim_target_type");
  });

  test("blocks a second pending claim by the same claimant for the same target", async () => {
    await db.insert(schema.profileClaims).values(claim());
    expect(await refusal(db.insert(schema.profileClaims).values(claim({ statement: "Another statement long enough to pass." }))))
      .toBe("profile_claims_pending_claimant_target_idx");
  });

  test("blocks a second pending claim by another claimant for the same target", async () => {
    await db.insert(schema.profileClaims).values(claim());
    expect(await refusal(db.insert(schema.profileClaims).values(claim({ claimantId: otherClaimant }))))
      .toBe("profile_claims_pending_target_idx");
  });

  test("allows a new pending claim after the first is rejected", async () => {
    const reject = (id: string) => db.update(schema.profileClaims)
      .set({ status: "rejected", reason: "Insufficient evidence", decidedBy: otherClaimant, decidedAt: new Date() })
      .where(eq(schema.profileClaims.id, id));

    const [first] = await db.insert(schema.profileClaims).values(claim()).returning();
    await reject(first!.id);
    const [sameClaimant] = await db.insert(schema.profileClaims).values(claim()).returning();
    expect(sameClaimant!.status).toBe("pending");

    await reject(sameClaimant!.id);
    const [otherClaimantAgain] = await db.insert(schema.profileClaims).values(claim({ claimantId: otherClaimant })).returning();
    expect(otherClaimantAgain!.status).toBe("pending");
  });

  test("cascade deletes claim documents when the claim is deleted", async () => {
    const [created] = await db.insert(schema.profileClaims).values(claim()).returning();
    await db.insert(schema.profileClaimDocuments).values({ claimId: created!.id, fileId });
    await db.delete(schema.profileClaims).where(eq(schema.profileClaims.id, created!.id));
    expect(await db.select().from(schema.profileClaimDocuments)).toEqual([]);
  });
});

describe("migration 0007", () => {
  type Snapshot = { id: string; prevId: string; tables: Record<string, unknown>; enums: Record<string, unknown> };

  test("only adds the profile claim tables, indexes and foreign keys", () => {
    const journal = readJson("meta/_journal.json") as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find((item) => item.idx === 7);
    expect(entry?.tag).toMatch(/^0007_/);
    const sql = readFileSync(new URL(`${entry!.tag}.sql`, drizzleDir), "utf8");
    expect(sql).toContain(`CREATE TABLE "profile_claims"`);
    expect(sql).toContain(`CREATE TABLE "profile_claim_documents"`);
    expect(sql).toContain(`CREATE UNIQUE INDEX "profile_claims_pending_claimant_target_idx"`);
    expect(sql).toContain(`CREATE UNIQUE INDEX "profile_claims_pending_target_idx"`);
    expect(sql).not.toMatch(/ALTER TABLE "(agency_claims|verification_documents|agency_profiles|model_profiles|photographer_profiles|brand_client_profiles)"/);

    const previous = readJson("meta/0006_snapshot.json") as Snapshot;
    const current = readJson("meta/0007_snapshot.json") as Snapshot;
    expect(current.prevId).toBe(previous.id);
    expect(current.enums).toEqual(previous.enums);
    const expectedTables = [...Object.keys(previous.tables), "public.profile_claims", "public.profile_claim_documents"].sort();
    expect(Object.keys(current.tables).sort()).toEqual(expectedTables);
    for (const [key, before] of Object.entries(previous.tables)) expect(current.tables[key]).toEqual(before);
  });
});
