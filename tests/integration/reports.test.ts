import { beforeEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { schema } from "@/lib/db";
import { openFile } from "@/lib/domain/files";
import { loadInsights } from "@/lib/domain/insights";
import { loadReport, myTotals, reportForReview, reportHistory, reportQueue, reportVersions } from "@/lib/domain/reports";
import { loadSettings } from "@/lib/domain/settings";
import { actorFor, call, db, makeAgency, makeModel, makeUser, outcome, reset, setSetting, upload } from "./setup";

const report = {
  intent: "submit", reference: "SYN-BOOKING-1", category: "runway", country: "IT", city: "Milan", startsOn: "2026-02-01", endsOn: "2026-02-03", currency: "EUR",
  grossAmount: "4200.00", invoiceStatus: "partly_paid", invoicedAmount: "4200.00", invoicedOn: "2026-02-10", dueOn: "2026-04-10", receivedAmount: "2100.00", receivedOn: "2026-03-01",
  deductions: [
    { category: "agency_commission", amount: "840.00", responsibleParty: "Sample Agency" },
    { category: "transport", amount: "45.50", responsibleParty: "Sample Agency", note: "Synthetic airport transfer" },
  ],
  outstandingAmount: "2100.00", netAmount: "3314.50",
};
const { intent: _intent, ...withoutIntent } = report;
const amendment = { ...withoutIntent, reason: "Synthetic correction of the amounts." };

let model: string, verifier: string;
beforeEach(async () => {
  await reset();
  model = await makeUser({ roles: ["represented_model"], name: "Synthetic Member" });
  verifier = await makeUser({ staff: ["verification_reviewer"] });
});

const create = (change: object = {}, by = model) => call<{ id: string; status: string }>(by, "POST", "/reports", { ...report, ...change });
const refused = (change: object) => outcome(create(change));
const row = async (id: string) => (await db.select().from(schema.financialReports).where(eq(schema.financialReports.id, id)))[0]!;
const staff = (id: string, action: "start" | "verify" | "reject", by = verifier, body: object = action === "reject" ? { reason: "Synthetic reason for rejecting." } : {}) => call(by, "POST", `/admin/reports/${id}/${action}`, body);
async function decided(action: "verify" | "reject", change: object = {}, by = model) {
  const { id } = await create(change, by);
  await staff(id, "start");
  await staff(id, action);
  return id;
}

describe("arithmetic", () => {
  test("a correct report is stored exactly, with booking, deductions and payment in step", async () => {
    const agency = await makeAgency("mother");
    const { id, status } = await create({ agencyId: agency.id });
    expect(status).toBe("submitted");
    expect(await row(id)).toMatchObject({ grossAmount: "4200.000", outstandingAmount: "2100.000", deductionsAmount: "885.500", netAmount: "3314.500", version: 1, userId: model });
    expect(await db.select().from(schema.bookingRecords)).toMatchObject([{ reference: "SYN-BOOKING-1", agencyId: agency.id, city: "Milan" }]);
    expect(await db.$count(schema.financialReportItems)).toBe(2);
    expect(await db.select().from(schema.financialTransactions)).toMatchObject([{ amount: "2100.000", receivedOn: "2026-03-01" }]);
    expect((await reportVersions(db, id))[0]).toMatchObject({ version: 1, reason: null, data: { grossAmount: "4200.00", netAmount: "3314.50", agencyName: agency.name } });
  });

  test("stated outstanding and net have to match the calculation to the last decimal", async () => {
    expect(await refused({ outstandingAmount: "2100.01" })).toBe("invalid:outstandingAmount=outstanding_mismatch");
    expect(await refused({ netAmount: "3314.49" })).toBe("invalid:netAmount=net_mismatch");
    // Gross, invoiced and received are not interchangeable with net.
    expect(await refused({ netAmount: "4200.00" })).toBe("invalid:netAmount=net_mismatch");
    expect(await refused({ outstandingAmount: undefined })).toBe("invalid:outstandingAmount=required");
    expect(await refused({ netAmount: undefined })).toBe("invalid:netAmount=required");
    expect(await db.$count(schema.financialReports)).toBe(0);
    expect(await db.$count(schema.bookingRecords)).toBe(0);
  });

  test("amounts are text with the decimals of the currency", async () => {
    expect(await refused({ grossAmount: 4200 })).toBe("invalid:grossAmount=bad_amount");
    expect(await refused({ grossAmount: "-4200" })).toContain("grossAmount=bad_amount");
    expect(await refused({ grossAmount: "0" })).toContain("grossAmount=bad_amount");
    expect(await refused({ grossAmount: "4200.001" })).toContain("grossAmount=bad_precision");
    expect(await refused({ currency: "eur" })).toBe("invalid:currency=bad_currency");
    expect(await refused({ currency: "XXX" })).toBe("invalid:currency=bad_currency");
    expect(await refused({ currency: "JPY", outstandingAmount: "2100", deductions: [], netAmount: "4200", grossAmount: "4200.5" })).toContain("grossAmount=bad_precision");
    const kuwait = await create({ currency: "KWD", grossAmount: "10.125", invoiceStatus: "not_invoiced", invoicedAmount: undefined, invoicedOn: undefined, receivedAmount: undefined, receivedOn: undefined, deductions: [{ category: "other", amount: "0.005", responsibleParty: "Sample" }], outstandingAmount: "0", netAmount: "10.12" });
    expect((await loadReport(db, kuwait.id))!.data).toMatchObject({ currency: "KWD", grossAmount: "10.125", netAmount: "10.120" });
  });

  test("amounts and statuses that contradict each other", async () => {
    expect(await refused({ receivedAmount: "4200.01" })).toBe("invalid:receivedAmount=received_above_invoiced");
    expect(await refused({ deductions: [{ category: "other", amount: "4200.01", responsibleParty: "Sample" }] })).toBe("invalid:deductions=deductions_above_gross");
    expect(await refused({ receivedOn: undefined })).toBe("invalid:receivedOn=received_date_required");
    expect(await refused({ invoicedOn: undefined })).toBe("invalid:invoicedOn=invoice_details");
    expect(await refused({ invoicedAmount: undefined, receivedAmount: undefined, receivedOn: undefined })).toContain("invoicedAmount=invoice_details");
    for (const change of [
      { invoiceStatus: "not_invoiced" }, { invoiceStatus: "invoiced" }, { invoiceStatus: "paid" },
      { receivedAmount: "4200.00" }, { receivedAmount: undefined, receivedOn: undefined },
    ]) expect(await refused(change)).toBe("invalid:invoiceStatus=invoice_status_mismatch");
    expect(await refused({ invoiceStatus: "paid", receivedAmount: "4200.00", outstandingAmount: "0" })).toBe("ok");
    expect(await refused({ invoiceStatus: "invoiced", receivedAmount: undefined, receivedOn: undefined, outstandingAmount: "4200" })).toBe("ok");
  });

  test("dates, places, agency and deduction rows", async () => {
    expect(await refused({ endsOn: "2026-01-31" })).toBe("invalid:endsOn=date_order");
    expect(await refused({ receivedOn: "2999-01-01" })).toBe("invalid:receivedOn=date_in_future");
    expect(await refused({ country: "XX" })).toBe("invalid:country=bad_country");
    expect(await refused({ category: "lifestyle" })).toBe("invalid:category=bad_choice");
    const hidden = await makeAgency("local");
    await db.update(schema.agencyProfiles).set({ listed: false }).where(eq(schema.agencyProfiles.id, hidden.id));
    expect(await refused({ agencyId: hidden.id })).toBe("invalid:agencyId=not_found");
    expect(await refused({ deductions: [{ category: "gifts", amount: "0" }, {}] })).toBe("invalid:deductions.0.amount=bad_amount,deductions.0.category=bad_choice,deductions.0.responsibleParty=required");
  });
});

describe("drafts", () => {
  const draft = { intent: "draft", reference: "SYN-DRAFT", category: "editorial", country: "FR", city: "Paris", startsOn: "2026-05-01", endsOn: "2026-05-01", currency: "EUR" };
  test("can have gaps, can be changed, and are sent only when complete", async () => {
    const { id, status } = await call<{ id: string; status: string }>(model, "POST", "/reports", draft);
    expect(status).toBe("draft");
    expect(await reportVersions(db, id)).toEqual([]);
    expect(await outcome(call(model, "PATCH", `/reports/${id}`, { ...draft, intent: "submit" }))).toContain("grossAmount=required");
    expect(await outcome(call(model, "PATCH", `/reports/${id}`, { ...draft, grossAmount: "100", deductions: [{ category: "other", amount: "40", responsibleParty: "" }] }))).toBe("ok");
    // Calculated by the server even if nothing was stated.
    expect(await row(id)).toMatchObject({ netAmount: "60.000", deductionsAmount: "40.000", status: "draft" });
    await call(model, "PATCH", `/reports/${id}`, report);
    expect(await row(id)).toMatchObject({ status: "submitted", version: 1, netAmount: "3314.500" });
    expect(await db.$count(schema.financialReportItems)).toBe(2);
    expect(await db.$count(schema.bookingRecords)).toBe(1);
    expect(await outcome(call(model, "PATCH", `/reports/${id}`, report))).toBe("wrong_state");
  });
  test("staff never see them", async () => {
    const { id } = await call<{ id: string }>(model, "POST", "/reports", draft);
    expect(await reportForReview(db, await actorFor(verifier), id)).toBeNull();
    expect(await outcome(staff(id, "start"))).toBe("not_found");
    expect((await reportQueue(db, { page: 1 })).total).toBe(0);
    expect((await reportQueue(db, { status: "draft", page: 1 })).total).toBe(0);
  });
});

describe("who can do what", () => {
  test("capability for each account type", async () => {
    for (const role of ["freelance_model", "photographer", "brand_client"] as const) expect(await outcome(create({}, await makeUser({ roles: [role] })))).toBe("role_not_allowed");
    for (const role of ["mother_agency", "local_agency"] as const) {
      const user = await makeUser({ roles: [role] });
      expect(await outcome(create({}, user))).toBe("not_configured");
      await setSetting(`entitlements.${role}.reports`, true);
      expect(await outcome(create({}, user))).toBe("ok");
    }
    expect(await outcome(create({}, await makeUser({ roles: ["represented_model"], paid: false })))).toBe("membership_inactive");
    expect(await outcome(create({}, await makeUser()))).toBe("not_approved");
    expect(await outcome(create({}, verifier))).toBe("not_approved");
    expect(await outcome(call(null, "POST", "/reports", report))).toBe("not_signed_in");
  });

  test("another member cannot read, change, amend or dispute a report", async () => {
    const id = await decided("reject");
    const stranger = await makeUser({ roles: ["represented_model"] });
    expect(await outcome(call(stranger, "GET", `/reports/${id}`))).toBe("not_found");
    expect(await outcome(call(stranger, "PATCH", `/reports/${id}`, report))).toBe("not_found");
    expect(await outcome(call(stranger, "POST", `/reports/${id}/amend`, amendment))).toBe("not_found");
    expect(await outcome(call(stranger, "POST", `/reports/${id}/dispute`, { statement: "Synthetic statement from a stranger." }))).toBe("not_found");
    expect(await call(stranger, "GET", "/reports")).toMatchObject({ total: 0, rows: [], totals: [] });
    expect(await call(model, "GET", `/reports/${id}`)).toMatchObject({ status: "rejected", netAmount: "3314.50", versions: [{ version: 1 }] });
    // A reviewer has no back door through the member's own address either.
    expect(await outcome(call(verifier, "GET", `/reports/${id}`))).toBe("not_found");
  });

  test("the agency in a report learns nothing about it", async () => {
    const owner = await makeUser({ roles: ["mother_agency"] });
    const agency = await makeAgency("mother", owner);
    const { id } = await create({ agencyId: agency.id });
    expect(await outcome(call(owner, "GET", `/reports/${id}`))).toBe("not_found");
    expect(await call(owner, "GET", "/reports")).toMatchObject({ total: 0 });
  });

  test("only verification reviewers and super administrators, with two-factor sign-in", async () => {
    const { id } = await create();
    for (const role of ["membership_reviewer", "content_moderator", "case_reviewer", "billing_admin"] as const) expect(await outcome(staff(id, "start", await makeUser({ staff: [role] })))).toBe("staff_only");
    expect(await outcome(staff(id, "start", model))).toBe("staff_only");
    await db.update(schema.users).set({ twoFactorEnabled: false }).where(eq(schema.users.id, verifier));
    expect(await outcome(staff(id, "start"))).toBe("two_factor_required");
    expect(await outcome(staff(id, "start", await makeUser({ staff: ["super_admin"] })))).toBe("ok");
  });

  test("evidence is private to the member and the reports reviewers, and must be the member's own", async () => {
    const file = await upload(model, "financial");
    const stranger = await makeUser({ roles: ["represented_model"] });
    expect(await outcome(create({ files: [file] }, stranger))).toBe("invalid:files=bad_file");
    expect(await refused({ files: [await upload(model, "relationship")] })).toBe("invalid:files=bad_file");
    await create({ files: [file] });
    expect(await outcome(openFile(db, await actorFor(stranger), file))).toBe("not_found");
    expect(await outcome(openFile(db, await actorFor(await makeUser({ staff: ["billing_admin"] })), file))).toBe("not_found");
    expect(await outcome(openFile(db, await actorFor(verifier), file))).toBe("ok");
    // Attached evidence cannot be deleted from under the reviewer.
    expect(await outcome(call(model, "DELETE", `/files/${file}`))).toBe("wrong_state");
  });
});

describe("review by staff", () => {
  test("start, then verify or reject with a reason, once", async () => {
    const { id } = await create();
    expect(await outcome(staff(id, "verify"))).toBe("wrong_state");
    await staff(id, "start");
    expect(await outcome(call(model, "PATCH", `/reports/${id}`, report))).toBe("wrong_state");
    expect(await outcome(staff(id, "reject", verifier, {}))).toBe("invalid:reason=required");
    expect(await outcome(staff(id, "reject", verifier, { reason: "No" }))).toBe("invalid:reason=too_short");
    await staff(id, "verify");
    expect(await row(id)).toMatchObject({ status: "verified", decidedBy: verifier });
    expect(await outcome(staff(id, "reject"))).toBe("wrong_state");
    const notices = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, model));
    expect(notices.map((item) => item.type)).toEqual(["report_verified"]);
    expect((await reportHistory(db, id, "member")).map((item) => item.action)).toEqual(["report.submit", "report.start", "report.verify"]);
  });

  test("conflict of interest: the member, their agency, their guardian", async () => {
    const own = await makeUser({ roles: ["represented_model"], staff: ["verification_reviewer"] });
    const mine = await create({}, own);
    expect(await outcome(staff(mine.id, "start", own))).toBe("conflict_of_interest");

    const representative = await makeUser({ staff: ["verification_reviewer"] });
    const agency = await makeAgency("local", representative);
    const { id } = await create({ agencyId: agency.id });
    for (const action of ["start", "verify", "reject"] as const) expect(await outcome(staff(id, action, representative))).toBe("conflict_of_interest");
    // They are not shown the contents either.
    expect(await reportForReview(db, await actorFor(representative), id)).toEqual({ involved: true });

    const guardian = await makeUser({ staff: ["verification_reviewer"] });
    await db.insert(schema.guardianRelationships).values({ minorUserId: model, guardianUserId: guardian, guardianName: "Synthetic", guardianEmail: "g@example.test", relationship: "Mother", status: "verified" });
    expect(await outcome(staff((await create()).id, "start", guardian))).toBe("conflict_of_interest");
    expect(await outcome(staff(id, "start"))).toBe("ok");
  });

  test("no amounts or statements in the audit log or notifications", async () => {
    const id = await decided("reject");
    await call(model, "POST", `/reports/${id}/dispute`, { statement: "Synthetic statement mentioning 4200.00 as the amount." });
    await call(model, "POST", `/reports/${id}/amend`, { ...amendment, reason: "Synthetic reason mentioning 4200.00." });
    const written = JSON.stringify([await db.select().from(schema.auditLogs), await db.select().from(schema.notifications)]);
    expect(written).not.toMatch(/4200|3314|SYN-BOOKING|statement mentioning/);
  });
});

describe("amendments and disputes", () => {
  test("amending a verified report keeps the old version and goes back to review", async () => {
    const first = await upload(model, "financial"), second = await upload(model, "financial");
    const id = await decided("verify", { files: [first] });
    expect(await outcome(call(model, "PATCH", `/reports/${id}`, report))).toBe("wrong_state");
    expect(await outcome(call(model, "POST", `/reports/${id}/amend`, { ...amendment, reason: undefined }))).toBe("invalid:reason=required");
    await call(model, "POST", `/reports/${id}/amend`, { ...amendment, grossAmount: "5000.00", netAmount: "4114.50", city: "Rome", files: [second] });
    expect(await row(id)).toMatchObject({ status: "amended", version: 2, grossAmount: "5000.000", netAmount: "4114.500" });
    const versions = await reportVersions(db, id);
    expect(versions.map((item) => [item.version, item.data.grossAmount, item.data.city, item.reason])).toEqual([[2, "5000.00", "Rome", amendment.reason], [1, "4200.00", "Milan", null]]);
    // Evidence a reviewer relied on stays.
    expect(versions[0]!.data.evidence.sort()).toEqual([first, second].sort());
    expect(await db.$count(schema.bookingRecords)).toBe(1);
    expect(await db.$count(schema.financialTransactions)).toBe(1);
    await staff(id, "start");
    await staff(id, "verify");
    expect((await row(id)).version).toBe(2);
  });

  test("versions cannot be rewritten or deleted, even directly in the database", async () => {
    const { id } = await create();
    const failure = async (run: PromiseLike<unknown>) => { try { await run; return "accepted"; } catch (error) { return (error as { cause?: { message?: string } }).cause?.message; } };
    expect(await failure(db.update(schema.financialReportVersions).set({ reason: "changed" }).where(eq(schema.financialReportVersions.reportId, id)))).toContain("append-only");
    expect(await failure(db.execute(sql`delete from financial_report_versions`))).toContain("append-only");
  });

  test("a failed amendment changes nothing", async () => {
    const id = await decided("verify");
    expect(await outcome(call(model, "POST", `/reports/${id}/amend`, { ...amendment, agencyId: crypto.randomUUID() }))).toBe("invalid:agencyId=not_found");
    expect(await outcome(call(model, "POST", `/reports/${id}/amend`, { ...amendment, netAmount: "1" }))).toBe("invalid:netAmount=net_mismatch");
    expect(await row(id)).toMatchObject({ status: "verified", version: 1 });
    expect(await db.$count(schema.financialReportItems)).toBe(2);
  });

  test("a rejection can be disputed with a statement, and is then decided again", async () => {
    const id = await decided("reject");
    expect(await outcome(call(model, "POST", `/reports/${id}/dispute`, { statement: "Too short" }))).toBe("invalid:statement=too_short");
    await call(model, "POST", `/reports/${id}/dispute`, { statement: "Synthetic statement about the evidence." });
    expect(await row(id)).toMatchObject({ status: "disputed", disputeStatement: "Synthetic statement about the evidence.", version: 1 });
    expect(await outcome(call(model, "POST", `/reports/${id}/dispute`, { statement: "Synthetic second statement, too early." }))).toBe("wrong_state");
    expect((await reportQueue(db, { status: "waiting", page: 1 })).rows.map((item) => item.id)).toEqual([id]);
    await staff(id, "start");
    await staff(id, "reject");
    await call(model, "POST", `/reports/${id}/dispute`, { statement: "Synthetic second statement." });
    expect((await row(id)).disputeStatement).toBe("Synthetic statement about the evidence.\n\nSynthetic second statement.");
    // Amending instead closes the dispute. The statement and the reason stay with the new version.
    await call(model, "POST", `/reports/${id}/amend`, amendment);
    expect(await row(id)).toMatchObject({ status: "amended", version: 2, disputeStatement: null, reason: null });
    expect((await reportVersions(db, id))[0]!.previous).toMatchObject({ status: "disputed", reason: "Synthetic reason for rejecting.", disputeStatement: expect.stringContaining("second statement") });
  });

  test("only a rejected report can be disputed, only a decided one amended", async () => {
    const { id } = await create();
    expect(await outcome(call(model, "POST", `/reports/${id}/amend`, amendment))).toBe("wrong_state");
    expect(await outcome(call(model, "POST", `/reports/${id}/dispute`, { statement: "Synthetic statement about the evidence." }))).toBe("wrong_state");
    expect(await outcome(call(model, "POST", `/reports/${await decided("verify")}/dispute`, { statement: "Synthetic statement about the evidence." }))).toBe("wrong_state");
  });
});

describe("totals", () => {
  test("per currency, exact, without drafts", async () => {
    await create();
    await create({ grossAmount: "0.10", invoiceStatus: "not_invoiced", invoicedAmount: undefined, invoicedOn: undefined, receivedAmount: undefined, receivedOn: undefined, deductions: [], outstandingAmount: "0", netAmount: "0.10" });
    await create({ currency: "USD" });
    await create({ intent: "draft", grossAmount: "9999" });
    expect(await myTotals(db, model)).toEqual([
      { currency: "EUR", reports: 2, grossAmount: "4200.100", invoicedAmount: "4200.000", receivedAmount: "2100.000", outstandingAmount: "2100.000", netAmount: "3314.600" },
      { currency: "USD", reports: 1, grossAmount: "4200.000", invoicedAmount: "4200.000", receivedAmount: "2100.000", outstandingAmount: "2100.000", netAmount: "3314.500" },
    ]);
  });
});

describe("members under 18", () => {
  async function minor(consents: string[]) {
    const user = await makeUser({ roles: ["represented_model"] }), guardian = await makeUser();
    await makeModel(user, `${new Date().getFullYear() - 16}-01-01`);
    const [relationship] = await db.insert(schema.guardianRelationships).values({ minorUserId: user, guardianUserId: guardian, guardianName: "Synthetic", guardianEmail: "g@example.test", relationship: "Mother", status: "verified" }).returning();
    for (const type of consents) await db.insert(schema.guardianConsents).values({ guardianRelationshipId: relationship!.id, type: type as "reviews", granted: true, recordedBy: guardian });
    return { user, guardian };
  }
  async function answer(guardian: string, approve: boolean, note?: string) {
    const [item] = await db.select().from(schema.guardianApprovals).where(eq(schema.guardianApprovals.status, "pending"));
    return call(guardian, "POST", `/guardian/approvals/${item!.id}/decide`, { approve, note });
  }

  test("needs this consent, waits for approval, and staff see it only afterwards", async () => {
    const without = await minor(["reviews"]);
    expect(await outcome(create({}, without.user))).toBe("guardian_required");
    // A draft is private, so it needs no approval yet.
    expect(await outcome(create({ intent: "draft" }, without.user))).toBe("ok");

    const { user, guardian } = await minor(["financial_reports"]);
    const file = await upload(user, "financial");
    const { id, status } = await create({ files: [file] }, user);
    expect(status).toBe("awaiting_guardian");
    expect(await outcome(staff(id, "start"))).toBe("not_found");
    expect(await reportForReview(db, await actorFor(verifier), id)).toBeNull();
    expect(await outcome(call(user, "PATCH", `/reports/${id}`, report))).toBe("wrong_state");
    expect(await outcome(answer(user, true))).toBe("not_found");
    // The guardian can open the evidence before deciding.
    expect(await outcome(openFile(db, await actorFor(guardian), file))).toBe("ok");
    await answer(guardian, true);
    expect((await row(id)).status).toBe("submitted");
    await staff(id, "start");
    await staff(id, "verify");
    const notices = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, guardian));
    expect(notices.map((item) => [item.type, item.href])).toContainEqual(["report_verified", "/app/guardian"]);
  });

  test("declined: back to draft, wrong files can be removed, and the next submission is a new version", async () => {
    const { user, guardian } = await minor(["financial_reports"]);
    const wrong = await upload(user, "financial");
    const { id } = await create({ files: [wrong] }, user);
    await answer(guardian, false, "Synthetic note: wrong file.");
    expect(await row(id)).toMatchObject({ status: "draft", reason: "Synthetic note: wrong file." });
    await call(user, "PATCH", `/reports/${id}`, { ...report, files: [] });
    expect(await row(id)).toMatchObject({ status: "awaiting_guardian", version: 2, reason: null });
    expect((await loadReport(db, id))!.data.evidence).toEqual([]);
    expect(await outcome(call(user, "DELETE", `/files/${wrong}`))).toBe("ok");
  });

  test("amendments and disputes also wait for the guardian, and a declined amendment still needs a reason", async () => {
    const { user, guardian } = await minor(["financial_reports"]);
    const { id } = await create({}, user);
    await answer(guardian, true);
    await staff(id, "start");
    await staff(id, "reject");
    await call(user, "POST", `/reports/${id}/dispute`, { statement: "Synthetic statement by a young member." });
    expect((await row(id)).status).toBe("awaiting_guardian");
    await answer(guardian, true);
    expect(await row(id)).toMatchObject({ status: "submitted", disputeStatement: "Synthetic statement by a young member." });
    await staff(id, "start");
    await staff(id, "verify");
    await call(user, "POST", `/reports/${id}/amend`, amendment);
    expect(await row(id)).toMatchObject({ status: "awaiting_guardian", version: 2 });
    await answer(guardian, false, "Synthetic private note.");
    expect(await outcome(call(user, "PATCH", `/reports/${id}`, report))).toBe("invalid:reason=required");
    await call(user, "PATCH", `/reports/${id}`, { ...report, reason: "Synthetic corrected reason." });
    expect((await reportVersions(db, id)).map((item) => item.version)).toEqual([3, 2, 1]);
    // The guardian's note is for the young member, not for staff.
    expect(JSON.stringify(await reportHistory(db, id, "staff"))).not.toContain("private note");
    expect(JSON.stringify(await reportHistory(db, id, "member"))).toContain("private note");
  });
});

describe("industry insights", () => {
  const insights = (by: string, user = model) => call<Awaited<ReturnType<typeof loadInsights>>>(user, "GET", "/insights", { by });
  async function fill(count: number, change: (index: number) => object = () => ({})) {
    const agencies = [await makeAgency("local"), await makeAgency("local")];
    const people: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const user = await makeUser({ roles: ["represented_model"] });
      people.push(user);
      await decided("verify", { agencyId: agencies[index % 2]!.id, ...change(index) }, user);
    }
    return people;
  }

  test("closed while the minimum group size is not set, even with plenty of data", async () => {
    await fill(6);
    expect(await insights("country")).toEqual({ state: "closed" });
  });

  test("only for people who hold view_insights", async () => {
    await setSetting("insights.minimum_group", 5);
    for (const role of ["photographer", "brand_client"] as const) expect(await outcome(insights("country", await makeUser({ roles: [role] })))).toBe("role_not_allowed");
    expect(await outcome(insights("country", await makeUser({ roles: ["freelance_model"] })))).toBe("ok");
    expect(await outcome(insights("country", await makeUser({ roles: ["freelance_model"], paid: false })))).toBe("membership_inactive");
    expect(await outcome(insights("country", verifier))).toBe("not_approved");
    expect(await outcome(insights("agency"))).toBe("invalid:by=required");
  });

  test("only verified reports, from enough different members", async () => {
    await setSetting("insights.minimum_group", 5);
    await fill(4);
    const fifth = await makeUser({ roles: ["represented_model"] });
    const { id } = await create({ agencyId: (await makeAgency("local")).id }, fifth);
    expect(await insights("country")).toMatchObject({ state: "open", groups: [] });
    await staff(id, "start");
    expect(await insights("country")).toMatchObject({ groups: [] });
    await staff(id, "verify");
    // 840 of 4200 is 20 percent. Transport is not commission.
    expect(await insights("country")).toMatchObject({ groups: [{ country: "IT", currency: "EUR", commissionRate: 20, sharePaid: 50, daysToPayment: null, membersAtLeast: 5 }] });
    expect(await insights("city")).toMatchObject({ groups: [{ city: "Milan" }] });
    expect(await insights("category")).toMatchObject({ groups: [{ category: "runway" }] });
    // As soon as one is amended it stops counting until it is checked again.
    await call(fifth, "POST", `/reports/${id}/amend`, amendment);
    expect(await insights("country")).toMatchObject({ groups: [] });
  });

  test("nothing in the answer points to a person, an agency or a single transaction", async () => {
    await setSetting("insights.minimum_group", 5);
    const people = await fill(5);
    await fill(2, () => ({ country: "FR", city: "Paris" }));
    const settings = await loadSettings(db);
    const text = JSON.stringify(await loadInsights(db, settings, "city"));
    for (const secret of [...people, "Sample Agency", "SYN-BOOKING", "4200", "2100", "3314", "2026-", "Paris", "FR"]) expect(text).not.toContain(secret);
  });
});
