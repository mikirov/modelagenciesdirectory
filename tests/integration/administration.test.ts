import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { visibleAreas } from "@/components/site/admin-shell";
import { schema } from "@/lib/db";
import { auditChoices, auditPage } from "@/lib/domain/audit-log";
import { abuseQueue, caseQueue } from "@/lib/domain/cases";
import { STAFF_ROLES, type StaffRole } from "@/lib/domain/constants";
import { campaignQueue } from "@/lib/domain/models";
import { personDetail, searchPeople } from "@/lib/domain/people";
import { policyOverview } from "@/lib/domain/policies";
import { isDecisionOpen, isNeutralSubject, SETTING_INPUTS, storedSettings } from "@/lib/domain/setting-forms";
import { loadSettings, SETTINGS, type SettingKey } from "@/lib/domain/settings";
import { waitingWork, type Queue } from "@/lib/domain/waiting";
import { canStaff } from "@/lib/permissions/check";
import { actorFor, call, db, makeAgency, makeModel, makeUser, outcome, reset, setSetting, upload } from "./setup";

const reason = "Synthetic reason for an automated test.";
let admin: string, member: string;
beforeEach(async () => {
  await reset();
  admin = await makeUser({ staff: ["super_admin"], name: "Synthetic Administrator" });
  member = await makeUser({ roles: ["represented_model"], name: "Synthetic Member" });
});

const session = (userId: string) => db.insert(schema.sessions).values({ id: `s-${userId}-${Math.random()}`, token: `t-${Math.random()}`, userId, expiresAt: new Date(Date.now() + 3_600_000) });
const audits = (action: string) => db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, action));
const suspend = (by: string, id: string) => call(by, "POST", `/admin/users/${id}/suspend`, { reason });
const take = (by: string, id: string, role: string) => call(by, "POST", `/admin/users/${id}/staff-roles/${role}/revoke`, { reason });
const set = (key: string, value: unknown, extra = {}, by = admin) => call(by, "POST", `/admin/settings/${key}`, { value, reason, ...extra });

describe("who may use each operation", () => {
  const OPERATIONS: Array<[method: "POST" | "PATCH" | "DELETE", path: string, allowed: StaffRole[]]> = [
    ["POST", "/admin/users/nobody/suspend", ["super_admin", "membership_reviewer"]],
    ["POST", "/admin/users/nobody/restore", ["super_admin", "membership_reviewer"]],
    ["POST", "/admin/users/nobody/roles/photographer/revoke", ["super_admin", "membership_reviewer"]],
    ["POST", "/admin/users/nobody/staff-roles", ["super_admin"]],
    ["POST", "/admin/users/nobody/staff-roles/billing_admin/revoke", ["super_admin"]],
    ["POST", "/admin/settings/pricing.photographer", ["super_admin"]],
    ["POST", "/admin/notification-template", ["super_admin"]],
    ["DELETE", "/admin/notification-template", ["super_admin"]],
    ["POST", "/admin/policies", ["super_admin"]],
    ["PATCH", "/admin/policies/00000000-0000-4000-8000-000000000000", ["super_admin"]],
    ["POST", "/admin/policies/00000000-0000-4000-8000-000000000000/publish", ["super_admin"]],
  ];
  for (const [method, path, allowed] of OPERATIONS) {
    test(`${method} ${path}`, async () => {
      expect(await outcome(call(null, method, path))).toBe("not_signed_in");
      expect(await outcome(call(member, method, path))).toBe("staff_only");
      for (const role of STAFF_ROLES) {
        const result = await outcome(call(await makeUser({ staff: [role] }), method, path));
        if (allowed.includes(role)) expect(result, role).not.toBe("staff_only");
        else expect(result, role).toBe("staff_only");
      }
      const noCode = await makeUser({ staff: ["super_admin"] });
      await db.update(schema.users).set({ twoFactorEnabled: false }).where(eq(schema.users.id, noCode));
      expect(await outcome(call(noCode, method, path))).toBe("two_factor_required");
    });
  }
});

describe("suspending accounts", () => {
  test("ends every session and all access, and can be lifted", async () => {
    const reviewer = await makeUser({ staff: ["membership_reviewer"] });
    await session(member);
    await session(member);
    await session(reviewer);
    expect(await outcome(call(reviewer, "POST", `/admin/users/${member}/suspend`, { reason: "short" }))).toBe("invalid:reason=too_short");
    expect(await outcome(call(reviewer, "POST", `/admin/users/${member}/suspend`, {}))).toBe("invalid:reason=required");
    await suspend(reviewer, member);
    expect((await db.select().from(schema.sessions)).map((row) => row.userId)).toEqual([reviewer]);
    expect((await actorFor(member)).suspended).toBe(true);
    expect(await outcome(call(member, "POST", "/reviews", {}))).toBe("suspended");
    expect(await outcome(suspend(reviewer, member))).toBe("wrong_state");
    expect((await audits("account.suspend"))[0]).toMatchObject({ actorId: reviewer, asStaff: true, entityId: member, reason, details: { sessionsEnded: 2 } });
    await call(reviewer, "POST", `/admin/users/${member}/restore`, { reason });
    expect((await actorFor(member)).suspended).toBe(false);
    expect(await outcome(call(reviewer, "POST", `/admin/users/${member}/restore`, { reason }))).toBe("wrong_state");
    expect(await outcome(suspend(reviewer, "nobody"))).toBe("not_found");
  });

  test("a suspended administrator loses administration at once", async () => {
    const moderator = await makeUser({ staff: ["super_admin"] });
    await suspend(admin, moderator);
    expect(canStaff(await actorFor(moderator), "audit")).toBe(false);
    expect(await outcome(suspend(moderator, member))).toBe("suspended");
  });

  test("nobody suspends themselves, and only a super administrator suspends staff", async () => {
    const reviewer = await makeUser({ staff: ["membership_reviewer"] }), moderator = await makeUser({ staff: ["content_moderator"] });
    expect(await outcome(suspend(reviewer, reviewer))).toBe("own_account");
    expect(await outcome(suspend(admin, admin))).toBe("own_account");
    expect(await outcome(suspend(reviewer, moderator))).toBe("staff_account");
    expect(await outcome(suspend(reviewer, admin))).toBe("staff_account");
    await suspend(admin, moderator);
    expect(await outcome(call(reviewer, "POST", `/admin/users/${moderator}/restore`, { reason }))).toBe("staff_account");
    await call(admin, "POST", `/admin/users/${moderator}/restore`, { reason });
  });
});

describe("member roles", () => {
  test("taking one away ends access, hides the profile, reopens the application and tells the member", async () => {
    const model = await makeModel(member);
    const [application] = await db.insert(schema.applications).values({ userId: member, role: "represented_model", status: "approved" }).returning();
    const path = `/admin/users/${member}/roles/represented_model/revoke`;
    expect(await outcome(call(admin, "POST", path, {}))).toBe("invalid:reason=required");
    expect(await outcome(call(admin, "POST", `/admin/users/${member}/roles/owner/revoke`, { reason }))).toBe("not_found");
    expect(await outcome(call(admin, "POST", `/admin/users/${member}/roles/photographer/revoke`, { reason }))).toBe("wrong_state");
    await call(admin, "POST", path, { reason });
    expect(await actorFor(member)).toMatchObject({ roles: [], activeRoles: [] });
    expect(await outcome(call(admin, "POST", path, { reason }))).toBe("wrong_state");
    expect((await db.select().from(schema.applications).where(eq(schema.applications.id, application!.id)))[0]).toMatchObject({ status: "rejected", decisionReason: reason });
    expect((await db.select().from(schema.modelProfiles).where(eq(schema.modelProfiles.id, model.id)))[0]!.visibility).toBe("private");
    expect((await db.select().from(schema.notifications).where(eq(schema.notifications.userId, member)))[0]!.type).toBe("application_rejected");
    expect((await audits("role.revoke"))[0]).toMatchObject({ entityId: member, details: { role: "represented_model" } });
  });

  test("not your own", async () => {
    const both = await makeUser({ staff: ["membership_reviewer"], roles: ["photographer"] });
    expect(await outcome(call(both, "POST", `/admin/users/${both}/roles/photographer/revoke`, { reason }))).toBe("own_account");
  });
});

describe("staff roles", () => {
  const grant = (by: string, id: string, role: string, why: string | undefined = reason) => call(by, "POST", `/admin/users/${id}/staff-roles`, { role, reason: why });

  test("are given with a reason, and work only with two-factor sign-in", async () => {
    expect(await outcome(call(admin, "POST", `/admin/users/${member}/staff-roles`, { role: "content_moderator" }))).toBe("invalid:reason=required");
    expect(await outcome(grant(admin, member, "owner"))).toBe("invalid:role=bad_choice");
    await grant(admin, member, "content_moderator");
    expect(canStaff(await actorFor(member), "moderation")).toBe(false);
    expect(await outcome(call(member, "POST", "/admin/responses/none/decide", { approve: true }))).toBe("two_factor_required");
    await db.update(schema.users).set({ twoFactorEnabled: true }).where(eq(schema.users.id, member));
    expect(canStaff(await actorFor(member), "moderation")).toBe(true);
    expect(await outcome(grant(admin, member, "content_moderator"))).toBe("has_staff_role");
    await take(admin, member, "content_moderator");
    expect(canStaff(await actorFor(member), "moderation")).toBe(false);
    expect(await outcome(take(admin, member, "content_moderator"))).toBe("wrong_state");
    expect((await audits("staff.grant")).length + (await audits("staff.revoke")).length).toBe(2);
  });

  test("not for yourself, and not for unconfirmed or suspended accounts", async () => {
    expect(await outcome(grant(admin, admin, "billing_admin"))).toBe("own_account");
    expect(await outcome(take(admin, admin, "super_admin"))).toBe("own_account");
    await suspend(admin, member);
    expect(await outcome(grant(admin, member, "billing_admin"))).toBe("person_not_ready");
    const fresh = await makeUser();
    await db.update(schema.users).set({ emailVerified: false }).where(eq(schema.users.id, fresh));
    expect(await outcome(grant(admin, fresh, "billing_admin"))).toBe("person_not_ready");
  });

  test("a weak session cannot use staff areas, even when the account has two-factor or a passkey", async () => {
    const reviewer = await makeUser({ staff: ["membership_reviewer"] });
    const path = `/admin/users/${member}/suspend`;
    expect(await outcome(call(reviewer, "POST", path, { reason }, { secondFactorVerified: false }))).toBe("two_factor_required");
    await db.insert(schema.passkeys).values({
      id: "passkey-reviewer", name: "Laptop", publicKey: "public-key", userId: reviewer, credentialID: "credential-reviewer",
      counter: 0, deviceType: "singleDevice", backedUp: false,
    });
    expect(await outcome(call(reviewer, "POST", path, { reason }, { secondFactorVerified: false }))).toBe("two_factor_required");
    expect(canStaff(await actorFor(reviewer, { secondFactorVerified: false }), "users")).toBe(false);
    expect(await outcome(call(reviewer, "POST", path, { reason }))).toBe("ok");
  });

  test("a passkey-only staff account can use staff areas once signed in with its passkey", async () => {
    const reviewer = await makeUser({ staff: ["membership_reviewer"] });
    await db.update(schema.users).set({ twoFactorEnabled: false }).where(eq(schema.users.id, reviewer));
    await db.insert(schema.passkeys).values({
      id: "passkey-only", name: "Phone", publicKey: "public-key", userId: reviewer, credentialID: "credential-only",
      counter: 0, deviceType: "singleDevice", backedUp: false,
    });
    expect(canStaff(await actorFor(reviewer), "users")).toBe(true);
    expect(canStaff(await actorFor(reviewer, { secondFactorVerified: false }), "users")).toBe(false);
    expect(await outcome(call(reviewer, "POST", `/admin/users/${member}/suspend`, { reason }))).toBe("ok");
  });

  for (const [name, remove] of [["taking the role away", (by: string, id: string) => take(by, id, "super_admin")], ["suspending", suspend]] as const) {
    test(`one super administrator always stays: ${name} at the same moment`, async () => {
      for (let round = 0; round < 5; round += 1) {
        const first = await makeUser({ staff: ["super_admin"] }), second = await makeUser({ staff: ["super_admin"] });
        await db.delete(schema.staffRoles).where(eq(schema.staffRoles.userId, admin));
        const results = await Promise.all([outcome(remove(first, second)), outcome(remove(second, first))]);
        expect(results.filter((result) => result === "ok"), results.join()).toHaveLength(1);
        const left = [await actorFor(first), await actorFor(second)].filter((person) => canStaff(person, "staff"));
        expect(left).toHaveLength(1);
        await db.delete(schema.staffRoles);
      }
    });
  }

  test("another super administrator counts only with two-factor or a passkey", async () => {
    const other = await makeUser({ staff: ["super_admin"] });
    await db.update(schema.users).set({ twoFactorEnabled: false }).where(eq(schema.users.id, other));
    const path = `/admin/users/${admin}/staff-roles/super_admin/revoke`;
    expect(await outcome(call(other, "POST", path, { reason }, { secondFactorVerified: true }))).toBe("last_super_admin");
    await db.insert(schema.passkeys).values({
      id: "passkey-other", name: "Laptop", publicKey: "public-key", userId: other, credentialID: "credential-other",
      counter: 0, deviceType: "singleDevice", backedUp: false,
    });
    expect(await outcome(call(other, "POST", path, { reason }, { secondFactorVerified: true }))).toBe("ok");
  });

  test("the last working super administrator stays, even against a request that started earlier", async () => {
    // Both requests passed the access check, then the first one ended the second person's access.
    const { peopleOperations } = await import("@/lib/domain/people");
    const other = await makeUser({ staff: ["super_admin"] });
    const stale = await actorFor(other);
    await suspend(admin, other);
    const current = await loadSettings(db);
    const run = (path: string, params: Record<string, string>) => peopleOperations.find((item) => item.path === path)!
      .handler({ db, settings: current, actor: stale, input: { reason }, params, request: new Request("http://localhost") } as never);
    expect(await outcome(run("/admin/users/:id/staff-roles/:role/revoke", { id: admin, role: "super_admin" }))).toBe("last_super_admin");
    expect(await outcome(run("/admin/users/:id/suspend", { id: admin }))).toBe("last_super_admin");
  });
});

describe("people search", () => {
  test("finds by name, role and state, and never shows billing detail", async () => {
    await db.insert(schema.applications).values({ userId: member, role: "represented_model", status: "approved", dateOfBirth: "1999-05-05" });
    const find = async (filter: Partial<Parameters<typeof searchPeople>[1]>) => (await searchPeople(db, { page: 1, ...filter })).rows.map((row) => row.id);
    expect(await find({ q: "synthetic mem" })).toEqual([member]);
    expect(await find({ q: "%" })).toEqual([]);
    expect(await find({ role: "represented_model" })).toEqual([member]);
    expect(await find({ status: "staff" })).toEqual([admin]);
    expect(await find({ status: "suspended" })).toEqual([]);
    const detail = await personDetail(db, member);
    expect(detail!.memberships).toEqual([{ userId: member, product: "represented_model", status: "active" }]);
    expect(detail!.passkeyCount).toBe(0);
    await db.insert(schema.passkeys).values({
      id: "passkey-member", name: "Laptop", publicKey: "public-key", userId: member, credentialID: "credential-member",
      counter: 0, deviceType: "singleDevice", backedUp: false,
    });
    expect((await personDetail(db, member))!.passkeyCount).toBe(1);
    expect(JSON.stringify(detail)).not.toMatch(/1999-05-05|currentPeriodEnd|unitAmount|customer/);
    expect(await personDetail(db, "nobody")).toBeNull();
  });
});

describe("settings", () => {
  test("form limits are the same as the stored limits", () => {
    for (const key of Object.keys(SETTINGS) as SettingKey[]) {
      const input = SETTING_INPUTS[key], { schema: rule } = SETTINGS[key];
      const fits = (value: unknown) => rule.safeParse(value).success;
      if (input.kind === "integer") expect([fits(input.min - 1), fits(input.min), fits(input.max), fits(input.max + 1), fits(null)], key).toEqual([false, true, true, false, input.optional === true]);
      if (input.kind === "choice") expect(input.values.every(fits), key).toBe(true);
      if (input.kind === "boolean") expect(fits(true), key).toBe(true);
      if (input.kind === "countries") expect(fits(["BG"]) && fits(null), key).toBe(true);
    }
  });

  test("how a membership is sold is a choice, and the amount stays in Stripe", async () => {
    const key = "pricing.photographer";
    for (const value of ["5.99", "0", 599, "everything"]) expect(await outcome(set(key, value)), String(value)).toBe("invalid:value=bad_choice");
    await set(key, "free");
    expect((await loadSettings(db))[key]).toBe("free");
    expect((await audits("settings.update"))[0]).toMatchObject({ actorId: admin, asStaff: true, entityId: key, reason });
  });

  test("amounts stored by earlier versions still mean the same", async () => {
    for (const [stored, read] of [[599, "stripe"], [0, "free"]] as const) {
      await setSetting("pricing.freelance_model", stored);
      expect((await loadSettings(db))["pricing.freelance_model"]).toBe(read);
    }
  });

  test("registration under 18 needs the legal confirmation to open, not to close", async () => {
    const key = "minors.registration_open";
    expect(await outcome(set(key, true))).toBe("invalid:legalReviewConfirmed=must_agree");
    expect(await outcome(set(key, "true", { legalReviewConfirmed: true }))).toBe("invalid:value=bad_choice");
    expect((await loadSettings(db))[key]).toBe(false);
    await set(key, true, { legalReviewConfirmed: true });
    expect((await loadSettings(db))[key]).toBe(true);
    expect((await audits("settings.update"))[0]!.details).toEqual({ value: true, legalReviewConfirmed: true });
    await set(key, false);
    expect((await loadSettings(db))[key]).toBe(false);
  });

  test("other answers are checked, and need a reason", async () => {
    expect(await outcome(call(admin, "POST", "/admin/settings/reviews.reply_window_days", { value: "5" }))).toBe("invalid:reason=required");
    expect(await outcome(set("reviews.reply_window_days", ""))).toBe("invalid:value=required");
    expect(await outcome(set("reviews.reply_window_days", "31"))).toBe("invalid:value=bad_number");
    expect(await outcome(set("visibility.model_reviews", "everyone"))).toBe("invalid:value=bad_choice");
    expect(await outcome(set("launch.countries", ["BG", "XX"]))).toBe("invalid:value=bad_country");
    expect(await outcome(set("no.such_setting", "1"))).toBe("not_found");
    expect(await outcome(set("toString", "1"))).toBe("not_found");
    await set("reviews.reply_window_days", "5");
    await set("launch.countries", ["IT", "BG", "BG"]);
    expect(await loadSettings(db)).toMatchObject({ "reviews.reply_window_days": 5, "launch.countries": ["BG", "IT"] });
    await set("launch.countries", []);
    expect((await loadSettings(db))["launch.countries"]).toBeNull();
  });

  test("a decision is open until it has an answer", async () => {
    const open = async (key: SettingKey) => isDecisionOpen(key, (await storedSettings(db)).find((row) => row.key === key));
    expect(await open("entitlements.photographer.browse")).toBe(true);
    expect(await open("pricing.freelance_model")).toBe(false);
    await set("entitlements.photographer.browse", true);
    expect(await open("entitlements.photographer.browse")).toBe(false);
    await set("minors.minimum_age", "16");
    expect(await open("minors.minimum_age")).toBe(false);
    // The way the form sends an empty answer: without the field.
    await call(admin, "POST", "/admin/settings/minors.minimum_age", { reason });
    expect(await open("minors.minimum_age")).toBe(true);
  });
});

describe("notification email", () => {
  const save = (subject: string) => call(admin, "POST", "/admin/notification-template", { subject, body: "Synthetic text asking the member to sign in.", reason });
  test("the subject has to stay neutral", async () => {
    expect(isNeutralSubject("There is an update on your MAD. account")).toBe(true);
    for (const subject of ["Your review was rejected", "Payment failed", "A message for the guardian", "You received €50"]) expect(await outcome(save(subject)), subject).toBe("invalid:subject=subject_not_neutral");
    expect(await outcome(save("Update\nBcc: someone"))).toBe("invalid:subject=invalid");
    await save("Something new on MAD.");
    await save("News from MAD.");
    expect((await db.select().from(schema.notificationTemplates)).map((row) => [row.type, row.subject])).toEqual([["update", "News from MAD."]]);
    await call(admin, "DELETE", "/admin/notification-template", { reason });
    expect(await db.select().from(schema.notificationTemplates)).toHaveLength(0);
    expect(await outcome(call(admin, "DELETE", "/admin/notification-template", { reason }))).toBe("wrong_state");
  });
});

describe("policies", () => {
  const create = (body = "## Synthetic heading\nSynthetic policy text for a test.") => call<{ id: string }>(admin, "POST", "/admin/policies", { slug: "terms", body });
  const publish = (id: string, extra: object) => call(admin, "POST", `/admin/policies/${id}/publish`, { reason, ...extra });
  const row = async (id: string) => (await db.select().from(schema.policyVersions).where(eq(schema.policyVersions.id, id)))[0]!;

  test("draft, edit, publish, then only a new version", async () => {
    const { id } = await create();
    expect(await row(id)).toMatchObject({ version: 1, status: "draft", body: "## Synthetic heading\n\nSynthetic policy text for a test." });
    expect(await outcome(create())).toBe("draft_exists");
    await call(admin, "PATCH", `/admin/policies/${id}`, { body: "Synthetic policy text, second attempt." });
    expect(await outcome(publish(id, {}))).toBe("invalid:legallyReviewed=required");
    expect(await outcome(call(admin, "POST", `/admin/policies/${id}/publish`, { legallyReviewed: true }))).toBe("invalid:reason=required");
    await publish(id, { legallyReviewed: false });
    expect(await row(id)).toMatchObject({ status: "published", legallyReviewed: false, body: "Synthetic policy text, second attempt." });
    expect(await outcome(call(admin, "PATCH", `/admin/policies/${id}`, { body: "Synthetic text that must not be stored." }))).toBe("policy_published");
    expect(await outcome(publish(id, { legallyReviewed: true }))).toBe("policy_published");
    const next = await create("Synthetic policy text, next version.");
    await publish(next.id, { legallyReviewed: true });
    expect((await policyOverview(db)).find((item) => item.slug === "terms")).toMatchObject({ published: { version: 2, legallyReviewed: true }, draft: null });
    expect((await audits("policy.publish"))[0]).toMatchObject({ reason, details: { slug: "terms", version: 1, legallyReviewed: false } });
    expect(await outcome(call(admin, "POST", "/admin/policies", { slug: "other", body: "Synthetic policy text for a test." }))).toBe("invalid:slug=bad_choice");
  });
  test("two drafts at the same moment", async () => {
    expect((await Promise.all([outcome(create()), outcome(create())])).sort()).toEqual(["draft_exists", "ok"]);
  });
});

describe("audit log", () => {
  test("filters by action, person, record and day, in pages", async () => {
    await db.insert(schema.auditLogs).values([
      { actorId: member, action: "review.submit", entityType: "agency_review", entityId: "r1", createdAt: new Date("2026-03-01T22:30:00Z") },
      { actorId: admin, asStaff: true, action: "review.approve", entityType: "agency_review", entityId: "r1", createdAt: new Date("2026-03-02T10:00:00Z") },
      ...Array.from({ length: 60 }, () => ({ actorId: null, action: "review.publish", entityType: "agency_review", entityId: "r2", createdAt: new Date("2026-03-05T10:00:00Z") })),
    ]);
    const find = (filter: Partial<Parameters<typeof auditPage>[1]>) => auditPage(db, { timeZone: "UTC", page: 1, ...filter });
    expect((await find({ action: "review.approve" })).total).toBe(1);
    expect((await find({ person: "synthetic member" })).rows.map((item) => item.entry.action)).toEqual(["review.submit"]);
    expect((await find({ person: admin })).total).toBe(1);
    expect((await find({ entityType: "agency_review", entityId: "r1" })).total).toBe(2);
    expect((await find({ to: "2026-03-01" })).total).toBe(1);
    // 22:30 UTC on 1 March is already 2 March in Sofia.
    expect((await find({ from: "2026-03-02", to: "2026-03-02", timeZone: "Europe/Sofia" })).total).toBe(2);
    const [first, second] = [await find({}), await find({ page: 2 })];
    expect([first.total, first.rows.length, second.rows.length]).toEqual([62, 50, 12]);
    expect((await auditChoices(db)).actions).toContain("review.publish");
  });
});

describe("waiting work", () => {
  test("counts each queue, and only the areas a person can open", async () => {
    const agency = await makeAgency("mother"), model = await makeModel(member);
    await db.insert(schema.applications).values({ userId: member, role: "photographer", status: "submitted", submittedAt: new Date("2026-01-02T00:00:00Z") });
    await db.insert(schema.campaignRecords).values({ modelId: model.id, title: "Synthetic campaign", category: "fashion", year: 2025 });
    await db.insert(schema.professionalRelationships).values({ userId: member, role: "represented_model", targetAgencyId: agency.id, kind: "booking", startedOn: "2026-01-01", description: "Synthetic" });
    await db.insert(schema.supportCases).values([{ userId: member, topic: "other", subject: "Synthetic", status: "open" }, { userId: member, topic: "other", subject: "Synthetic", status: "closed" }]);
    await db.insert(schema.dataRequests).values({ userId: member, kind: "export" });
    const [booking] = await db.insert(schema.bookingRecords).values({ userId: member, reference: "Synthetic", category: "fashion", country: "IT", city: "Milan", startsOn: "2026-01-01", endsOn: "2026-01-02" }).returning();
    for (const status of ["submitted", "amended", "disputed", "verified"] as const) await db.insert(schema.financialReports).values({ userId: member, bookingId: booking!.id, currency: "EUR", grossAmount: "1", netAmount: "1", invoiceStatus: "not_invoiced", status });
    const counts = async (queues: Queue[]) => Object.fromEntries((await waitingWork(db, queues)).map((item) => [item.queue, item.count]));
    const all: Queue[] = ["applications", "verification", "claims", "relationships", "reviews", "cases", "reports", "abuse", "support", "privacy"];
    expect(await counts(all)).toEqual({ applications: 1, verification: 0, claims: 0, relationships: 2, reviews: 0, cases: 0, reports: 3, abuse: 0, support: 1, privacy: 1 });
    expect((await waitingWork(db, ["applications"]))[0]!.oldest).toEqual(new Date("2026-01-02T00:00:00Z"));
    const areas = async (role: StaffRole) => visibleAreas(await actorFor(await makeUser({ staff: [role] })), all);
    expect(await areas("content_moderator")).toEqual(["reviews", "abuse"]);
    expect(await areas("billing_admin")).toEqual(["support"]);
    expect(await areas("case_reviewer")).toEqual(["cases"]);
    expect(await areas("membership_reviewer")).toEqual(["applications", "support"]);
    expect(await areas("super_admin")).toEqual(all);
  });
});

describe("staff who are part of a case", () => {
  test("cannot confirm their own campaign, or close a report about themselves or sent by them", async () => {
    const both = await makeUser({ roles: ["represented_model"], staff: ["verification_reviewer", "content_moderator"] });
    const model = await makeModel(both);
    const { id } = await call<{ id: string }>(both, "POST", "/models/me/campaigns", { title: "Synthetic campaign", brandName: "Synthetic Brand", category: "fashion", year: 2025, permissionConfirmed: true, files: [await upload(both, "campaign")] });
    expect((await campaignQueue(db))[0]).toMatchObject({ brand: "Synthetic Brand", claimsPermission: true, fileName: "synthetic.pdf" });
    const confirm = (by: string) => outcome(call(by, "POST", `/admin/campaigns/${id}/decide`, { approve: true }));
    expect(await confirm(both)).toBe("conflict_of_interest");
    expect((await campaignQueue(db))).toHaveLength(1);
    expect(await confirm(await makeUser({ staff: ["verification_reviewer"] }))).toBe("ok");

    const report = { subjectType: "model", subjectId: model.id, category: "fake", body: "Synthetic report text." };
    const about = await call<{ id: string }>(member, "POST", "/abuse-reports", report), sent = await call<{ id: string }>(both, "POST", "/abuse-reports", { ...report, subjectType: "agency", subjectId: (await makeAgency("mother")).id });
    const close = (by: string, reportId: string) => outcome(call(by, "POST", `/admin/abuse-reports/${reportId}/close`, { resolution: reason }));
    expect(await close(both, about.id)).toBe("conflict_of_interest");
    expect(await close(both, sent.id)).toBe("conflict_of_interest");
    expect((await abuseQueue(db, { status: "open", page: 1 })).total).toBe(2);
    expect(await close(await makeUser({ staff: ["content_moderator"] }), about.id)).toBe("ok");
    expect((await abuseQueue(db, { status: "closed", page: 1 })).total).toBe(1);
  });

  test("a guardian cannot verify the young member's relationship", async () => {
    const guardian = await makeUser({ staff: ["verification_reviewer"] });
    await db.insert(schema.guardianRelationships).values({ minorUserId: member, guardianUserId: guardian, guardianName: "Synthetic", guardianEmail: "g@example.test", relationship: "Mother", status: "verified" });
    const [row] = await db.insert(schema.professionalRelationships).values({ userId: member, role: "represented_model", targetAgencyId: (await makeAgency("mother")).id, kind: "booking", startedOn: "2026-01-01", description: "Synthetic" }).returning();
    const verify = (by: string) => outcome(call(by, "POST", `/admin/relationships/${row!.id}/decide`, { status: "verified" }));
    expect(await verify(guardian)).toBe("conflict_of_interest");
    expect(await verify(admin)).toBe("ok");
  });

  test("the case queue names the review and its subject", async () => {
    const agency = await makeAgency("mother");
    const [relationship] = await db.insert(schema.professionalRelationships).values({ userId: member, role: "represented_model", targetAgencyId: agency.id, kind: "booking", startedOn: "2026-01-01", description: "Synthetic", status: "verified" }).returning();
    const [review] = await db.insert(schema.agencyReviews).values({ reviewerId: member, reviewerRole: "represented_model", agencyId: agency.id, relationshipId: relationship!.id, title: "Synthetic title", body: "Synthetic", status: "disputed" }).returning();
    await db.insert(schema.reviewDisputes).values({ agencyReviewId: review!.id, openedBy: admin, reason: "other", statement: "Synthetic" });
    expect((await caseQueue(db)).disputes[0]).toMatchObject({ title: "Synthetic title", target: agency.name });
    expect(await db.select().from(schema.reviewDisputes).where(eq(schema.reviewDisputes.status, "open"))).toHaveLength(1);
  });
});
