import { beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { openFile } from "@/lib/domain/files";
import { searchModels } from "@/lib/domain/models";
import { defaultSettings } from "@/lib/domain/settings";
import { actorFor, call, db, makeAgency, makeModel, makeUser, outcome, reset, upload } from "./setup";

beforeEach(reset);

test("staff who represent the reviewed agency cannot open the evidence about it", async () => {
  const insider = await makeUser({ roles: ["mother_agency"], staff: ["verification_reviewer"] });
  const agency = await makeAgency("mother", insider);
  const model = await makeUser({ roles: ["represented_model"] });
  const file = await upload(model, "relationship");
  await call(model, "POST", "/relationships", { agencyId: agency.id, kind: "booking", startedOn: "2026-01-10", endedOn: "2026-02-10", description: "Synthetic booking for an automated test.", files: [file] });
  expect(await outcome(openFile(db, await actorFor(insider), file))).toBe("not_found");
  expect(await outcome(openFile(db, await actorFor(await makeUser({ staff: ["verification_reviewer"] })), file))).toBe("ok");
  // Their work on other agencies is not affected.
  const other = await makeAgency("mother");
  const second = await upload(model, "relationship");
  await call(model, "POST", "/relationships", { agencyId: other.id, kind: "booking", startedOn: "2026-03-10", endedOn: "2026-04-10", description: "Another synthetic booking for a test.", files: [second] });
  expect(await outcome(openFile(db, await actorFor(insider), second))).toBe("ok");
});

test("whoever decided one appeal cannot take the next one in the same case", async () => {
  const [first, second, third] = [await makeUser({ staff: ["case_reviewer"] }), await makeUser({ staff: ["case_reviewer"] }), await makeUser({ staff: ["case_reviewer"] })];
  const owner = await makeUser({ roles: ["mother_agency"] });
  const agency = await makeAgency("mother", owner);
  const model = await makeUser({ roles: ["represented_model"] });
  const [relationship] = await db.insert(schema.professionalRelationships).values({ userId: model, role: "represented_model", targetAgencyId: agency.id, kind: "booking", startedOn: "2026-01-10", description: "Synthetic", status: "verified" }).returning();
  const [review] = await db.insert(schema.agencyReviews).values({ reviewerId: model, reviewerRole: "represented_model", agencyId: agency.id, relationshipId: relationship!.id, title: "Synthetic", body: "Synthetic", status: "published" }).returning();
  const [dispute] = await db.insert(schema.reviewDisputes).values({ agencyReviewId: review!.id, openedBy: owner, reason: "other", statement: "Synthetic", status: "decided", outcome: "upheld", rationale: "Synthetic", policyBasis: "no_breach", decidedBy: first }).returning();
  await db.insert(schema.reviewAppeals).values({ disputeId: dispute!.id, openedBy: owner, grounds: "Synthetic", status: "decided", outcome: "confirmed", rationale: "Synthetic", decidedBy: second });
  const [open] = await db.insert(schema.reviewAppeals).values({ disputeId: dispute!.id, openedBy: model, grounds: "Synthetic" }).returning();
  for (const earlier of [first, second]) expect(await outcome(call(earlier, "POST", `/admin/appeals/${open!.id}/start`))).toBe("same_reviewer");
  expect(await outcome(call(third, "POST", `/admin/appeals/${open!.id}/start`))).toBe("ok");
});

test("a suspended model leaves the directory until the suspension is lifted", async () => {
  const model = await makeUser({ roles: ["represented_model"] });
  await makeModel(model);
  const viewer = await actorFor(await makeUser({ roles: ["mother_agency"] }));
  const total = async () => (await searchModels(db, viewer, defaultSettings(), { page: 1 })).total;
  expect(await total()).toBe(1);
  await db.update(schema.users).set({ suspendedAt: new Date() }).where(eq(schema.users.id, model));
  expect(await total()).toBe(0);
  await db.update(schema.users).set({ suspendedAt: null }).where(eq(schema.users.id, model));
  expect(await total()).toBe(1);
});

test("when a guardian withdraws, nothing stays waiting for them", async () => {
  const minor = await makeUser({ roles: ["represented_model"] });
  await makeModel(minor, `${new Date().getFullYear() - 16}-01-01`);
  const guardian = await makeUser();
  const [link] = await db.insert(schema.guardianRelationships).values({ minorUserId: minor, guardianUserId: guardian, guardianName: "Synthetic", guardianEmail: "g@example.test", relationship: "Mother", status: "verified" }).returning();
  const agency = await makeAgency("mother");
  const [relationship] = await db.insert(schema.professionalRelationships).values({ userId: minor, role: "represented_model", targetAgencyId: agency.id, kind: "booking", startedOn: "2026-01-10", description: "Synthetic", status: "awaiting_guardian" }).returning();
  const [review] = await db.insert(schema.agencyReviews).values({ reviewerId: minor, reviewerRole: "represented_model", agencyId: agency.id, relationshipId: relationship!.id, title: "Synthetic", body: "Synthetic", status: "awaiting_guardian" }).returning();
  await call(guardian, "POST", `/guardian/relationships/${link!.id}/withdraw`, {});
  expect((await db.select({ status: schema.professionalRelationships.status }).from(schema.professionalRelationships))[0]!.status).toBe("rejected");
  expect((await db.select({ status: schema.agencyReviews.status }).from(schema.agencyReviews).where(eq(schema.agencyReviews.id, review!.id)))[0]!.status).toBe("withdrawn");
});

test("at 18 a guardian's control ends by itself", async () => {
  const { dispatchTo, released } = { dispatchTo: (await import("@/lib/domain/notify")).notify, released: (await import("@/lib/domain/guardians")).releaseAdults };
  const { wardsOf } = await import("@/lib/domain/guardians");
  const { partyOf } = await import("@/lib/domain/cases");
  const { getReview } = await import("@/lib/domain/reviews");
  const year = new Date().getFullYear();
  const member = await makeUser({ roles: ["represented_model"] });
  const guardian = await makeUser();
  const profile = await makeModel(member, `${year - 16}-01-01`);
  const [link] = await db.insert(schema.guardianRelationships).values({ minorUserId: member, guardianUserId: guardian, guardianName: "Synthetic", guardianEmail: "g@example.test", relationship: "Mother", status: "verified" }).returning();
  const agency = await makeAgency("mother");
  const [relationship] = await db.insert(schema.professionalRelationships).values({ userId: member, role: "represented_model", targetAgencyId: agency.id, kind: "booking", startedOn: "2026-01-10", description: "Synthetic", status: "verified" }).returning();
  const [review] = await db.insert(schema.agencyReviews).values({ reviewerId: member, reviewerRole: "represented_model", agencyId: agency.id, relationshipId: relationship!.id, title: "Synthetic", body: "Synthetic", status: "awaiting_guardian" }).returning();
  const [approval] = await db.insert(schema.guardianApprovals).values({ guardianRelationshipId: link!.id, subject: "agency_review", subjectId: review!.id }).returning();
  const file = await upload(member, "financial");
  const noticesOf = async (id: string) => (await db.select().from(schema.notifications).where(eq(schema.notifications.userId, id))).length;

  const state = async () => ({
    file: await outcome(openFile(db, await actorFor(guardian), file)), wards: (await wardsOf(db, guardian)).length,
    dispute: (await partyOf(db, await actorFor(guardian), (await getReview(db, "agency", review!.id))!))?.mayAct ?? false, released: await released(db),
  });
  expect(await state()).toEqual({ file: "ok", wards: 1, dispute: true, released: 0 });
  await dispatchTo(db, { userId: member, type: "review_published", href: "/app/reviews" });
  expect(await noticesOf(guardian)).toBe(1);

  await db.update(schema.modelPrivate).set({ dateOfBirth: `${year - 19}-01-01` }).where(eq(schema.modelPrivate.modelProfileId, profile.id));
  expect(await outcome(call(guardian, "POST", `/guardian/approvals/${approval!.id}/decide`, { approve: false }))).toBe("wrong_state");
  expect(await state()).toEqual({ file: "not_found", wards: 0, dispute: false, released: 1 });
  expect((await getReview(db, "agency", review!.id))!.status).toBe("submitted");
  await dispatchTo(db, { userId: member, type: "review_published", href: "/app/reviews" });
  expect(await noticesOf(guardian)).toBe(1);
});

test("reports about the safety of someone under 18 come first", async () => {
  const { abuseQueue } = await import("@/lib/domain/cases");
  const reporter = await makeUser();
  const agency = await makeAgency("mother");
  for (const [category, minutes] of [["fake", 30], ["minor_safety", 5], ["other", 60]] as const) await db.insert(schema.abuseReports).values({ reporterId: reporter, subjectType: "agency", subjectId: agency.id, category, body: "Synthetic report text.", createdAt: new Date(Date.now() - minutes * 60_000) });
  expect((await abuseQueue(db, { status: "open", page: 1 })).rows.map((row) => row.report.category)).toEqual(["minor_safety", "other", "fake"]);
});
