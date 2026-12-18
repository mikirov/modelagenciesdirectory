import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { audit } from "@/lib/domain/audit";
import { db, makeAgency, makeModel, makeUser, reset } from "./setup";

/** Drizzle wraps driver errors, so look at the cause as well. */
async function refusal(run: PromiseLike<unknown>): Promise<string> {
  try {
    await run;
    return "accepted";
  } catch (error) {
    const cause = (error as { cause?: { constraint_name?: string; message?: string } }).cause;
    return cause?.constraint_name ?? cause?.message ?? String(error);
  }
}

describe("the database refuses what the application should never attempt", () => {
  let memberId: string, agencyId: string, modelId: string, relationshipId: string;

  beforeAll(async () => {
    await reset();
    memberId = await makeUser({ roles: ["represented_model"] });
    agencyId = (await makeAgency("mother")).id;
    modelId = (await makeModel(await makeUser({ roles: ["represented_model"] }))).id;
    const [relationship] = await db.insert(schema.professionalRelationships).values({
      userId: memberId, role: "represented_model", targetAgencyId: agencyId, kind: "placement", startedOn: "2026-01-01", description: "Synthetic", status: "verified",
    }).returning();
    relationshipId = relationship!.id;
  });

  const text = { title: "Synthetic", body: "Synthetic review body" };

  test("agency review by a photographer", async () => {
    expect(await refusal(db.insert(schema.agencyReviews).values({ ...text, reviewerId: memberId, reviewerRole: "photographer", agencyId, relationshipId }))).toBe("agency_review_direction");
  });
  test("agency review by a freelance model", async () => {
    expect(await refusal(db.insert(schema.agencyReviews).values({ ...text, reviewerId: memberId, reviewerRole: "freelance_model", agencyId, relationshipId }))).toBe("agency_review_direction");
  });
  test("model review by a represented model", async () => {
    expect(await refusal(db.insert(schema.modelReviews).values({ ...text, reviewerId: memberId, reviewerRole: "represented_model", modelId, relationshipId }))).toBe("model_review_direction");
  });
  test("relationship with two targets, or the wrong kind of target", async () => {
    const base = { userId: memberId, kind: "booking" as const, startedOn: "2026-01-01", description: "Synthetic" };
    expect(await refusal(db.insert(schema.professionalRelationships).values({ ...base, role: "mother_agency", targetAgencyId: agencyId, targetModelId: modelId }))).toMatch(/relationship_/);
    expect(await refusal(db.insert(schema.professionalRelationships).values({ ...base, role: "photographer", targetAgencyId: agencyId }))).toBe("relationship_direction");
  });
  test("one live review per relationship, conduct-only categories, scores 1 to 5", async () => {
    const values = { ...text, reviewerId: memberId, reviewerRole: "represented_model" as const, agencyId, relationshipId };
    const [review] = await db.insert(schema.agencyReviews).values(values).returning();
    expect(await refusal(db.insert(schema.agencyReviews).values(values))).toBe("agency_review_per_relationship");
    expect(await refusal(db.insert(schema.reviewScores).values({ agencyReviewId: review!.id, dimension: "punctuality", score: 3 }))).toBe("review_score_dimension");
    expect(await refusal(db.insert(schema.reviewScores).values({ agencyReviewId: review!.id, dimension: "management", score: 6 }))).toBe("review_score_range");
  });
  test("a financial report whose net or outstanding does not add up", async () => {
    const [booking] = await db.insert(schema.bookingRecords).values({
      userId: memberId, reference: "SYN-1", category: "runway", country: "IT", city: "Milan", startsOn: "2026-02-01", endsOn: "2026-02-02",
    }).returning();
    const base = { userId: memberId, bookingId: booking!.id, currency: "EUR", invoiceStatus: "partly_paid" as const, grossAmount: "1000.10", invoicedAmount: "1000.10", receivedAmount: "400.05", deductionsAmount: "200.02" };
    expect(await refusal(db.insert(schema.financialReports).values({ ...base, outstandingAmount: "600.05", netAmount: "800.09" }))).toBe("report_net_exact");
    expect(await refusal(db.insert(schema.financialReports).values({ ...base, outstandingAmount: "600.00", netAmount: "800.08" }))).toBe("report_outstanding_exact");
    expect(await refusal(db.insert(schema.financialReports).values({ ...base, outstandingAmount: "600.05", netAmount: "800.08" }))).toBe("accepted");
  });
  test("the audit log cannot be edited or deleted", async () => {
    await audit(db, { actorId: memberId, action: "test.entry", entityType: "test", entityId: "1" });
    expect(await refusal(db.update(schema.auditLogs).set({ action: "changed" }).where(eq(schema.auditLogs.entityId, "1")))).toContain("append-only");
    expect(await refusal(db.delete(schema.auditLogs).where(eq(schema.auditLogs.entityId, "1")))).toContain("append-only");
  });
  test("an appeal cannot be decided by the person who decided the dispute", async () => {
    const [first, second] = [await makeUser({ staff: ["case_reviewer"] }), await makeUser({ staff: ["case_reviewer"] })];
    const [review] = await db.select().from(schema.agencyReviews).limit(1);
    const [dispute] = await db.insert(schema.reviewDisputes).values({
      agencyReviewId: review!.id, openedBy: memberId, reason: "inaccurate", statement: "Synthetic", status: "decided", outcome: "upheld", rationale: "Synthetic", policyBasis: "Synthetic", decidedBy: first,
    }).returning();
    const appeal = (decidedBy: string) => db.insert(schema.reviewAppeals).values({ disputeId: dispute!.id, openedBy: memberId, grounds: "Synthetic", status: "decided", outcome: "confirmed", decidedBy });
    expect(await refusal(appeal(first))).toContain("different reviewer");
    expect(await refusal(appeal(second))).toBe("accepted");
  });
});
