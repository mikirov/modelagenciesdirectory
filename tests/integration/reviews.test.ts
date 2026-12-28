import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { AGENCY_DIMENSIONS, BRAND_DIMENSIONS, MEMBER_ROLES, MODEL_DIMENSIONS, PHOTOGRAPHER_DIMENSIONS } from "@/lib/domain/constants";
import { releaseAdults } from "@/lib/domain/guardians";
import { publishedReviews } from "@/lib/domain/published-reviews";
import { publishDue } from "@/lib/domain/reviews";
import { agencyAnswers, call, db, makeAgency, makeBrand, makeModel, makePhotographer, makeUser, outcome, reset, setSetting, upload } from "./setup";

const scores = (dimensions: readonly string[], value = 4) => Object.fromEntries(dimensions.map((dimension) => [dimension, value]));
const text = { title: "Synthetic review title", body: "Synthetic review text written by an automated test. It describes the work and nothing else.", truthful: true };
const agencyReview = { ...text, scores: scores(AGENCY_DIMENSIONS), answers: agencyAnswers };
const modelReview = { ...text, scores: scores(MODEL_DIMENSIONS) };
const photographerReview = { ...text, scores: scores(PHOTOGRAPHER_DIMENSIONS) };
const brandReview = { ...text, scores: scores(BRAND_DIMENSIONS) };

let moderator: string, verifier: string, judge: string, judge2: string;
beforeEach(async () => {
  await reset();
  moderator = await makeUser({ staff: ["content_moderator"] });
  verifier = await makeUser({ staff: ["verification_reviewer"] });
  judge = await makeUser({ staff: ["case_reviewer"] });
  judge2 = await makeUser({ staff: ["case_reviewer"] });
});

interface Target { agencyId?: string; modelId?: string; photographerId?: string; brandId?: string }
async function relate(userId: string, target: Target, verify = true) {
  const { id } = await call<{ id: string }>(userId, "POST", "/relationships", { ...target, kind: "booking", startedOn: "2026-01-10", endedOn: "2026-02-10", description: "Synthetic booking for an automated test.", files: [await upload(userId, "relationship")] });
  if (verify) await call(verifier, "POST", `/admin/relationships/${id}/decide`, { status: "verified" });
  return id;
}
async function setup() {
  const owner = await makeUser({ roles: ["mother_agency"], paid: false });
  const agency = await makeAgency("mother", owner);
  const model = await makeUser({ roles: ["represented_model"] });
  const { id } = await call<{ id: string }>(model, "POST", "/reviews", { relationshipId: await relate(model, { agencyId: agency.id }), ...agencyReview });
  return { owner, agency, model, id };
}
const statusOf = async (id: string) => (await db.select({ status: schema.agencyReviews.status }).from(schema.agencyReviews).where(eq(schema.agencyReviews.id, id)))[0]!.status;
const moderate = (id: string, action: string, extra = {}, by = moderator) => call(by, "POST", `/admin/reviews/agency/${id}/moderate`, { action, ...extra });
const visible = (agencyId: string) => publishedReviews(db, "agency", agencyId);

describe("who can document and review what", () => {
  test("every role, through the real API", async () => {
    const targets: Target[] = [
      { agencyId: (await makeAgency("mother")).id }, { modelId: (await makeModel(await makeUser({ roles: ["represented_model"] }))).id },
      { photographerId: await makePhotographer() }, { brandId: await makeBrand() },
    ];
    for (const role of MEMBER_ROLES) {
      const user = await makeUser({ roles: [role] });
      for (const target of targets) expect([role, target, await outcome(relate(user, target, false))]).toEqual([role, target, "ok"]);
    }
  });

  test("nobody documents work with themselves or their own agency", async () => {
    const owner = await makeUser({ roles: ["mother_agency"] });
    const model = await makeUser({ roles: ["represented_model"] });
    const [photographer, brand] = [await makePhotographer(), await makeBrand()];
    expect(await outcome(relate(owner, { agencyId: (await makeAgency("mother", owner)).id }, false))).toBe("own_organisation");
    expect(await outcome(relate(model, { modelId: (await makeModel(model)).id }, false))).toBe("own_organisation");
    expect(await outcome(relate(photographer, { photographerId: photographer }, false))).toBe("own_organisation");
    expect(await outcome(relate(brand, { brandId: brand }, false))).toBe("own_organisation");
  });

  test("a review needs the member's own, verified relationship, and only one per relationship", async () => {
    const agency = await makeAgency("mother");
    const [model, other] = [await makeUser({ roles: ["represented_model"] }), await makeUser({ roles: ["represented_model"] })];
    const pending = await relate(model, { agencyId: agency.id }, false);
    expect(await outcome(call(model, "POST", "/reviews", { relationshipId: pending, ...agencyReview }))).toBe("relationship_required");
    await call(verifier, "POST", `/admin/relationships/${pending}/decide`, { status: "verified" });
    expect(await outcome(call(other, "POST", "/reviews", { relationshipId: pending, ...agencyReview }))).toBe("relationship_required");
    expect(await outcome(call(model, "POST", "/reviews", { relationshipId: pending, ...agencyReview }))).toBe("ok");
    expect(await outcome(call(model, "POST", "/reviews", { relationshipId: pending, ...agencyReview }))).toBe("review_exists");
  });

  test("text and scores are checked", async () => {
    const photographer = await makeUser({ roles: ["photographer"] });
    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const relationshipId = await relate(photographer, { modelId: model.id });
    const send = (change: object) => outcome(call(photographer, "POST", "/reviews", { relationshipId, ...modelReview, ...change }));
    expect(await send({ body: `${text.body} She was very attractive.` })).toBe("invalid:body=appearance_content");
    expect(await send({ body: `${text.body} Call +359 88 123 4567.` })).toBe("invalid:body=contact_details");
    expect(await send({ scores: { ...modelReview.scores, punctuality: 6 } })).toBe("invalid:scores=scores_incomplete");
    expect(await send({ scores: { ...modelReview.scores, appearance: 5 } })).toBe("invalid:scores=scores_incomplete");
    expect(await send({ scores: {} })).toBe("invalid:scores=scores_incomplete");
    expect(await send({ truthful: false })).toBe("invalid:truthful=must_agree");
    expect(await send({})).toBe("ok");
  });
});

describe("moderation and right of reply", () => {
  test("nothing is public before moderation and the reply window", async () => {
    const { owner, agency, model, id } = await setup();
    expect(await visible(agency.id)).toHaveLength(0);
    expect(await outcome(call(owner, "POST", `/reviews/agency/${id}/response`, { body: "Synthetic reply, too early to be sent." }))).toBe("wrong_state");
    await moderate(id, "approve");
    expect(await statusOf(id)).toBe("right_of_reply");
    expect(await visible(agency.id)).toHaveLength(0);
    expect(await outcome(moderate(id, "publish"))).toBe("wrong_state");
    // The agency replies without paying for anything.
    expect(await outcome(call(model, "POST", `/reviews/agency/${id}/response`, { body: "Synthetic reply from the wrong person." }))).toBe("not_reviewed_party");
    await call(owner, "POST", `/reviews/agency/${id}/response`, { body: "Synthetic reply from the agency." });
    await db.update(schema.agencyReviews).set({ replyDeadline: new Date(Date.now() - 1000) });
    expect(await publishDue(db)).toBe(0); // the reply is still being checked
    const [response] = await db.select().from(schema.reviewResponses);
    await call(moderator, "POST", `/admin/responses/${response!.id}/decide`, { approve: true });
    const [published] = await visible(agency.id);
    expect(published).toMatchObject({ response: "Synthetic reply from the agency.", reviewerRole: "represented_model" });
    expect(JSON.stringify(published)).not.toContain(model);
  });

  test("the daily job publishes after the window, and unclaimed agencies have no wait", async () => {
    const first = await setup();
    await moderate(first.id, "approve");
    expect(await publishDue(db)).toBe(0);
    await db.update(schema.agencyReviews).set({ replyDeadline: new Date(Date.now() - 1000) });
    expect(await publishDue(db)).toBe(1);
    const agency = await makeAgency("mother");
    const model = await makeUser({ roles: ["represented_model"] });
    const { id } = await call<{ id: string }>(model, "POST", "/reviews", { relationshipId: await relate(model, { agencyId: agency.id }), ...agencyReview });
    await moderate(id, "approve");
    expect(await statusOf(id)).toBe("published");
  });

  test("rejection needs a reason, and staff connected to the case cannot decide", async () => {
    const { owner, id } = await setup();
    expect(await outcome(moderate(id, "reject"))).toBe("invalid:message=required");
    await db.insert(schema.staffRoles).values({ userId: owner, role: "content_moderator", grantedBy: "test" });
    await db.update(schema.users).set({ twoFactorEnabled: true }).where(eq(schema.users.id, owner));
    expect(await outcome(moderate(id, "approve", {}, owner))).toBe("conflict_of_interest");
    expect(await outcome(moderate(id, "approve", {}, await makeUser({ staff: ["billing_admin"] })))).toBe("staff_only");
  });

  test("copied reviews and bursts are marked for the moderator", async () => {
    await setSetting("reviews.reply_window_days", 0);
    const agency = await makeAgency("mother");
    let last = "";
    for (let index = 0; index < 4; index += 1) {
      const model = await makeUser({ roles: ["represented_model"] });
      last = (await call<{ id: string }>(model, "POST", "/reviews", { relationshipId: await relate(model, { agencyId: agency.id }), ...agencyReview })).id;
    }
    const [row] = await db.select({ flags: schema.agencyReviews.flags }).from(schema.agencyReviews).where(eq(schema.agencyReviews.id, last));
    expect(row!.flags).toEqual(expect.arrayContaining(["copied", "burst"]));
  });
});

describe("disputes and appeals", () => {
  async function published() {
    await setSetting("reviews.reply_window_days", 0);
    const context = await setup();
    await moderate(context.id, "approve");
    return context;
  }
  const dispute = (userId: string, id: string) => call<{ id: string }>(userId, "POST", `/reviews/agency/${id}/disputes`, { reason: "factually_wrong", statement: "Synthetic statement explaining what is wrong." });
  const decide = (by: string, id: string, result: string) => call(by, "POST", `/admin/disputes/${id}/decide`, { outcome: result, rationale: "Synthetic rationale for the decision.", policyBasis: "accuracy" });

  test("a dispute does not hide criticism by itself", async () => {
    const { owner, agency, model, id } = await published();
    expect(await outcome(dispute(model, id))).toBe("not_reviewed_party");
    await dispute(owner, id);
    expect(await visible(agency.id)).toHaveLength(1);
    expect((await visible(agency.id))[0]!.status).toBe("disputed");
    expect(await outcome(dispute(owner, id))).toBe("already_exists");
  });

  test("removal, then an appeal decided by someone else brings it back", async () => {
    const { owner, agency, model, id } = await published();
    const { id: caseId } = await dispute(owner, id);
    expect(await outcome(decide(judge, caseId, "removed"))).toBe("wrong_state");
    await call(judge, "POST", `/admin/disputes/${caseId}/start`, {});
    await decide(judge, caseId, "removed");
    expect(await visible(agency.id)).toHaveLength(0);
    expect(await outcome(call(await makeUser({ roles: ["represented_model"] }), "POST", `/disputes/${caseId}/appeals`, { grounds: "Synthetic grounds from a stranger." }))).toBe("not_found");
    await call(model, "POST", `/disputes/${caseId}/appeals`, { grounds: "Synthetic grounds for the appeal." });
    const [appeal] = await db.select().from(schema.reviewAppeals);
    expect(await outcome(call(judge, "POST", `/admin/appeals/${appeal!.id}/start`))).toBe("same_reviewer");
    await call(judge2, "POST", `/admin/appeals/${appeal!.id}/start`);
    expect(await outcome(call(judge2, "POST", `/admin/appeals/${appeal!.id}/decide`, { outcome: "overturned", newOutcome: "removed", rationale: "Synthetic rationale for the appeal." }))).toBe("invalid:newOutcome=bad_choice");
    await call(judge2, "POST", `/admin/appeals/${appeal!.id}/decide`, { outcome: "overturned", newOutcome: "upheld", rationale: "Synthetic rationale for the appeal." });
    expect(await visible(agency.id)).toHaveLength(1);
  });

  test("a required amendment keeps the earlier text in the history", async () => {
    const { owner, agency, model, id } = await published();
    expect(await outcome(call(model, "POST", `/reviews/agency/${id}/amend`, agencyReview))).toBe("wrong_state");
    const { id: caseId } = await dispute(owner, id);
    await call(judge, "POST", `/admin/disputes/${caseId}/start`, { hide: true, reason: "Synthetic reason to hide it meanwhile." });
    expect(await visible(agency.id)).toHaveLength(0);
    await decide(judge, caseId, "amended");
    expect(await outcome(moderate(id, "restore"))).toBe("wrong_state");
    await call(model, "POST", `/reviews/agency/${id}/amend`, { ...agencyReview, body: `${text.body} This sentence was corrected.` });
    await moderate(id, "approve");
    expect((await visible(agency.id))[0]).toMatchObject({ version: 2, status: "published" });
    const events = await db.select().from(schema.moderationEvents).where(eq(schema.moderationEvents.agencyReviewId, id));
    expect(events.find((event) => event.action === "amend")!.previous).toContain(text.body);
  });

  test("a dispute during the reply window is decided before publication", async () => {
    const { owner, id } = await setup();
    await moderate(id, "approve");
    const { id: caseId } = await dispute(owner, id);
    await db.update(schema.agencyReviews).set({ replyDeadline: new Date(Date.now() - 1000) });
    expect(await publishDue(db)).toBe(0);
    await call(judge, "POST", `/admin/disputes/${caseId}/start`, {});
    await decide(judge, caseId, "upheld");
    expect(await publishDue(db)).toBe(1);
  });

  test("moderators cannot decide disputes", async () => {
    const { owner, id } = await published();
    const { id: caseId } = await dispute(owner, id);
    expect(await outcome(call(moderator, "POST", `/admin/disputes/${caseId}/start`, {}))).toBe("staff_only");
  });
});

describe("reporting content", () => {
  test("every profile and every review can be reported, and nobody closes a report about their own review", async () => {
    const photographer = await makePhotographer(), brand = await makeBrand();
    const report = (subjectType: string, subjectId: string) => outcome(call(judge, "POST", "/abuse-reports", { subjectType, subjectId, category: "fake", body: "Synthetic abuse report." }));
    expect(await report("photographer", photographer)).toBe("ok");
    expect(await report("brand", brand)).toBe("ok");
    for (const [type, target, body] of [["photographer", { photographerId: photographer }, photographerReview], ["brand", { brandId: brand }, brandReview]] as const) {
      const writer = await makeUser({ roles: ["represented_model"], staff: ["content_moderator"] });
      const { id } = await call<{ id: string }>(writer, "POST", "/reviews", { relationshipId: await relate(writer, target), ...body });
      const { id: reportId } = await call<{ id: string }>(judge, "POST", "/abuse-reports", { subjectType: `${type}_review`, subjectId: id, category: "fake", body: "Synthetic abuse report." });
      const close = (by: string) => outcome(call(by, "POST", `/admin/abuse-reports/${reportId}/close`, { resolution: "Synthetic resolution of the report." }));
      expect(await close(writer)).toBe("conflict_of_interest");
      expect(await close(moderator)).toBe("ok");
    }
    expect(await report("photographer", "x".repeat(300))).not.toBe("ok");
  });
});

describe("evidence files", () => {
  test("only the owner and the right reviewers can open them, and every attempt is logged", async () => {
    const { owner, model } = await setup();
    const [file] = await db.select().from(schema.files).where(eq(schema.files.ownerId, model));
    const open = (userId: string) => outcome(call(userId, "POST", `/files/${file!.id}/link`));
    expect(await open(model)).toBe("ok");
    expect(await open(verifier)).toBe("ok");
    expect(await open(moderator)).toBe("ok");
    expect(await open(owner)).toBe("not_found"); // the reviewed party is never shown it
    expect(await open(await makeUser({ staff: ["billing_admin"] }))).toBe("not_found");
    expect(await open(await makeUser({ roles: ["represented_model"] }))).toBe("not_found");
    const { openFile } = await import("@/lib/domain/files");
    const { actorFor } = await import("./setup");
    expect(await outcome(openFile(db, await actorFor(owner), file!.id))).toBe("not_found");
    expect((await openFile(db, await actorFor(verifier), file!.id)).data.toString()).toContain("%PDF-1.4");
    const log = await db.select().from(schema.fileAccessLog);
    expect(log.map((entry) => [entry.allowed, entry.basis])).toEqual([[false, "refused"], [true, "staff:relationships"]]);
  });
});

describe("members under 18", () => {
  async function minor(consents: string[]) {
    const user = await makeUser({ roles: ["represented_model"] });
    const guardian = await makeUser();
    const year = new Date().getFullYear() - 16;
    const model = await makeModel(user, `${year}-01-01`);
    const [relationship] = await db.insert(schema.guardianRelationships).values({ minorUserId: user, guardianUserId: guardian, guardianName: "Synthetic", guardianEmail: "g@example.test", relationship: "Mother", status: "verified" }).returning();
    for (const type of consents) await db.insert(schema.guardianConsents).values({ guardianRelationshipId: relationship!.id, type: type as "reviews", granted: true, recordedBy: guardian });
    return { user, guardian, model };
  }

  test("relationships and reviews wait for the guardian, and need that consent", async () => {
    const agency = await makeAgency("mother");
    const without = await minor([]);
    expect(await outcome(relate(without.user, { agencyId: agency.id }, false))).toBe("guardian_required");
    const { user, guardian } = await minor(["reviews"]);
    const relationshipId = await relate(user, { agencyId: agency.id }, false);
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${relationshipId}/decide`, { status: "verified" }))).toBe("wrong_state");
    const approve = async (by: string) => {
      const [item] = await db.select().from(schema.guardianApprovals).where(eq(schema.guardianApprovals.status, "pending"));
      return call(by, "POST", `/guardian/approvals/${item!.id}/decide`, { approve: true });
    };
    expect(await outcome(approve(user))).toBe("not_found");
    await approve(guardian);
    await call(verifier, "POST", `/admin/relationships/${relationshipId}/decide`, { status: "verified" });
    expect(await outcome(call(user, "POST", "/reviews", { relationshipId, ...agencyReview, answers: {} }))).toBe("invalid:answers=answers_incomplete");
    const { id } = await call<{ id: string }>(user, "POST", "/reviews", { relationshipId, ...agencyReview });
    expect(await statusOf(id)).toBe("awaiting_guardian");
    expect(await outcome(moderate(id, "approve"))).toBe("wrong_state");
    await approve(guardian);
    expect(await statusOf(id)).toBe("submitted");
  });

  async function waitingReviews(user: string, guardian: string) {
    const targets = [
      { type: "model", target: { modelId: (await makeModel(await makeUser({ roles: ["represented_model"] }))).id }, body: modelReview, table: schema.modelReviews },
      { type: "photographer", target: { photographerId: await makePhotographer() }, body: photographerReview, table: schema.photographerReviews },
      { type: "brand", target: { brandId: await makeBrand() }, body: brandReview, table: schema.brandReviews },
    ];
    return Promise.all(targets.map(async ({ type, target, body, table }) => {
      const relationshipId = await relate(user, target, false);
      const [approval] = await db.select().from(schema.guardianApprovals).where(eq(schema.guardianApprovals.subjectId, relationshipId));
      await call(guardian, "POST", `/guardian/approvals/${approval!.id}/decide`, { approve: true });
      await call(verifier, "POST", `/admin/relationships/${relationshipId}/decide`, { status: "verified" });
      const { id } = await call<{ id: string }>(user, "POST", "/reviews", { relationshipId, ...body });
      const [reviewApproval] = await db.select().from(schema.guardianApprovals).where(eq(schema.guardianApprovals.subjectId, id));
      const status = async () => (await db.select({ status: table.status }).from(table).where(eq(table.id, id)))[0]!.status;
      return { type, status, decide: (approve: boolean) => call(guardian, "POST", `/guardian/approvals/${reviewApproval!.id}/decide`, { approve }) };
    }));
  }

  test("the guardian's answer moves a review about a model, photographer or brand as well", async () => {
    for (const approve of [true, false]) {
      const { user, guardian } = await minor(["reviews"]);
      for (const review of await waitingReviews(user, guardian)) {
        expect([review.type, await review.status()]).toEqual([review.type, "awaiting_guardian"]);
        await review.decide(approve);
        expect([review.type, await review.status()]).toEqual([review.type, approve ? "submitted" : "withdrawn"]);
      }
    }
  });

  test("no review keeps waiting for a guardian who withdrew, or once the member is 18", async () => {
    const left = await minor(["reviews"]);
    const abandoned = await waitingReviews(left.user, left.guardian);
    const [link] = await db.select().from(schema.guardianRelationships).where(eq(schema.guardianRelationships.minorUserId, left.user));
    await call(left.guardian, "POST", `/guardian/relationships/${link!.id}/withdraw`, {});
    for (const review of abandoned) expect([review.type, await review.status()]).toEqual([review.type, "withdrawn"]);

    const grown = await minor(["reviews"]);
    const released = await waitingReviews(grown.user, grown.guardian);
    await db.update(schema.modelPrivate).set({ dateOfBirth: "1999-05-05" }).where(eq(schema.modelPrivate.modelProfileId, grown.model.id));
    expect(await releaseAdults(db)).toBe(3);
    for (const review of released) expect([review.type, await review.status()]).toEqual([review.type, "submitted"]);
  });

  test("the guardian replies to a review about a young model, not the young model", async () => {
    const { user, guardian, model } = await minor(["reviews"]);
    const photographer = await makeUser({ roles: ["photographer"] });
    const { id } = await call<{ id: string }>(photographer, "POST", "/reviews", { relationshipId: await relate(photographer, { modelId: model.id }), ...modelReview });
    await call(moderator, "POST", `/admin/reviews/model/${id}/moderate`, { action: "approve" });
    const reply = { body: "Synthetic reply to the review." };
    expect(await outcome(call(user, "POST", `/reviews/model/${id}/response`, reply))).toBe("guardian_only");
    expect(await outcome(call(guardian, "POST", `/reviews/model/${id}/response`, reply))).toBe("ok");
  });
});
