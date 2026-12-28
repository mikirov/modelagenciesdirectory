import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { AGENCY_DIMENSIONS, MEMBER_ROLES } from "@/lib/domain/constants";
import { publishedReviews } from "@/lib/domain/published-reviews";
import { myRelationships, relationshipForStaff, relationshipQueue, reviewTarget } from "@/lib/domain/relationships";
import { reputationOf } from "@/lib/domain/reputation";
import { actorFor, agencyAnswers, call, db, makeAgency, makeBrand, makeModel, makePhotographer, makeUser, outcome, reset, setSetting, upload } from "./setup";

const reason = "Synthetic reason for an automated test.";
const description = "Synthetic relationship for an automated test.";
const unknownId = "00000000-0000-4000-8000-000000000000";

let verifier: string, moderator: string, superAdmin: string;
beforeEach(async () => {
  await reset();
  verifier = await makeUser({ staff: ["verification_reviewer"], name: "Synthetic Verifier" });
  moderator = await makeUser({ staff: ["content_moderator"], name: "Synthetic Moderator" });
  superAdmin = await makeUser({ staff: ["super_admin"], name: "Synthetic Administrator" });
});

const emailOf = async (userId: string) => (await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId)).limit(1))[0]!.email;
const audits = (action: string) => db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, action));
const notifications = (userId: string) => db.select().from(schema.notifications).where(eq(schema.notifications.userId, userId));

const relationBody = (overrides: Record<string, unknown> = {}) => ({
  role: "represented_model", kind: "placement", startedOn: "2026-01-10", endedOn: "2026-02-10", description, ...overrides,
});

async function createAs(actor: string, body: Record<string, unknown>) {
  return call<{ id: string }>(actor, "POST", "/admin/relationships", body);
}

async function addAgencyReview(relationshipId: string, reviewerId: string, agencyId: string) {
  const [review] = await db.insert(schema.agencyReviews).values({
    reviewerId, reviewerRole: "represented_model", agencyId, relationshipId,
    title: "Synthetic retained review", body: "Synthetic review body written for an automated test.", status: "published", publishedAt: new Date(),
  }).returning();
  await db.insert(schema.reviewScores).values(AGENCY_DIMENSIONS.map((dimension) => ({ agencyReviewId: review!.id, dimension, score: 5 })));
  return review!;
}

describe("creating relationships as an administrator", () => {
  test("creates agency and model target relationships for members holding the role, with optional evidence, audit and notification", async () => {
    const subject = await makeUser({ roles: ["represented_model"] });
    const agency = await makeAgency("mother");
    const fileId = await upload(verifier, "relationship");
    const { id } = await createAs(verifier, relationBody({
      subjectEmail: await emailOf(subject), targetAgencyId: agency.id, status: "verified", files: [fileId],
    }));
    const [row] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id));
    expect(row).toMatchObject({
      userId: subject, role: "represented_model", agencyId: null, targetAgencyId: agency.id, targetModelId: null,
      kind: "placement", startedOn: "2026-01-10", endedOn: "2026-02-10", description, status: "verified", archivedAt: null,
      reason: null, decidedBy: verifier,
    });
    expect(row!.decidedAt).not.toBeNull();
    expect(await db.select({ fileId: schema.reviewEvidence.fileId }).from(schema.reviewEvidence).where(eq(schema.reviewEvidence.relationshipId, id))).toEqual([{ fileId }]);
    expect((await audits("relationship.create"))[0]).toMatchObject({
      actorId: verifier, asStaff: true, entityType: "relationship", entityId: id, reason: null, details: { role: "represented_model", kind: "placement", status: "verified" },
    });
    expect((await notifications(subject)).map((notice) => notice.type)).toEqual(["relationship_verified"]);

    const modelOwner = await makeUser({ roles: ["represented_model"] });
    const model = await makeModel(modelOwner);
    const photographer = await makeUser({ roles: ["photographer"] });
    const representing = await makeAgency("mother");
    const second = await createAs(verifier, relationBody({
      subjectId: photographer, role: "photographer", agencyId: representing.id, targetModelId: model.id, kind: "photoshoot", status: "pending",
    }));
    const [modelRow] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, second.id));
    expect(modelRow).toMatchObject({
      userId: photographer, role: "photographer", agencyId: representing.id, targetAgencyId: null, targetModelId: model.id,
      status: "pending", reason: null, decidedBy: null, decidedAt: null,
    });
    expect(await notifications(photographer)).toEqual([]);

    const mother = await makeUser({ roles: ["mother_agency"] });
    const third = await createAs(verifier, relationBody({ subjectEmail: await emailOf(mother), role: "mother_agency", targetModelId: model.id }));
    expect((await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, third.id)))[0]).toMatchObject({
      userId: mother, role: "mother_agency", targetAgencyId: null, targetModelId: model.id,
    });
  });

  test("rejects invalid subjects, targets, roles, dates, agency choices and missing evidence ownership", async () => {
    const subject = await makeUser({ roles: ["represented_model"] });
    const email = await emailOf(subject);
    const agency = await makeAgency("mother");
    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const roleless = await makeUser();
    const unverified = await makeUser({ roles: ["represented_model"] });
    await db.update(schema.users).set({ emailVerified: false }).where(eq(schema.users.id, unverified));
    const archivedAgency = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, archivedAgency.id));
    const archivedModel = await makeModel(await makeUser({ roles: ["represented_model"] }));
    await db.update(schema.modelProfiles).set({ archivedAt: new Date() }).where(eq(schema.modelProfiles.id, archivedModel.id));
    const photographer = await makeUser({ roles: ["photographer"] });
    const photographerEmail = await emailOf(photographer);

    expect(await outcome(createAs(verifier, relationBody({ targetAgencyId: agency.id })))).toBe("invalid:subjectEmail=required");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: "not-an-email", targetAgencyId: agency.id })))).toBe("invalid:subjectEmail=bad_email");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: "nobody@example.test", targetAgencyId: agency.id })))).toBe("invalid:subjectEmail=bad_choice");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: await emailOf(roleless), targetAgencyId: agency.id })))).toBe("invalid:subjectEmail=bad_choice");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: await emailOf(unverified), targetAgencyId: agency.id })))).toBe("invalid:subjectEmail=bad_choice");
    expect(await outcome(createAs(verifier, relationBody({ subjectId: "missing-user", targetAgencyId: agency.id })))).toBe("invalid:subjectId=bad_choice");

    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: agency.id, targetModelId: model.id })))).toBe("invalid");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email })))).toBe("invalid");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: unknownId })))).toBe("not_found");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: archivedAgency.id })))).toBe("not_found");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetModelId: unknownId })))).toBe("not_found");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: photographerEmail, role: "photographer", targetModelId: archivedModel.id })))).toBe("not_found");

    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, role: "freelance_model", targetAgencyId: agency.id })))).toBe("invalid:subjectEmail=bad_choice");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: photographerEmail, role: "represented_model", targetAgencyId: agency.id })))).toBe("invalid:subjectEmail=bad_choice");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, role: "nonsense", targetAgencyId: agency.id })))).toBe("invalid:role=bad_choice");

    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: agency.id, startedOn: "2026-02-10", endedOn: "2026-01-10" })))).toBe("invalid:endedOn=date_order");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: agency.id, endedOn: "2999-01-01" })))).toBe("invalid:endedOn=date_in_future");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: agency.id, startedOn: "2999-01-01" })))).toBe("invalid:startedOn=date_in_future");

    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: agency.id, agencyId: agency.id })))).toBe("invalid:agencyId=own_organisation");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: agency.id, agencyId: unknownId })))).toBe("invalid:agencyId=bad_choice");

    const foreignFile = await upload(superAdmin, "relationship");
    const wrongPurpose = await upload(verifier, "identity");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: agency.id, files: [foreignFile] })))).toBe("invalid:files=bad_file");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: agency.id, files: [wrongPurpose] })))).toBe("invalid:files=bad_file");
    expect(await db.select().from(schema.professionalRelationships)).toHaveLength(0);
  });

  test("every member role can have a relationship with every kind of target", async () => {
    const targets = [
      { targetAgencyId: (await makeAgency("mother")).id }, { targetModelId: (await makeModel(await makeUser({ roles: ["represented_model"] }))).id },
      { targetPhotographerId: await makePhotographer() }, { targetBrandId: await makeBrand() },
    ];
    for (const role of MEMBER_ROLES) {
      const subjectId = await makeUser({ roles: [role] });
      for (const target of targets) expect([role, target, await outcome(createAs(verifier, relationBody({ subjectId, role, ...target })))]).toEqual([role, target, "ok"]);
    }
  });

  test("status and reason rules control audit and subject notifications", async () => {
    const agency = await makeAgency("mother");
    const first = await makeUser({ roles: ["represented_model"] });
    const { id: pendingId } = await createAs(verifier, relationBody({ subjectEmail: await emailOf(first), targetAgencyId: agency.id }));
    const [pending] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, pendingId));
    expect(pending).toMatchObject({ status: "pending", reason: null, decidedBy: null });
    expect(await notifications(first)).toEqual([]);

    const second = await makeUser({ roles: ["represented_model"] });
    const secondEmail = await emailOf(second);
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: secondEmail, targetAgencyId: agency.id, status: "info_requested" })))).toBe("invalid:reason=required");
    const { id: infoId } = await createAs(verifier, relationBody({ subjectEmail: secondEmail, targetAgencyId: agency.id, status: "info_requested", reason }));
    expect((await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, infoId)))[0]).toMatchObject({
      status: "info_requested", reason, decidedBy: verifier,
    });
    expect((await notifications(second)).map((notice) => notice.type)).toEqual(["relationship_info_requested"]);

    const third = await makeUser({ roles: ["represented_model"] });
    const thirdEmail = await emailOf(third);
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: thirdEmail, targetAgencyId: agency.id, status: "rejected" })))).toBe("invalid:reason=required");
    const { id: rejectedId } = await createAs(verifier, relationBody({ subjectEmail: thirdEmail, targetAgencyId: agency.id, status: "rejected", reason }));
    expect((await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, rejectedId)))[0]).toMatchObject({ status: "rejected", reason });
    expect((await notifications(third)).map((notice) => notice.type)).toEqual(["relationship_rejected"]);

    const fifth = await makeUser({ roles: ["represented_model"] });
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: await emailOf(fifth), targetAgencyId: agency.id, status: "awaiting_guardian" })))).toBe("invalid:status=bad_choice");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail: await emailOf(fifth), targetAgencyId: agency.id, status: "rejected", reason: "short" })))).toBe("invalid:reason=too_short");
    expect((await audits("relationship.create")).every((entry) => entry.asStaff && entry.actorId === verifier && entry.entityType === "relationship")).toBe(true);
  });

  test("duplicate active relationships are rejected while archived duplicates are ignored", async () => {
    const subject = await makeUser({ roles: ["represented_model"] });
    const agency = await makeAgency("mother");
    const body = relationBody({ subjectEmail: await emailOf(subject), targetAgencyId: agency.id });
    const { id } = await createAs(verifier, body);
    expect(await outcome(createAs(verifier, body))).toBe("already_exists");
    await call(verifier, "POST", `/admin/relationships/${id}/archive`, { reason });
    const second = await createAs(verifier, body);
    expect(second.id).not.toBe(id);
    expect(await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.targetAgencyId, agency.id))).toHaveLength(2);
  });

  test("staff involved in the relationship are refused on create, edit, archive and unarchive", async () => {
    const asSubject = await makeUser({ roles: ["represented_model"], staff: ["verification_reviewer"] });
    const agency = await makeAgency("mother");
    expect(await outcome(createAs(asSubject, relationBody({ subjectEmail: await emailOf(asSubject), targetAgencyId: agency.id })))).toBe("conflict_of_interest");

    const asAgency = await makeUser({ staff: ["verification_reviewer"] });
    const ownAgency = await makeAgency("mother", asAgency);
    const subject = await makeUser({ roles: ["represented_model"] });
    expect(await outcome(createAs(asAgency, relationBody({ subjectEmail: await emailOf(subject), targetAgencyId: ownAgency.id })))).toBe("conflict_of_interest");

    const asModel = await makeUser({ staff: ["verification_reviewer"] });
    const ownModel = await makeModel(asModel);
    const photographer = await makeUser({ roles: ["photographer"] });
    expect(await outcome(createAs(asModel, relationBody({ subjectEmail: await emailOf(photographer), role: "photographer", targetModelId: ownModel.id })))).toBe("conflict_of_interest");

    const asGuardian = await makeUser({ staff: ["verification_reviewer"] });
    const minor = await makeUser({ roles: ["represented_model"] });
    await db.insert(schema.guardianRelationships).values({ minorUserId: minor, guardianUserId: asGuardian, guardianName: "Synthetic", guardianEmail: "g@example.test", relationship: "Mother", status: "verified" });
    expect(await outcome(createAs(asGuardian, relationBody({ subjectEmail: await emailOf(minor), targetAgencyId: agency.id })))).toBe("conflict_of_interest");

    const asRepresenting = await makeUser({ staff: ["verification_reviewer"] });
    const representing = await makeAgency("mother", asRepresenting);
    const target = await makeAgency("mother");
    expect(await outcome(createAs(asRepresenting, relationBody({ subjectEmail: await emailOf(subject), targetAgencyId: target.id, agencyId: representing.id })))).toBe("conflict_of_interest");

    const { id } = await createAs(superAdmin, relationBody({ subjectEmail: await emailOf(subject), targetAgencyId: ownAgency.id }));
    const patch = { description: "Synthetic edited description for conflict test.", reason };
    expect(await outcome(call(asAgency, "PATCH", `/admin/relationships/${id}`, patch))).toBe("conflict_of_interest");
    expect(await outcome(call(asAgency, "POST", `/admin/relationships/${id}/archive`, { reason }))).toBe("conflict_of_interest");
    await call(superAdmin, "POST", `/admin/relationships/${id}/archive`, { reason });
    expect(await outcome(call(asAgency, "POST", `/admin/relationships/${id}/unarchive`, { reason }))).toBe("conflict_of_interest");
  });

  test("evidence files are optional and appended on edit", async () => {
    const subject = await makeUser({ roles: ["represented_model"] });
    const agency = await makeAgency("mother");
    const base = relationBody({ subjectEmail: await emailOf(subject), targetAgencyId: agency.id });
    const { id } = await createAs(verifier, base);
    expect(await db.select().from(schema.reviewEvidence).where(eq(schema.reviewEvidence.relationshipId, id))).toHaveLength(0);

    const first = await upload(verifier, "relationship");
    const second = await upload(verifier, "relationship");
    await call(verifier, "PATCH", `/admin/relationships/${id}`, { files: [first], reason });
    await call(verifier, "PATCH", `/admin/relationships/${id}`, { files: [second], reason });
    const evidence = await db.select({ fileId: schema.reviewEvidence.fileId }).from(schema.reviewEvidence).where(eq(schema.reviewEvidence.relationshipId, id));
    expect(evidence.map((row) => row.fileId).sort()).toEqual([first, second].sort());
    expect((await relationshipForStaff(db, id))?.evidence.map((file) => file.id).sort()).toEqual([first, second].sort());
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { files: [await upload(superAdmin, "relationship")], reason }))).toBe("invalid:files=bad_file");
  });
});

describe("editing relationships as an administrator", () => {
  test("updates fields and status with validation, audit, notifications and target replacement", async () => {
    const subject = await makeUser({ roles: ["represented_model"] });
    const photographerSubject = await makeUser({ roles: ["photographer"] });
    const email = await emailOf(subject);
    const agency = await makeAgency("mother");
    const otherAgency = await makeAgency("mother");
    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const { id } = await createAs(verifier, relationBody({ subjectEmail: email, targetAgencyId: agency.id }));

    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { description: "Updated synthetic description for test." }))).toBe("invalid:reason=required");
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { description: "Updated synthetic description for test.", reason: "short" }))).toBe("invalid:reason=too_short");
    const newDescription = "Updated synthetic relationship description for an automated test.";
    await call(verifier, "PATCH", `/admin/relationships/${id}`, {
      description: newDescription, kind: "booking", startedOn: "2026-02-01", endedOn: "2026-03-01", status: "verified", reason,
    });
    const [updated] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id));
    expect(updated).toMatchObject({
      description: newDescription, kind: "booking", startedOn: "2026-02-01", endedOn: "2026-03-01",
      status: "verified", reason: null, decidedBy: verifier,
    });
    expect(updated!.decidedAt).not.toBeNull();
    const entry = (await audits("relationship.update")).find((item) => item.entityId === id)!;
    expect(entry).toMatchObject({ actorId: verifier, asStaff: true, entityType: "relationship", reason });
    expect(entry.details.changed).toEqual(expect.arrayContaining(["description", "kind", "status", "startedOn", "endedOn"]));
    expect((await notifications(subject)).map((notice) => notice.type)).toEqual(["relationship_verified"]);

    await call(verifier, "PATCH", `/admin/relationships/${id}`, { status: "rejected", reason });
    expect((await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id)))[0]).toMatchObject({ status: "rejected", reason });
    expect((await notifications(subject)).map((notice) => notice.type)).toEqual(["relationship_verified", "relationship_rejected"]);
    await call(verifier, "PATCH", `/admin/relationships/${id}`, { status: "info_requested", reason });
    expect((await notifications(subject)).map((notice) => notice.type)).toEqual(["relationship_verified", "relationship_rejected", "relationship_info_requested"]);
    await call(verifier, "PATCH", `/admin/relationships/${id}`, { status: "verified", reason });

    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { endedOn: "2026-01-01", reason }))).toBe("invalid:endedOn=date_order");
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { endedOn: "2999-01-01", reason }))).toBe("invalid:endedOn=date_in_future");
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { startedOn: "2999-01-01", reason }))).toBe("invalid:startedOn=date_in_future");
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { targetAgencyId: otherAgency.id, targetModelId: model.id, reason }))).toBe("invalid");
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { targetAgencyId: null, targetModelId: null, reason }))).toBe("invalid");
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { targetAgencyId: unknownId, reason }))).toBe("not_found");
    const archivedAgency = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, archivedAgency.id));
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { targetAgencyId: archivedAgency.id, reason }))).toBe("not_found");
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { subjectEmail: await emailOf(photographerSubject), role: "represented_model", reason }))).toBe("invalid:subjectEmail=bad_choice");
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { subjectEmail: "nobody@example.test", reason }))).toBe("invalid:subjectEmail=bad_choice");
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { agencyId: agency.id, reason }))).toBe("invalid:agencyId=own_organisation");

    const otherSubject = await makeUser({ roles: ["represented_model"] });
    const second = await createAs(verifier, relationBody({ subjectEmail: await emailOf(otherSubject), targetAgencyId: otherAgency.id }));
    await db.update(schema.professionalRelationships).set({ userId: subject }).where(eq(schema.professionalRelationships.id, second.id));
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${id}`, { targetAgencyId: otherAgency.id, reason }))).toBe("already_exists");

    await call(verifier, "PATCH", `/admin/relationships/${id}`, { subjectEmail: await emailOf(photographerSubject), role: "photographer", targetModelId: model.id, description: newDescription, reason });
    const [switched] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id));
    expect(switched).toMatchObject({ userId: photographerSubject, role: "photographer", targetAgencyId: null, targetModelId: model.id, description: newDescription, status: "verified" });

    const awaitingUser = await makeUser({ roles: ["represented_model"] });
    const awaitingAgency = await makeAgency("mother");
    const [awaiting] = await db.insert(schema.professionalRelationships).values({
      userId: awaitingUser, role: "represented_model", targetAgencyId: awaitingAgency.id, kind: "booking",
      startedOn: "2026-01-01", description, status: "awaiting_guardian",
    }).returning();
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${awaiting!.id}`, { description: newDescription, reason }))).toBe("wrong_state");
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${awaiting!.id}/archive`, { reason }))).toBe("wrong_state");
    const archived = await db.insert(schema.professionalRelationships).values({
      userId: awaitingUser, role: "represented_model", targetAgencyId: awaitingAgency.id, kind: "booking",
      startedOn: "2026-01-01", description, status: "pending", archivedAt: new Date(),
    }).returning();
    expect(await outcome(call(verifier, "PATCH", `/admin/relationships/${archived[0]!.id}`, { description: newDescription, reason }))).toBe("wrong_state");
  });

  test("member-facing decision reason is preserved across edits and status resets while audit reasons stay internal", async () => {
    const subject = await makeUser({ roles: ["represented_model"] });
    const agency = await makeAgency("mother");
    const createReason = "Internal audit reason used while creating the verified relationship.";
    const { id } = await createAs(verifier, relationBody({
      subjectEmail: await emailOf(subject), targetAgencyId: agency.id, status: "verified", reason: createReason,
    }));
    const [created] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id));
    expect(created).toMatchObject({ status: "verified", reason: null, decidedBy: verifier });
    expect((await audits("relationship.create")).find((entry) => entry.entityId === id)).toMatchObject({ reason: createReason });

    const decisionMessage = "The member sees this decision message.";
    await db.update(schema.professionalRelationships).set({ reason: decisionMessage }).where(eq(schema.professionalRelationships.id, id));
    const editReason = "Internal audit reason used while editing the verified relationship.";
    await call(verifier, "PATCH", `/admin/relationships/${id}`, {
      description: "Updated synthetic description after verification.", status: "verified", reason: editReason,
    });
    const [edited] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id));
    expect(edited).toMatchObject({ status: "verified", reason: decisionMessage, decidedBy: verifier });
    const audit = (await audits("relationship.update")).find((entry) => entry.entityId === id)!;
    expect(audit.reason).toBe(editReason);
    expect((await myRelationships(db, subject))[0]).toMatchObject({ id, reason: decisionMessage });

    await call(verifier, "PATCH", `/admin/relationships/${id}`, { status: "pending", reason: editReason });
    const [reopened] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id));
    expect(reopened).toMatchObject({ status: "pending", decidedBy: null, decidedAt: null, reason: decisionMessage });

    const rejectReason = "The evidence does not support this relationship.";
    await call(verifier, "PATCH", `/admin/relationships/${id}`, { status: "rejected", reason: rejectReason });
    const [rejected] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id));
    expect(rejected).toMatchObject({ status: "rejected", reason: rejectReason, decidedBy: verifier });
    expect(rejected!.decidedAt).not.toBeNull();
  });
});

describe("archiving and restoring relationships", () => {
  test("archive hides from member lists, queues and new reviews while shared history stays visible, and restore returns it", async () => {
    const subject = await makeUser({ roles: ["represented_model"] });
    const subjectEmail = await emailOf(subject);
    const agency = await makeAgency("mother");
    const { id } = await createAs(verifier, relationBody({ subjectEmail, targetAgencyId: agency.id, status: "verified" }));
    const review = await addAgencyReview(id, subject, agency.id);

    expect((await myRelationships(db, subject)).map((row) => row.id)).toEqual([id]);
    expect((await relationshipQueue(db, "verified", 1)).rows.map((row) => row.relationship.id)).toEqual([id]);
    expect(await publishedReviews(db, "agency", agency.id)).toMatchObject([{ id: review.id }]);
    expect((await reputationOf(db, "agency", [agency.id], 1)).get(agency.id)?.count).toBe(1);

    expect(await outcome(call(verifier, "POST", `/admin/relationships/${id}/archive`, {}))).toBe("invalid:reason=required");
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${id}/archive`, { reason: "short" }))).toBe("invalid:reason=too_short");
    expect(await outcome(call(verifier, "POST", "/admin/relationships/not-a-uuid/archive", { reason }))).toBe("not_found");
    await call(verifier, "POST", `/admin/relationships/${id}/archive`, { reason });
    const [archived] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id));
    expect(archived!.archivedAt).toBeInstanceOf(Date);
    expect((await audits("relationship.archive"))[0]).toMatchObject({ actorId: verifier, asStaff: true, entityType: "relationship", entityId: id, reason });
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${id}/archive`, { reason }))).toBe("wrong_state");
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${unknownId}/archive`, { reason }))).toBe("not_found");

    expect(await myRelationships(db, subject)).toEqual([]);
    expect(await relationshipQueue(db, "verified", 1)).toMatchObject({ rows: [], total: 0 });
    expect(await relationshipQueue(db, undefined, 1)).toMatchObject({ rows: [], total: 0 });
    expect(await relationshipQueue(db, { archived: "archived", page: 1 })).toMatchObject({ rows: [{ relationship: { id, archivedAt: archived!.archivedAt } }], total: 1 });
    expect(await relationshipQueue(db, { archived: "all", page: 1 })).toMatchObject({ total: 1 });
    expect(await relationshipForStaff(db, id)).toMatchObject({ relationship: { id, archivedAt: archived!.archivedAt } });
    expect(await publishedReviews(db, "agency", agency.id)).toMatchObject([{ id: review.id }]);
    expect((await reputationOf(db, "agency", [agency.id], 1)).get(agency.id)?.count).toBe(1);

    const scores = Object.fromEntries(AGENCY_DIMENSIONS.map((dimension) => [dimension, 4]));
    const reviewBody = {
      relationshipId: id, title: "Synthetic review title",
      body: "Synthetic review body written by an automated test. It describes the work and nothing else.", scores, answers: agencyAnswers, truthful: true,
    };
    expect(await outcome(call(subject, "POST", "/reviews", reviewBody))).toBe("relationship_required");
    expect(await outcome(createAs(verifier, relationBody({ subjectEmail, targetAgencyId: agency.id })))).toBe("ok");

    expect(await outcome(call(verifier, "POST", `/admin/relationships/${id}/unarchive`, {}))).toBe("invalid:reason=required");
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${unknownId}/unarchive`, { reason }))).toBe("not_found");
    await call(verifier, "POST", `/admin/relationships/${id}/unarchive`, { reason });
    const [restored] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id));
    expect(restored!.archivedAt).toBeNull();
    expect((await audits("relationship.unarchive"))[0]).toMatchObject({ actorId: verifier, asStaff: true, entityType: "relationship", entityId: id, reason });
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${id}/unarchive`, { reason }))).toBe("wrong_state");
    expect((await myRelationships(db, subject)).map((row) => row.id)).toContain(id);
    expect((await relationshipQueue(db, "verified", 1)).rows.map((row) => row.relationship.id)).toContain(id);
  });

  test("restoring an open relationship is refused while another open relationship exists for the same target", async () => {
    const subject = await makeUser({ roles: ["represented_model"] });
    const agency = await makeAgency("mother");
    const body = relationBody({ subjectEmail: await emailOf(subject), targetAgencyId: agency.id });
    const first = await createAs(verifier, body);
    await call(verifier, "POST", `/admin/relationships/${first.id}/archive`, { reason });
    const second = await createAs(verifier, body);
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${first.id}/unarchive`, { reason }))).toBe("already_exists");
    const [stillArchived] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, first.id));
    expect(stillArchived!.archivedAt).not.toBeNull();
    expect(await audits("relationship.unarchive")).toEqual([]);

    await call(verifier, "POST", `/admin/relationships/${second.id}/archive`, { reason });
    await call(verifier, "POST", `/admin/relationships/${first.id}/unarchive`, { reason });
    const [restored] = await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, first.id));
    expect(restored!.archivedAt).toBeNull();
  });

  test("filters the admin queue by status, kind, search and archive", async () => {
    const first = await makeUser({ roles: ["represented_model"], name: "Alpha Relationship Subject" });
    const second = await makeUser({ roles: ["photographer"], name: "Beta Relationship Subject" });
    const agency = await makeAgency("mother");
    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    const one = await createAs(verifier, relationBody({ subjectEmail: await emailOf(first), targetAgencyId: agency.id, kind: "placement", status: "pending" }));
    const two = await createAs(verifier, relationBody({ subjectEmail: await emailOf(second), role: "photographer", targetModelId: model.id, kind: "photoshoot", status: "rejected", reason }));
    const archived = await createAs(verifier, relationBody({ subjectEmail: await emailOf(first), targetAgencyId: (await makeAgency("mother")).id, kind: "booking", status: "verified" }));
    await call(verifier, "POST", `/admin/relationships/${archived.id}/archive`, { reason });

    expect((await relationshipQueue(db, { status: "rejected", page: 1 })).rows.map((row) => row.relationship.id)).toEqual([two.id]);
    expect((await relationshipQueue(db, { kind: "placement", page: 1 })).rows.map((row) => row.relationship.id)).toEqual([one.id]);
    expect((await relationshipQueue(db, { search: "Alpha Relationship", page: 1 })).rows.map((row) => row.relationship.id)).toEqual([one.id]);
    expect((await relationshipQueue(db, { search: "Beta Relationship", page: 1 })).rows.map((row) => row.relationship.id)).toEqual([two.id]);
    expect((await relationshipQueue(db, { archived: "archived", page: 1 })).rows.map((row) => row.relationship.id)).toEqual([archived.id]);
    expect((await relationshipQueue(db, { archived: "all", page: 1 })).total).toBe(3);
    expect((await relationshipQueue(db, undefined, 1)).total).toBe(2);
  });

  test("decisions still work for pending relationships, keep awaiting_guardian hidden and refuse archived rows", async () => {
    const subject = await makeUser({ roles: ["represented_model"] });
    const agency = await makeAgency("mother");
    const { id } = await createAs(verifier, relationBody({ subjectEmail: await emailOf(subject), targetAgencyId: agency.id }));
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${id}/decide`, { status: "rejected" }))).toBe("invalid:reason=required");
    await call(verifier, "POST", `/admin/relationships/${id}/decide`, { status: "info_requested", reason });
    expect((await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, id)))[0]).toMatchObject({ status: "info_requested", reason, decidedBy: verifier });
    expect((await notifications(subject)).map((notice) => notice.type)).toEqual(["relationship_info_requested"]);
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${id}/decide`, { status: "verified" }))).toBe("wrong_state");

    const pending = await createAs(verifier, relationBody({ subjectEmail: await emailOf(await makeUser({ roles: ["represented_model"] })), targetAgencyId: agency.id }));
    await call(verifier, "POST", `/admin/relationships/${pending.id}/decide`, { status: "verified" });
    expect((await db.select().from(schema.professionalRelationships).where(eq(schema.professionalRelationships.id, pending.id)))[0]).toMatchObject({ status: "verified", decidedBy: verifier });
    await call(verifier, "POST", `/admin/relationships/${pending.id}/archive`, { reason });
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${pending.id}/decide`, { status: "rejected", reason }))).toBe("wrong_state");

    const minor = await makeUser({ roles: ["represented_model"] });
    const [awaiting] = await db.insert(schema.professionalRelationships).values({
      userId: minor, role: "represented_model", targetAgencyId: agency.id, kind: "booking",
      startedOn: "2026-01-01", description, status: "awaiting_guardian",
    }).returning();
    const queue = await relationshipQueue(db, undefined, 1);
    expect(queue.rows.map((row) => row.relationship.id)).not.toContain(awaiting!.id);
    expect(await outcome(call(verifier, "POST", `/admin/relationships/${awaiting!.id}/decide`, { status: "verified" }))).toBe("wrong_state");
  });

  test("archived targets stay out of new target selection", async () => {
    const agency = await makeAgency("mother");
    const model = await makeModel(await makeUser({ roles: ["represented_model"] }));
    expect(await reviewTarget(db, "agency", agency.id)).not.toBeNull();
    expect(await reviewTarget(db, "model", model.id)).not.toBeNull();
    await db.update(schema.agencyProfiles).set({ archivedAt: new Date() }).where(eq(schema.agencyProfiles.id, agency.id));
    await db.update(schema.modelProfiles).set({ archivedAt: new Date() }).where(eq(schema.modelProfiles.id, model.id));
    expect(await reviewTarget(db, "agency", agency.id)).toBeNull();
    expect(await reviewTarget(db, "model", model.id)).toBeNull();
  });
});

describe("who may manage relationships", () => {
  test("the new admin operations need the relationships staff area and two-factor sign-in", async () => {
    const operations: Array<["POST" | "PATCH", string]> = [
      ["POST", "/admin/relationships"],
      ["PATCH", `/admin/relationships/${unknownId}`],
      ["POST", `/admin/relationships/${unknownId}/archive`],
      ["POST", `/admin/relationships/${unknownId}/unarchive`],
    ];
    const member = await makeUser({ roles: ["represented_model"] });
    for (const [method, path] of operations) {
      expect(await outcome(call(null, method, path, {}))).toBe("not_signed_in");
      expect(await outcome(call(member, method, path, {}))).toBe("staff_only");
      expect(await outcome(call(moderator, method, path, {}))).toBe("staff_only");
      const noCode = await makeUser({ staff: ["verification_reviewer"] });
      await db.update(schema.users).set({ twoFactorEnabled: false }).where(eq(schema.users.id, noCode));
      expect(await outcome(call(noCode, method, path, {}))).toBe("two_factor_required");
      expect(await outcome(call(verifier, method, path, {}))).not.toBe("staff_only");
    }
  });
});

describe("relationship data integrity", () => {
  test("a verified relationship created by an administrator supports the member's review flow", async () => {
    await setSetting("reviews.reply_window_days", 0);
    const subject = await makeUser({ roles: ["represented_model"] });
    const agency = await makeAgency("mother");
    const { id } = await createAs(verifier, relationBody({ subjectEmail: await emailOf(subject), targetAgencyId: agency.id, status: "verified" }));
    expect(await reviewTarget(db, "agency", agency.id)).not.toBeNull();
    const scores = Object.fromEntries(AGENCY_DIMENSIONS.map((dimension) => [dimension, 4]));
    const { id: reviewId } = await call<{ id: string }>(subject, "POST", "/reviews", {
      relationshipId: id, title: "Synthetic review title",
      body: "Synthetic review body written by an automated test. It describes the work and nothing else.", scores, answers: agencyAnswers, truthful: true,
    });
    await call(moderator, "POST", `/admin/reviews/agency/${reviewId}/moderate`, { action: "approve" });
    expect(await publishedReviews(db, "agency", agency.id)).toMatchObject([{ id: reviewId, status: "published" }]);
    expect((await reputationOf(db, "agency", [agency.id], 1)).get(agency.id)?.count).toBe(1);
    expect(await outcome(call(subject, "POST", `/admin/relationships/${id}/archive`, { reason }))).toBe("staff_only");
    const actor = await actorFor(subject);
    expect(actor.userId).toBe(subject);
    expect((await myRelationships(db, subject))[0]).toMatchObject({ id, targetName: agency.name, targetArchived: false });
  });
});
