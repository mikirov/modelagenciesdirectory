import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { GET as dailyRoute } from "@/app/api/cron/daily/route";
import { schema } from "@/lib/db";
import { AGENCY_DIMENSIONS, BRAND_DIMENSIONS, ERASED_DOMAIN, MODEL_DIMENSIONS, PHOTOGRAPHER_DIMENSIONS, type MemberRole } from "@/lib/domain/constants";
import { runDaily } from "@/lib/domain/daily";
import { layoutFor, nextSteps, reportTotals } from "@/lib/domain/dashboard";
import { cleanErasedFiles } from "@/lib/domain/erasure";
import { notify } from "@/lib/domain/notify";
import { isClaimableOwner, isClaimableTarget, resolveClaimTarget } from "@/lib/domain/profile-claims";
import { dataSubjects } from "@/lib/domain/privacy";
import { loadSettings } from "@/lib/domain/settings";
import { getStorage } from "@/lib/files/storage";
import { actorFor, agencyAnswers, call, db, makeAgency, makeBrand, makeModel, makePhotographer, makeUser, outcome, reset, setSetting, upload, uploadImage } from "./setup";

let admin: string, helper: string, verifier: string, moderator: string;
beforeEach(async () => {
  await reset();
  admin = await makeUser({ staff: ["super_admin"] });
  helper = await makeUser({ staff: ["membership_reviewer"] });
  verifier = await makeUser({ staff: ["verification_reviewer"] });
  moderator = await makeUser({ staff: ["content_moderator"] });
});

const userOf = async (id: string) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0]!;
const exportOf = (by: string, forUserId?: string) => call<{ fileName: string; content: Record<string, never> }>(by, "POST", "/account/export", { forUserId });
const ask = (by: string, body: object) => call<{ id: string }>(by, "POST", "/data-requests", body);
const resolution = "Synthetic answer from the administrator.";
const erase = (id: string, by = admin, confirm = true) => call<{ filesDeleted: number; filesHeld: number }>(by, "POST", `/admin/data-requests/${id}/erase`, { resolution, confirm });

const review = (dimensions: readonly string[], marker: string) => ({
  title: `Synthetic title ${marker}`, body: `Synthetic review text ${marker}, written by an automated test. It describes the work and nothing else.`, truthful: true,
  scores: Object.fromEntries(dimensions.map((dimension) => [dimension, 4])),
  ...(dimensions === AGENCY_DIMENSIONS ? { answers: agencyAnswers } : {}),
});
async function relate(userId: string, target: { agencyId?: string; modelId?: string; photographerId?: string; brandId?: string }, verify = true) {
  const { id } = await call<{ id: string }>(userId, "POST", "/relationships", { ...target, kind: "booking", startedOn: "2026-01-10", endedOn: "2026-02-10", description: "Synthetic booking PRIVATE-DESCRIPTION.", files: [await upload(userId, "relationship")] });
  if (verify) await call(verifier, "POST", `/admin/relationships/${id}/decide`, { status: "verified" });
  return id;
}
async function report(userId: string, currency: string, received: string, outstanding: string, status: "verified" | "draft" | "disputed" | "submitted" = "verified") {
  const [booking] = await db.insert(schema.bookingRecords).values({ userId, reference: "PRIVATE-REFERENCE", category: "runway", country: "IT", city: "Milan", startsOn: "2026-01-01", endsOn: "2026-01-02" }).returning();
  const invoiced = (Number(received) * 1000 + Number(outstanding) * 1000) / 1000;
  const [row] = await db.insert(schema.financialReports).values({ userId, bookingId: booking!.id, currency, grossAmount: String(invoiced), invoiceStatus: "partly_paid", invoicedAmount: String(invoiced), receivedAmount: received, outstandingAmount: outstanding, netAmount: String(invoiced), status, decidedBy: verifier }).returning();
  return row!.id;
}
async function family(options: { status?: "verified" | "consented"; age?: number } = {}) {
  const minor = await makeUser({ roles: ["represented_model"], paid: false, name: "Synthetic Young Person" });
  const guardian = await makeUser({ name: "Synthetic Guardian Person" });
  const model = await makeModel(minor, `${new Date().getFullYear() - (options.age ?? 16)}-01-01`);
  const status = options.status ?? "verified";
  const [link] = await db.insert(schema.guardianRelationships).values({ minorUserId: minor, guardianUserId: guardian, guardianName: "Synthetic Guardian Person", guardianEmail: (await userOf(guardian)).email, relationship: "Mother", status, verifiedAt: status === "verified" ? new Date() : null }).returning();
  await db.insert(schema.guardianConsents).values({ guardianRelationshipId: link!.id, type: "reviews", granted: true, recordedBy: guardian });
  return { minor, guardian, model, link: link!.id };
}

describe("account and notifications", () => {
  test("name and time zone change, and the log does not repeat them", async () => {
    const user = await makeUser();
    expect(await outcome(call(user, "PATCH", "/account", { name: "New Synthetic Name", timeZone: "Mars/Olympus" }))).toBe("invalid:timeZone=bad_choice");
    await call(user, "PATCH", "/account", { name: "New Synthetic Name", timeZone: "Europe/Sofia", email: "other@example.test", suspendedAt: null });
    expect(await userOf(user)).toMatchObject({ name: "New Synthetic Name", timeZone: "Europe/Sofia", email: `${user}@example.test` });
    const [entry] = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.entityId, user));
    expect(JSON.stringify(entry)).not.toContain("New Synthetic Name");
  });

  test("only the owner can mark a notification as read", async () => {
    const [user, other] = [await makeUser(), await makeUser()];
    for (const type of ["support_reply", "review_published"] as const) await notify(db, { userId: user, type, href: "/app" });
    await notify(db, { userId: other, type: "support_reply", href: "/app" });
    const unread = async (id: string) => db.$count(schema.notifications, and(eq(schema.notifications.userId, id), sql`read_at is null`));
    const [first] = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, user));
    expect(await outcome(call(other, "POST", `/notifications/${first!.id}/read`))).toBe("not_found");
    await call(user, "POST", `/notifications/${first!.id}/read`);
    expect(await unread(user)).toBe(1);
    await call(user, "POST", "/notifications/read-all");
    expect([await unread(user), await unread(other)]).toEqual([0, 1]);
  });
});

describe("home", () => {
  test("totals stay exact and currencies stay apart", async () => {
    const user = await makeUser({ roles: ["represented_model"] });
    await report(user, "EUR", "0.1", "0.2");
    await report(user, "EUR", "0.2", "999999999.1");
    await report(user, "BHD", "1.005", "0");
    await report(user, "EUR", "5", "5", "draft");
    expect(await reportTotals(db, user)).toEqual([
      { currency: "BHD", received: "1.005", outstanding: "0.000", reports: 1 },
      { currency: "EUR", received: "0.300", outstanding: "999999999.300", reports: 2 },
    ]);
  });

  test("freelance models can document work, but are never pointed to financial reports", async () => {
    const user = await makeUser({ roles: ["freelance_model"] });
    await makeModel(user);
    const steps = await nextSteps(db, await actorFor(user), await loadSettings(db));
    expect(steps.map((step) => step.key)).toContain("relationship");
    expect(steps.map((step) => step.key)).not.toContain("report");
    expect(layoutFor(["freelance_model"])).not.toContain("totals");
  });

  test("what others wait for comes first", async () => {
    const owner = await makeUser({ roles: ["mother_agency"], paid: false });
    const agency = await makeAgency("mother", owner);
    const model = await makeUser({ roles: ["represented_model"] });
    const { id } = await call<{ id: string }>(model, "POST", "/reviews", { relationshipId: await relate(model, { agencyId: agency.id }), ...review(AGENCY_DIMENSIONS, "A") });
    await call(moderator, "POST", `/admin/reviews/agency/${id}/moderate`, { action: "approve" });
    const first = async () => (await nextSteps(db, await actorFor(owner), await loadSettings(db)))[0];
    expect(await first()).toMatchObject({ key: "replies", count: 1 });
    await call(owner, "POST", `/reviews/agency/${id}/response`, { body: "Synthetic reply from the agency." });
    expect((await first())?.key).not.toBe("replies");
  });

  test("each role has its own layout", () => {
    const roles: MemberRole[] = ["freelance_model", "represented_model", "mother_agency", "mother_agency", "photographer", "brand_client"];
    for (const role of roles) expect(layoutFor([role])[0]).toBe("steps");
    expect(layoutFor(["represented_model", "freelance_model"]).filter((name) => name === "saved")).toHaveLength(1);
  });
});

describe("support", () => {
  const question = { topic: "account", subject: "Synthetic question", message: "Synthetic message for support." };
  test("ask, answer, close and reopen", async () => {
    const [user, stranger] = [await makeUser(), await makeUser()];
    const { id } = await call<{ id: string }>(user, "POST", "/support", question);
    const status = async () => (await db.select().from(schema.supportCases).where(eq(schema.supportCases.id, id)))[0]!.status;
    expect(await outcome(call(stranger, "POST", `/support/${id}/messages`, { body: "Synthetic" }))).toBe("not_found");
    expect(await outcome(call(moderator, "POST", `/admin/support/${id}/reply`, { body: "Synthetic" }))).toBe("staff_only");
    await call(helper, "POST", `/admin/support/${id}/reply`, { body: "Synthetic reply from support." });
    expect(await status()).toBe("in_progress");
    const [notice] = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, user));
    expect(notice).toMatchObject({ type: "support_reply", href: `/app/support/${id}`, params: {} });
    expect(await outcome(call(helper, "POST", `/admin/support/${id}/close`, {}))).toBe("invalid:message=required");
    await call(helper, "POST", `/admin/support/${id}/close`, { message: "Synthetic closing message." });
    expect(await status()).toBe("closed");
    expect(await outcome(call(helper, "POST", `/admin/support/${id}/reply`, { body: "Synthetic" }))).toBe("wrong_state");
    await call(user, "POST", `/support/${id}/messages`, { body: "Synthetic follow-up." });
    expect(await status()).toBe("open");
    expect(await db.$count(schema.supportMessages)).toBe(4);
    expect(JSON.stringify(await db.select().from(schema.auditLogs))).not.toContain("Synthetic message");
  });
  test("staff cannot answer their own question", async () => {
    const { id } = await call<{ id: string }>(helper, "POST", "/support", question);
    expect(await outcome(call(helper, "POST", `/admin/support/${id}/reply`, { body: "Synthetic" }))).toBe("conflict_of_interest");
  });
});

describe("a copy of my data", () => {
  test("has what the person wrote, and nothing internal or about others", async () => {
    const user = await makeUser({ roles: ["represented_model"], name: "Synthetic Exporter" });
    const model = await makeModel(user);
    const owner = await makeUser({ roles: ["mother_agency"], name: "Other Person Owner" });
    const agency = await makeAgency("mother", owner);
    const photographer = await makeUser({ roles: ["photographer"], name: "Other Person Photographer" });
    await db.insert(schema.accounts).values({ id: "synthetic-account", accountId: "google-subject", providerId: "google", userId: user, idToken: "SECRET-TOKEN" });
    await db.insert(schema.sessions).values({ id: "s1", token: "SECRET-SESSION", userId: user, expiresAt: new Date(Date.now() + 1e6) });
    const [application] = await db.insert(schema.applications).values({ userId: user, role: "freelance_model", status: "rejected", dateOfBirth: "1999-05-05", answers: { city: "Sofia", guardianEmail: "guardian-private@example.test" }, decidedBy: verifier, decisionReason: "Reason shown to the member", assignedTo: verifier }).returning();
    await db.insert(schema.applicationEvents).values({ applicationId: application!.id, actorId: verifier, toStatus: "rejected", message: "Message shown to the member", internalNote: "INTERNAL-NOTE-ONE" });
    const { id } = await call<{ id: string }>(user, "POST", "/reviews", { relationshipId: await relate(user, { agencyId: agency.id }), ...review(AGENCY_DIMENSIONS, "WRITTEN") });
    await db.update(schema.agencyReviews).set({ flags: ["possible_retaliation"] });
    await call(moderator, "POST", `/admin/reviews/agency/${id}/moderate`, { action: "approve", internalNote: "INTERNAL-NOTE-TWO" });
    const about = await call<{ id: string }>(photographer, "POST", "/reviews", { relationshipId: await relate(photographer, { modelId: model.id }), ...review(MODEL_DIMENSIONS, "ABOUT-ME") });
    const unseen = await call<{ id: string }>(owner, "POST", "/reviews", { relationshipId: await relate(owner, { modelId: model.id }), ...review(MODEL_DIMENSIONS, "NOT-MODERATED") });
    await call(moderator, "POST", `/admin/reviews/model/${about.id}/moderate`, { action: "approve" });
    await report(user, "EUR", "100.50", "20");

    const { fileName, content } = await exportOf(user);
    expect(fileName).toMatch(/^mad-data-\d{4}-\d\d-\d\d\.json$/);
    const text = JSON.stringify(content);
    for (const expected of ["Synthetic Exporter", "1999-05-05", "google", "Reason shown to the member", "Message shown to the member", "Synthetic title WRITTEN", "Synthetic title ABOUT-ME", "100.500", "synthetic.pdf", "PRIVATE-DESCRIPTION", agency.name]) expect(text).toContain(expected);
    for (const secret of ["INTERNAL-NOTE", "possible_retaliation", "flags", "SECRET", "google-subject", "guardian-private", "Other Person", "NOT-MODERATED", "decidedBy", "assignedTo", "storageKey", "wrappedKey", "sha256", owner, photographer, verifier, moderator, about.id, unseen.id]) expect(text).not.toContain(secret);
    expect(await db.select({ kind: schema.dataRequests.kind, status: schema.dataRequests.status }).from(schema.dataRequests)).toEqual([{ kind: "export", status: "closed" }]);
  });

  test("a verified guardian can have the young member's copy, others cannot", async () => {
    const { minor, guardian } = await family();
    await db.insert(schema.sessions).values({ id: "s2", token: "t2", userId: minor, expiresAt: new Date(Date.now() + 1e6), ipAddress: "192.0.2.77" });
    const { content } = await exportOf(guardian, minor);
    const text = JSON.stringify(content);
    expect(text).toContain("Synthetic Young Person");
    expect(text).not.toContain("192.0.2.77");
    expect(text).not.toContain("Synthetic Guardian Person");
    expect(text).not.toContain(guardian);
    expect(await outcome(exportOf(await makeUser(), minor))).toBe("not_found");
    expect(await outcome(exportOf(admin, minor))).toBe("not_found");
    const unverified = await family({ status: "consented" });
    expect(await outcome(exportOf(unverified.guardian, unverified.minor))).toBe("not_found");
    const grown = await family({ age: 19 });
    expect(await outcome(exportOf(grown.guardian, grown.minor))).toBe("not_found");
  });
});

describe("data requests", () => {
  test("one open request of a kind, a written answer, and taking it back", async () => {
    const user = await makeUser();
    expect(await outcome(ask(user, { kind: "correction" }))).toBe("invalid:details=required");
    expect(await outcome(ask(user, { kind: "export" }))).toBe("invalid:kind=bad_choice");
    const { id } = await ask(user, { kind: "correction", details: "Synthetic correction." });
    expect(await outcome(ask(user, { kind: "correction", details: "Synthetic correction." }))).toBe("already_exists");
    expect(await outcome(call(helper, "POST", `/admin/data-requests/${id}/close`, { resolution }))).toBe("staff_only");
    await call(admin, "POST", `/admin/data-requests/${id}/start`);
    expect(await outcome(call(admin, "POST", `/admin/data-requests/${id}/close`, {}))).toBe("invalid:resolution=required");
    expect(await outcome(erase(id))).toBe("wrong_state");
    await call(admin, "POST", `/admin/data-requests/${id}/close`, { resolution });
    const [notice] = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, user));
    expect(notice!.type).toBe("data_request_closed");
    const second = await ask(user, { kind: "deletion" });
    expect(await outcome(call(await makeUser(), "POST", `/data-requests/${second.id}/withdraw`))).toBe("not_found");
    await call(user, "POST", `/data-requests/${second.id}/withdraw`);
    expect(await outcome(erase(second.id))).toBe("wrong_state");
    const own = await ask(admin, { kind: "restriction" });
    expect(await outcome(call(admin, "POST", `/admin/data-requests/${own.id}/close`, { resolution }))).toBe("conflict_of_interest");
  });

  test("two presses at once make one request", async () => {
    const user = await makeUser();
    const results = await Promise.all([1, 2, 3].map(() => outcome(ask(user, { kind: "deletion" }))));
    expect(results.sort()).toEqual(["already_exists", "already_exists", "ok"]);
  });

  test("under 18, the guardian asks for deletion or a pause", async () => {
    const { minor, guardian, link } = await family();
    expect(await outcome(ask(minor, { kind: "deletion" }))).toBe("guardian_only");
    expect(await outcome(ask(minor, { kind: "restriction" }))).toBe("guardian_only");
    expect(await outcome(ask(minor, { kind: "correction", details: "Synthetic correction." }))).toBe("ok");
    expect(await outcome(ask(await makeUser(), { kind: "deletion", forUserId: minor }))).toBe("not_found");
    // After withdrawing consent the guardian can still have the data deleted, but no longer read it.
    await call(guardian, "POST", `/guardian/relationships/${link}/withdraw`, {});
    expect(await outcome(exportOf(guardian, minor))).toBe("not_found");
    const { id } = await ask(guardian, { kind: "deletion", forUserId: minor });
    expect(await outcome(call(minor, "POST", `/data-requests/${id}/withdraw`))).toBe("guardian_only");
    await erase(id);
    expect((await userOf(minor)).email).toEndWith(`@${ERASED_DOMAIN}`);
    const told = await db.select().from(schema.notifications).where(and(eq(schema.notifications.userId, guardian), eq(schema.notifications.type, "data_request_closed")));
    expect(told).toHaveLength(1);
    expect((await dataSubjects(db, await actorFor(guardian), await loadSettings(db))).map((item) => item.userId)).toEqual([guardian]);
  });
});

describe("deleting an account", () => {
  test("removes the person and keeps the records of others", async () => {
    const user = await makeUser({ roles: ["represented_model"], name: "Erasable Synthetic Person" });
    const { email } = await userOf(user);
    const model = await makeModel(user);
    await db.update(schema.modelProfiles).set({ professionalName: "Erasable Stage Name", bio: "Erasable bio", portfolioUrl: "https://erasable.example.test" }).where(eq(schema.modelProfiles.id, model.id));
    const agency = await makeAgency("mother");
    const photographer = await makeUser({ roles: ["photographer"] });
    await db.insert(schema.accounts).values({ id: "a1", accountId: email, providerId: "credential", userId: user, password: "hash" });
    await db.insert(schema.sessions).values({ id: "s3", token: "t3", userId: user, expiresAt: new Date(Date.now() + 1e6) });
    await db.insert(schema.twoFactors).values({ id: "tf", secret: "x", backupCodes: "y", userId: user });
    await db.insert(schema.passkeys).values({
      id: "pk-erasure", name: "Erasable laptop", publicKey: "erasable-public-key", userId: user, credentialID: "erasable-credential",
      counter: 0, deviceType: "singleDevice", backedUp: false, transports: "internal", aaguid: "00000000-0000-0000-0000-000000000000",
    });
    await db.insert(schema.verifications).values({ id: "v1", identifier: "reset-password:abc", value: user, expiresAt: new Date(Date.now() + 1e6) });
    const picture = await uploadImage(user, "profile_image");
    const [application] = await db.insert(schema.applications).values({ userId: user, role: "represented_model", status: "approved", dateOfBirth: "1999-05-05", answers: { city: "Erasable City" }, profileImageFileId: picture }).returning();
    const identity = await upload(user, "identity");
    await db.insert(schema.verificationDocuments).values({ fileId: identity, applicationId: application!.id });
    await db.insert(schema.applicationEvents).values({ applicationId: application!.id, toStatus: "approved", message: "Erasable Synthetic Person, welcome." });
    await db.insert(schema.savedAgencies).values({ userId: user, agencyId: agency.id });
    await notify(db, { userId: user, type: "support_reply", href: "/app" });
    await call(user, "POST", "/support", { topic: "other", subject: "Erasable subject", message: "Erasable message to support." });
    await setSetting("reviews.reply_window_days", 0);
    const mine = await call<{ id: string }>(user, "POST", "/reviews", { relationshipId: await relate(user, { agencyId: agency.id }), ...review(AGENCY_DIMENSIONS, "KEPT") });
    await call(moderator, "POST", `/admin/reviews/agency/${mine.id}/moderate`, { action: "approve" });
    const waiting = await call<{ id: string }>(user, "POST", "/reviews", { relationshipId: await relate(user, { agencyId: (await makeAgency("mother")).id }), ...review(AGENCY_DIMENSIONS, "WAITING") });
    const about = await call<{ id: string }>(photographer, "POST", "/reviews", { relationshipId: await relate(photographer, { modelId: model.id }), ...review(MODEL_DIMENSIONS, "ABOUT") });
    const verifiedReport = await report(user, "EUR", "10", "0");
    await report(user, "EUR", "10", "0", "draft");
    const pendingReport = await report(user, "EUR", "10", "0", "submitted");
    const { id } = await ask(user, { kind: "deletion", details: "Erasable reason" });

    expect(await outcome(erase(id, helper))).toBe("staff_only");
    expect(await outcome(erase(id, admin, false))).toBe("invalid:confirm=must_agree");
    expect(await outcome(erase(id))).toBe("erase_subscription");
    await db.update(schema.memberships).set({ status: "cancelled" }).where(eq(schema.memberships.userId, user));
    const keys = (await db.select().from(schema.files).where(eq(schema.files.ownerId, user))).map((file) => file.storageKey);
    expect(await erase(id)).toEqual({ filesDeleted: 4, filesHeld: 0 });

    const after = await userOf(user);
    expect(after).toMatchObject({ name: "Former member", emailVerified: false, twoFactorEnabled: false, image: null });
    expect(after.email).toEndWith(`@${ERASED_DOMAIN}`);
    expect(after.suspendedAt).not.toBeNull();
    // Nothing that names the person is left in any table.
    const tables = await db.execute<{ name: string }>(sql`select tablename as name from pg_tables where schemaname = 'public'`);
    for (const { name } of tables) {
      const dump = JSON.stringify(await db.execute(sql.raw(`select * from "${name}"`)));
      for (const trace of ["Erasable", email, "1999-05-05", "erasable.example.test"]) expect([name, dump.includes(trace)]).toEqual([name, false]);
      if (["professional_relationships", "booking_records"].includes(name)) expect((await db.execute(sql.raw(`select 1 from "${name}" where user_id = '${user}' and "${name}"::text like '%PRIVATE%'`))).length).toBe(0);
    }
    for (const table of [schema.sessions, schema.accounts, schema.twoFactors, schema.passkeys, schema.savedAgencies, schema.notifications, schema.supportCases]) expect(await db.$count(table, eq(table.userId, user))).toBe(0);
    expect(await db.$count(schema.verifications)).toBe(0);
    expect(await db.$count(schema.modelPrivate)).toBe(0);
    const [erasedApplication] = await db.select().from(schema.applications).where(eq(schema.applications.id, application!.id));
    expect(erasedApplication!.profileImageFileId).toBeNull();
    const [erasedPicture] = await db.select().from(schema.files).where(eq(schema.files.id, picture));
    expect(erasedPicture!.deletedAt).not.toBeNull();
    for (const key of keys) expect(await getStorage().get(key).then(() => "there", () => "gone")).toBe("gone");

    const statusOf = async (reviewId: string) => (await db.select().from(schema.agencyReviews).where(eq(schema.agencyReviews.id, reviewId)))[0]!.status;
    expect([await statusOf(mine.id), await statusOf(waiting.id)]).toEqual(["published", "withdrawn"]);
    expect(await db.$count(schema.reviewScores)).toBe(2 * AGENCY_DIMENSIONS.length + MODEL_DIMENSIONS.length);
    expect(await db.$count(schema.modelReviews, eq(schema.modelReviews.id, about.id))).toBe(1);
    expect((await db.select().from(schema.modelProfiles))[0]).toMatchObject({ visibility: "private", professionalName: "Former member", bio: "", portfolioUrl: null });
    const reports = await db.select().from(schema.financialReports);
    expect(Object.fromEntries(reports.map((row) => [row.id, row.status]))).toEqual({ [verifiedReport]: "verified", [pendingReport]: "rejected" });
    expect(await db.$count(schema.auditLogs, and(eq(schema.auditLogs.action, "account.erase"), eq(schema.auditLogs.entityId, user)))).toBe(1);
    expect((await db.select().from(schema.dataRequests).where(eq(schema.dataRequests.id, id)))[0]).toMatchObject({ status: "closed", resolution, details: null });

    expect(await outcome(erase(id))).toBe("wrong_state");
    await notify(db, { userId: user, type: "review_published", href: "/app" });
    expect(await db.$count(schema.notifications, eq(schema.notifications.userId, user))).toBe(0);
  });

  test("clears claimable on the kept profile and never treats an erased account as a placeholder", async () => {
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    const model = await makeModel(user);
    await db.update(schema.modelProfiles).set({ claimable: true }).where(eq(schema.modelProfiles.id, model.id));
    await db.insert(schema.accounts).values({ id: "erased-login", accountId: user, providerId: "credential", userId: user, password: "hash" });
    await erase((await ask(user, { kind: "deletion" })).id);

    const [profile] = await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, model.id));
    expect(profile).toMatchObject({ userId: user, claimable: false });
    expect(await isClaimableOwner(db, user)).toBe(false);
    const resolved = await resolveClaimTarget(db, "model", model.id);
    expect(resolved).toMatchObject({ ownerUserId: user, ownerIsPlaceholder: false, claimable: false });
    expect(isClaimableTarget(resolved!)).toBe(false);

    await db.update(schema.modelProfiles).set({ claimable: true }).where(eq(schema.modelProfiles.id, model.id));
    const forced = await resolveClaimTarget(db, "model", model.id);
    expect(forced).toMatchObject({ ownerIsPlaceholder: false, claimable: true });
    expect(isClaimableTarget(forced!)).toBe(false);

    const claimant = await makeUser({ name: "Erased Claims Claimant" });
    expect(await outcome(call(claimant, "POST", "/claims", {
      targetType: "model", targetId: model.id, statement: "I am the person behind this profile and can prove it.",
      files: [await upload(claimant, "claim")],
    }))).toBe("wrong_state");
    const [claim] = await db.insert(schema.profileClaims).values({
      claimantId: claimant, targetType: "model", targetId: model.id,
      statement: "I am the person behind this profile and can prove it.",
    }).returning();
    const staff = await makeUser({ staff: ["verification_reviewer"] });
    expect(await outcome(call(staff, "POST", `/admin/profile-claims/${claim!.id}/decide`, { approve: true }))).toBe("wrong_state");
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, model.id)))[0]).toMatchObject({ userId: user, claimable: true });
    expect(await db.select().from(schema.userRoles).where(eq(schema.userRoles.userId, claimant))).toEqual([]);
  });

  test("a photographer or brand that others worked with and reviewed can be deleted, and those reviews stay", async () => {
    await setSetting("reviews.reply_window_days", 0);
    const writer = await makeUser({ roles: ["represented_model"] });
    for (const type of ["photographer", "brand"] as const) {
      const name = `Erasable ${type} person`;
      const user = await (type === "photographer" ? makePhotographer : makeBrand)({ name });
      const target = type === "photographer" ? { photographerId: user } : { brandId: user };
      const { id } = await call<{ id: string }>(writer, "POST", "/reviews", { relationshipId: await relate(writer, target), ...review(type === "photographer" ? PHOTOGRAPHER_DIMENSIONS : BRAND_DIMENSIONS, `KEPT ${type}`) });
      await call(moderator, "POST", `/admin/reviews/${type}/${id}/moderate`, { action: "approve" });
      await db.update(schema.memberships).set({ status: "expired" }).where(eq(schema.memberships.userId, user));
      expect([type, await outcome(erase((await ask(user, { kind: "deletion" })).id))]).toEqual([type, "ok"]);

      const profiles = type === "photographer" ? schema.photographerProfiles : schema.brandClientProfiles;
      const [profile] = await db.select().from(profiles).where(eq(profiles.userId, user));
      expect(profile).toMatchObject({ visibility: "private", publicListing: false, claimable: false, country: "ZZ" });
      for (const trace of [name, "portfolio.example.test", "brand.example.test", "Paris", "Director"]) expect(JSON.stringify(profile)).not.toContain(trace);
      const reviews = type === "photographer" ? schema.photographerReviews : schema.brandReviews;
      expect((await db.select({ status: reviews.status }).from(reviews).where(eq(reviews.id, id)))[0]!.status).toBe("published");
    }
  });

  test("a photographer or brand nobody worked with leaves no profile behind", async () => {
    for (const user of [await makePhotographer(), await makeBrand()]) {
      await db.update(schema.memberships).set({ status: "expired" }).where(eq(schema.memberships.userId, user));
      await erase((await ask(user, { kind: "deletion" })).id);
    }
    expect([await db.$count(schema.photographerProfiles), await db.$count(schema.brandClientProfiles)]).toEqual([0, 0]);
  });

  test("evidence for a reported photographer or brand review stays until the report is closed", async () => {
    await setSetting("reviews.reply_window_days", 0);
    for (const type of ["photographer", "brand"] as const) {
      const user = await makeUser({ roles: ["represented_model"] });
      const target = type === "photographer" ? { photographerId: await makePhotographer() } : { brandId: await makeBrand() };
      const { id } = await call<{ id: string }>(user, "POST", "/reviews", { relationshipId: await relate(user, target), ...review(type === "photographer" ? PHOTOGRAPHER_DIMENSIONS : BRAND_DIMENSIONS, "D") });
      const [report] = await db.insert(schema.abuseReports).values({ reporterId: moderator, subjectType: `${type}_review`, subjectId: id, category: "fake", body: "Synthetic abuse report." }).returning();
      await db.update(schema.memberships).set({ status: "expired" }).where(eq(schema.memberships.userId, user));
      expect([type, await erase((await ask(user, { kind: "deletion" })).id)]).toEqual([type, { filesDeleted: 0, filesHeld: 1 }]);
      await db.update(schema.abuseReports).set({ status: "closed" }).where(eq(schema.abuseReports.id, report!.id));
      expect(await cleanErasedFiles(db)).toBe(1);
    }
  });

  test("an account that only ever used Google can ask, and its sign-in is removed", async () => {
    const user = await makeUser();
    await db.insert(schema.accounts).values({ id: "g1", accountId: "google-subject", providerId: "google", userId: user, accessToken: "token" });
    await erase((await ask(user, { kind: "deletion" })).id);
    expect(await db.$count(schema.accounts)).toBe(0);
  });

  test("waits for open cases, running checkouts, staff roles and young members", async () => {
    const user = await makeUser({ roles: ["represented_model"], paid: false });
    const { id } = await ask(user, { kind: "deletion" });
    const attempt = () => outcome(erase(id));
    await db.insert(schema.memberships).values({ userId: user, product: "represented_model", status: "pending" });
    expect(await attempt()).toBe("erase_subscription");
    await db.update(schema.memberships).set({ updatedAt: new Date(Date.now() - 2 * 86_400_000) });
    const disputed = await report(user, "EUR", "1", "1", "disputed");
    expect(await attempt()).toBe("erase_case");
    await db.update(schema.financialReports).set({ status: "verified" }).where(eq(schema.financialReports.id, disputed));
    await db.insert(schema.staffRoles).values({ userId: user, role: "billing_admin", grantedBy: "test" });
    expect(await attempt()).toBe("erase_staff");
    await db.delete(schema.staffRoles).where(eq(schema.staffRoles.userId, user));
    // Nothing was changed by the refused attempts.
    expect((await userOf(user)).email).toBe(`${user}@example.test`);
    expect(await attempt()).toBe("ok");
    const { guardian } = await family();
    expect(await outcome(erase((await ask(guardian, { kind: "deletion" })).id))).toBe("erase_guardian");
  });

  test("a dispute on the person's review, or about their profile, has to be decided first", async () => {
    await setSetting("reviews.reply_window_days", 0);
    const owner = await makeUser({ roles: ["mother_agency"], paid: false });
    const agency = await makeAgency("mother", owner);
    const user = await makeUser({ roles: ["represented_model"] });
    const { id } = await call<{ id: string }>(user, "POST", "/reviews", { relationshipId: await relate(user, { agencyId: agency.id }), ...review(AGENCY_DIMENSIONS, "B") });
    await call(moderator, "POST", `/admin/reviews/agency/${id}/moderate`, { action: "approve" });
    await db.update(schema.memberships).set({ status: "expired" });
    await call(owner, "POST", `/reviews/agency/${id}/disputes`, { reason: "factually_wrong", statement: "Synthetic statement explaining what is wrong." });
    expect(await outcome(erase((await ask(user, { kind: "deletion" })).id))).toBe("erase_case");
    expect(await outcome(erase((await ask(owner, { kind: "deletion" })).id))).toBe("erase_case");
  });

  test("evidence in an open abuse case stays until it is closed, and an agency without a representative can be claimed again", async () => {
    await setSetting("reviews.reply_window_days", 0);
    const user = await makeUser({ roles: ["represented_model"] });
    const own = await makeAgency("mother", user);
    await db.update(schema.agencyProfiles).set({ claimedAt: new Date(), businessVerifiedAt: new Date() }).where(eq(schema.agencyProfiles.id, own.id));
    const { id } = await call<{ id: string }>(user, "POST", "/reviews", { relationshipId: await relate(user, { agencyId: (await makeAgency("mother")).id }), ...review(AGENCY_DIMENSIONS, "C") });
    await upload(user, "identity");
    const abuse = await call<{ id: string }>(await makeUser(), "POST", "/abuse-reports", { subjectType: "agency_review", subjectId: id, category: "fake", body: "Synthetic abuse report." });
    await db.update(schema.memberships).set({ status: "expired" });
    expect(await erase((await ask(user, { kind: "deletion" })).id)).toEqual({ filesDeleted: 1, filesHeld: 1 });
    expect(await cleanErasedFiles(db)).toBe(0);
    await call(moderator, "POST", `/admin/abuse-reports/${abuse.id}/close`, { resolution: "Synthetic resolution of the report." });
    expect(await cleanErasedFiles(db)).toBe(1);
    expect((await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, own.id)))[0]).toMatchObject({ claimedAt: null, businessVerifiedAt: null, listed: true });
  });

  test("erasing an account archives its application-created agency, invalidates its invite and deletes its logo", async () => {
    const user = await makeUser();
    const logo = await uploadImage(user, "agency_logo");
    const { id: applicationId } = await call<{ id: string }>(user, "POST", "/applications", {
      role: "represented_model", professionalName: "Synthetic Erasable Applicant", dateOfBirth: "1998-04-04", country: "BG", city: "Sofia",
      portfolioUrl: "https://portfolio.example.test", experience: "Synthetic experience for an automated test.", representedSince: "2025-01-01",
      motherAgencySource: "new", newAgencyName: "Erasable Application Agency", newAgencyKind: "mother", newAgencyCountry: "IT", newAgencyCity: "Milan",
      proofFiles: [await upload(user, "professional_proof")], newAgencyLogo: [logo],
    });
    const [application] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
    const agencyId = application!.answers.createdAgencyId as string;
    await db.insert(schema.agencyInvites).values({
      applicationId, agencyId, tokenHash: "hash-erasure-task-2", expiresAt: new Date(Date.now() + 86_400_000),
    });
    const { id } = await ask(user, { kind: "deletion" });
    expect(await erase(id)).toEqual({ filesDeleted: 2, filesHeld: 0 });
    expect(await db.$count(schema.files, and(eq(schema.files.ownerId, user), sql`deleted_at is null`))).toBe(0);
    const [erasedApplication] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
    expect(erasedApplication).toMatchObject({ status: "withdrawn", answers: {} });
    const [agency] = await db.select().from(schema.agencyProfiles).where(eq(schema.agencyProfiles.id, agencyId));
    expect(agency).toMatchObject({ archivedAt: expect.any(Date), claimable: false });
    expect(await db.$count(schema.agencyInvites, eq(schema.agencyInvites.applicationId, applicationId))).toBe(0);
    const [logoFile] = await db.select().from(schema.files).where(eq(schema.files.id, logo));
    expect(logoFile!.deletedAt).not.toBeNull();
  });

  test("a young member's guardian keeps their account, without the link", async () => {
    const { minor, guardian, link } = await family();
    const document = await upload(guardian, "guardian");
    await db.insert(schema.verificationDocuments).values({ fileId: document, guardianRelationshipId: link });
    await erase((await ask(guardian, { kind: "deletion", forUserId: minor })).id);
    expect((await userOf(guardian)).name).toBe("Synthetic Guardian Person");
    const [row] = await db.select().from(schema.guardianRelationships);
    expect(row).toMatchObject({ status: "withdrawn", guardianName: "Removed", relationship: "Removed" });
    expect(row!.guardianEmail).toEndWith(`@${ERASED_DOMAIN}`);
    expect((await db.select().from(schema.files).where(eq(schema.files.id, document)))[0]!.deletedAt).not.toBeNull();
    expect(await db.$count(schema.guardianConsents)).toBe(1);
  });
});

describe("the daily job", () => {
  process.env.CRON_SECRET = "synthetic-cron-secret";
  const request = (authorization?: string) => dailyRoute(new Request("http://localhost/api/cron/daily", { headers: authorization ? { authorization } : {} }));

  test("needs the exact secret", async () => {
    for (const value of [undefined, "", "Bearer", "Bearer wrong", "synthetic-cron-secret", "Bearer synthetic-cron-secret2"]) expect((await request(value)).status).toBe(401);
    const secret = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;
    expect((await request("Bearer undefined")).status).toBe(401);
    expect((await request("Bearer ")).status).toBe(401);
    process.env.CRON_SECRET = secret;
  });

  test("cleans up what has expired and answers with counts", async () => {
    const past = new Date(Date.now() - 2 * 86_400_000), later = new Date(Date.now() + 86_400_000);
    await db.delete(schema.rateLimits);
    await db.insert(schema.rateLimits).values([{ key: "old", count: 1, resetAt: past }, { key: "new", count: 1, resetAt: later }]);
    await db.insert(schema.authRateLimits).values([{ id: "1", key: "old", count: 1, lastRequest: past.getTime() }, { id: "2", key: "new", count: 1, lastRequest: Date.now() }]);
    await db.insert(schema.verifications).values([{ id: "1", identifier: "a", value: "a", expiresAt: past }, { id: "2", identifier: "b", value: "b", expiresAt: later }]);
    const minor = await makeUser();
    await db.insert(schema.guardianRelationships).values([past, later].map((inviteExpiresAt, index) => ({ minorUserId: minor, guardianName: "Synthetic", guardianEmail: "g@example.test", relationship: "Mother", inviteTokenHash: `hash-${index}`, inviteExpiresAt })));
    const response = await request("Bearer synthetic-cron-secret");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reviewsPublished: 0, freeAccessEnded: 0, membershipsChecked: 0, storePurchasesChecked: 0, saleDocumentsChecked: 0, saleRefundsChecked: 0, auditFilesPrepared: 0, rateLimitsDeleted: 1, sessionsDeleted: 0, signInLimitsDeleted: 1, verificationsDeleted: 1, invitationsExpired: 1, guardiansEnded: 0, erasedFilesDeleted: 0, failed: 0 });
    expect((await db.select().from(schema.guardianRelationships)).map((row) => row.inviteTokenHash).sort()).toEqual(["hash-1", null]);
  });

  test("one failing step does not stop the others, and its message is not logged", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    const counts = await runDaily(db, { broken: async () => { throw new Error("private row contents"); }, after: async () => 3 });
    expect(counts).toEqual({ after: 3, failed: 1 });
    expect(JSON.stringify(log.mock.calls)).not.toContain("private row contents");
    log.mockRestore();
  });
});
