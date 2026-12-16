import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNull, max, ne, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import Decimal from "decimal.js";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import * as f from "@/lib/api/fields";
import type { Database, Db, Transaction } from "@/lib/db";
import {
  agencyProfiles, agencyRepresentatives, auditLogs, bookingRecords, files, financialEvidence, financialReportItems, financialReports, financialReportVersions, financialTransactions, guardianRelationships, users,
} from "@/lib/db/schema";
import { authorize, type Actor } from "@/lib/permissions/check";
import { audit } from "./audit";
import { DEDUCTION_CATEGORIES, INVOICE_STATUSES, JOB_CATEGORIES, type DeductionCategory, type InvoiceStatus, type JobCategory, type ReportStatus } from "./constants";
import { today } from "./dates";
import { DomainError, invalidField, type ErrorCode } from "./errors";
import { ownFiles } from "./files";
import { askGuardian, needsGuardian } from "./guardians";
import { amountProblem, isCurrency, plainAmount, reportTotals } from "./money";
import { notify } from "./notify";
import type { Settings } from "./settings";

type ReportRow = typeof financialReports.$inferSelect;

/** A decision has been made, so a change is an amendment: new version, reason, new review. */
export const AMENDABLE: readonly ReportStatus[] = ["verified", "rejected", "disputed"];
/** Waiting for a reviewer to start. Drafts and reports waiting for a guardian have not been sent to us. */
export const WAITING: readonly ReportStatus[] = ["submitted", "amended", "disputed"];
const NOT_SENT: readonly ReportStatus[] = ["draft", "awaiting_guardian"];
export const QUEUE_STATUSES: readonly ReportStatus[] = ["submitted", "amended", "disputed", "under_review", "verified", "rejected"];
export const MAX_DEDUCTIONS = 30;

/** One report in full. Amounts are exact text in the original currency. This is also what a version keeps. */
export interface ReportData {
  reference: string;
  category: JobCategory;
  agencyId: string | null;
  agencyName: string | null;
  country: string;
  city: string;
  startsOn: string;
  endsOn: string;
  currency: string;
  grossAmount: string;
  invoiceStatus: InvoiceStatus;
  invoicedAmount: string;
  invoicedOn: string | null;
  dueOn: string | null;
  receivedAmount: string;
  receivedOn: string | null;
  outstandingAmount: string;
  deductions: Array<{ category: DeductionCategory; amount: string; responsibleParty: string; note: string | null }>;
  deductionsAmount: string;
  netAmount: string;
  /** Only ids: a file name can be personal, and versions can never be changed. */
  evidence: string[];
}
/** What a new version replaced, so an earlier decision or statement is never lost. */
interface Snapshot extends ReportData {
  previous?: { status: ReportStatus; reason: string | null; disputeStatement: string | null };
}

// --- Input and arithmetic ----------------------------------------------------

/** Text only: a JSON number may already have been rounded before it reaches us. */
const amount = z.string({ error: f.code("bad_amount") }).trim().max(20, f.code("bad_amount")).optional().transform((value) => value || null);
const row = z.object({ category: z.string().max(40).optional(), amount: z.string().trim().max(20).optional(), responsibleParty: z.string().trim().max(120).optional(), note: z.string().trim().max(500).optional() });
const fields = {
  reference: f.text(80), category: f.choice(JOB_CATEGORIES), agencyId: z.uuid(f.code("not_found")).nullish().transform((value) => value ?? null),
  country: f.country, city: f.text(80), startsOn: f.isoDate, endsOn: f.isoDate,
  currency: z.string({ error: f.code("bad_currency") }).refine(isCurrency, f.code("bad_currency")), grossAmount: amount,
  invoiceStatus: f.choice(INVOICE_STATUSES).optional(), invoicedAmount: amount, invoicedOn: f.optionalDate, dueOn: f.optionalDate, receivedAmount: amount, receivedOn: f.optionalDate,
  deductions: z.array(row, { error: f.code("required") }).max(MAX_DEDUCTIONS, f.code("too_long")).default([]),
  outstandingAmount: amount, netAmount: amount, files: f.files.default([]),
};
const saveInput = z.object({ ...fields, intent: z.enum(["draft", "submit"]), reason: f.optionalText(1000) });
const amendInput = z.object({ ...fields, reason: f.text(1000, 10) });
type Values = z.output<z.ZodObject<typeof fields>>;

/**
 * The arithmetic. Outstanding, deductions and net are always calculated here.
 * On submission the member also states outstanding and net, and a difference is
 * refused, because it means they saw other figures than the ones we would keep.
 * A draft may have gaps, but never amounts that contradict each other.
 */
export function checkReport(values: Values, submit: boolean) {
  const problems: Record<string, ErrorCode> = {};
  const { currency } = values;
  const read = (name: string, value: string | null | undefined): Decimal => {
    const problem = value ? amountProblem(value, currency) : null;
    if (problem) problems[name] = problem;
    return value && !problem ? new Decimal(value) : new Decimal(0);
  };
  if (values.endsOn < values.startsOn) problems.endsOn = "date_order";

  const gross = read("grossAmount", values.grossAmount);
  const invoiced = read("invoicedAmount", values.invoicedAmount);
  const received = read("receivedAmount", values.receivedAmount);
  const deductions = values.deductions.flatMap((item, index) => {
    if (!item.category && !item.amount && !item.responsibleParty && !item.note) return [];
    const at = (name: string) => `deductions.${index}.${name}`;
    const value = read(at("amount"), item.amount);
    if (!item.amount) problems[at("amount")] = "required";
    else if (value.isZero()) problems[at("amount")] ??= "bad_amount";
    if (!(DEDUCTION_CATEGORIES as readonly string[]).includes(item.category ?? "")) problems[at("category")] = item.category ? "bad_choice" : "required";
    if (submit && !item.responsibleParty) problems[at("responsibleParty")] = "required";
    return [{ category: item.category as DeductionCategory, amount: value, responsibleParty: item.responsibleParty ?? "", note: item.note || null }];
  });
  const totals = reportTotals({ gross, invoiced, received, deductions: deductions.map((item) => item.amount) });
  const status = values.invoiceStatus ?? "not_invoiced";

  if (values.invoicedOn && values.invoicedOn > today()) problems.invoicedOn = "date_in_future";
  if (values.receivedOn && values.receivedOn > today()) problems.receivedOn = "date_in_future";
  if (submit) {
    if (!values.grossAmount) problems.grossAmount = "required";
    else if (gross.isZero()) problems.grossAmount ??= "bad_amount";
    if (!values.invoiceStatus) problems.invoiceStatus = "required";
    if (status === "not_invoiced") {
      if (!invoiced.isZero() || !received.isZero() || values.invoicedOn || values.receivedOn) problems.invoiceStatus ??= "invoice_status_mismatch";
    } else {
      if (invoiced.isZero()) problems.invoicedAmount ??= "invoice_details";
      if (!values.invoicedOn) problems.invoicedOn ??= "invoice_details";
      const fits = status === "invoiced" ? received.isZero() : status === "paid" ? received.eq(invoiced) : received.gt(0) && received.lt(invoiced);
      if (!fits && !problems.invoicedAmount && !problems.receivedAmount && !received.gt(invoiced)) problems.invoiceStatus ??= "invoice_status_mismatch";
      if (received.gt(0) && !values.receivedOn) problems.receivedOn ??= "received_date_required";
      if (received.isZero() && values.receivedOn) problems.invoiceStatus ??= "invoice_status_mismatch";
    }
  }
  if (received.gt(invoiced)) problems.receivedAmount ??= "received_above_invoiced";
  if (totals.deductions.gt(gross)) problems.deductions ??= "deductions_above_gross";

  if (submit) {
    const stated = (name: "outstandingAmount" | "netAmount", calculated: Decimal, code: ErrorCode) => {
      const value = read(name, values[name]);
      if (!values[name]) problems[name] = "required";
      // Pointless while the amounts behind the sum still have to be corrected.
      else if (Object.keys(problems).length === 0 && !value.eq(calculated)) problems[name] = code;
    };
    stated("outstandingAmount", totals.outstanding, "outstanding_mismatch");
    stated("netAmount", totals.net, "net_mismatch");
  }
  if (Object.keys(problems).length > 0) throw new DomainError("invalid", problems);

  const text = (value: Decimal) => plainAmount(value, currency);
  return {
    booking: { reference: values.reference, category: values.category, country: values.country, city: values.city, startsOn: values.startsOn, endsOn: values.endsOn },
    report: {
      currency, invoiceStatus: status, grossAmount: text(gross), invoicedAmount: text(invoiced), invoicedOn: values.invoicedOn, dueOn: values.dueOn, receivedAmount: text(received), receivedOn: values.receivedOn,
      outstandingAmount: text(totals.outstanding), deductionsAmount: text(totals.deductions), netAmount: text(totals.net),
    },
    deductions: deductions.map((item) => ({ ...item, amount: text(item.amount) })),
  };
}

// --- Writing -----------------------------------------------------------------

async function lockOwn(tx: Transaction, actor: Actor, id: string): Promise<ReportRow> {
  const [current] = await tx.select().from(financialReports).where(and(eq(financialReports.id, id), eq(financialReports.userId, actor.userId))).for("update").limit(1);
  // The same answer for "does not exist" and "belongs to someone else".
  if (!current) throw new DomainError("not_found");
  return current;
}

async function checkAgency(tx: Transaction, agencyId: string | null, currentAgencyId: string | null) {
  // An agency already on the report may have left the directory since.
  if (!agencyId || agencyId === currentAgencyId) return;
  const [agency] = await tx.select({ id: agencyProfiles.id }).from(agencyProfiles).where(and(eq(agencyProfiles.id, agencyId), eq(agencyProfiles.listed, true))).limit(1);
  if (!agency) throw invalidField("agencyId", "not_found");
}

/**
 * Drafts, submissions and amendments all pass through here. The booking, the
 * report, its deductions, the money received and the evidence change together
 * or not at all. Every submission adds a version that can never be changed.
 */
async function saveReport(db: Database, actor: Actor, settings: Settings, id: string | null, values: Values, mode: "draft" | "submit" | "amend", reason: string | null) {
  authorize(actor, "submit_report", settings);
  const submit = mode !== "draft";
  const checked = checkReport(values, submit);
  const waits = submit && (await needsGuardian(db, actor, "financial_reports"));

  const saved = await db.transaction(async (tx) => {
    const current = id ? await lockOwn(tx, actor, id) : null;
    if (current && !(mode === "amend" ? AMENDABLE.includes(current.status) : current.status === "draft")) throw new DomainError("wrong_state");
    // Once a reviewer has decided on a report, every later submission is an
    // amendment, even if a guardian sent it back to draft in between.
    const decided = current?.decidedAt != null;
    if (submit && decided && !reason) throw invalidField("reason", "required");
    const [oldBooking] = current ? await tx.select().from(bookingRecords).where(eq(bookingRecords.id, current.bookingId)).limit(1) : [];
    await checkAgency(tx, values.agencyId, oldBooking?.agencyId ?? null);
    const evidence = await ownFiles(tx, actor.userId, values.files, "financial");

    const booking = { ...checked.booking, agencyId: values.agencyId };
    const [last] = current ? await tx.select({ version: max(financialReportVersions.version) }).from(financialReportVersions).where(eq(financialReportVersions.reportId, current.id)) : [];
    const version = submit ? (last?.version ?? 0) + 1 : (current?.version ?? 1);
    const status: ReportStatus = !submit ? "draft" : waits ? "awaiting_guardian" : decided ? "amended" : "submitted";
    const state = { ...checked.report, status, version, updatedAt: new Date(), ...(submit ? { submittedAt: new Date(), reason: null, disputeStatement: null } : {}) };

    let reportId: string;
    if (current) {
      reportId = current.id;
      await tx.update(bookingRecords).set(booking).where(eq(bookingRecords.id, current.bookingId));
      await tx.update(financialReports).set(state).where(eq(financialReports.id, current.id));
      await tx.delete(financialReportItems).where(eq(financialReportItems.reportId, current.id));
      await tx.delete(financialTransactions).where(eq(financialTransactions.reportId, current.id));
    } else {
      const [created] = await tx.insert(bookingRecords).values({ ...booking, userId: actor.userId }).returning({ id: bookingRecords.id });
      const [report] = await tx.insert(financialReports).values({ ...state, userId: actor.userId, bookingId: created!.id }).returning({ id: financialReports.id });
      reportId = report!.id;
    }
    if (checked.deductions.length > 0) await tx.insert(financialReportItems).values(checked.deductions.map((item) => ({ ...item, reportId })));
    // In an unfinished draft the date can still be missing. The payment is recorded once both are known.
    if (new Decimal(checked.report.receivedAmount).gt(0) && checked.report.receivedOn) await tx.insert(financialTransactions).values({ reportId, amount: checked.report.receivedAmount, receivedOn: checked.report.receivedOn });

    // Files a reviewer may have relied on stay with the report. Before that, the member can still take them off.
    if (!decided) await tx.delete(financialEvidence).where(eq(financialEvidence.reportId, reportId));
    const kept = new Set((await tx.select({ id: financialEvidence.fileId }).from(financialEvidence).where(eq(financialEvidence.reportId, reportId))).map((item) => item.id));
    const added = evidence.filter((file) => !kept.has(file.id));
    if (added.length > 0) await tx.insert(financialEvidence).values(added.map((file) => ({ reportId, fileId: file.id })));

    if (submit) {
      const { data } = (await loadReport(tx, reportId))!;
      const snapshot: Snapshot = { ...data, ...(decided ? { previous: { status: current!.status, reason: current!.reason, disputeStatement: current!.disputeStatement } } : {}) };
      await tx.insert(financialReportVersions).values({ reportId, version, snapshot: { ...snapshot }, reason: decided ? reason : null, createdBy: actor.userId });
      if (waits) await askGuardian(tx, actor, "financial_report", reportId);
      await audit(tx, { actorId: actor.userId, action: decided ? "report.amend" : "report.submit", entityType: "financial_report", entityId: reportId, details: { version, waits } });
    }
    return { id: reportId, status };
  });
  if (waits) await notify(db, { userId: actor.userId, type: "guardian_approval_needed", href: `/app/reports/${saved.id}` });
  return saved;
}

async function dispute(db: Database, actor: Actor, settings: Settings, id: string, statement: string) {
  authorize(actor, "submit_report", settings);
  // The statement is new content, so for members under 18 the guardian sees it first.
  const waits = await needsGuardian(db, actor, "financial_reports");
  await db.transaction(async (tx) => {
    const current = await lockOwn(tx, actor, id);
    if (current.status !== "rejected") throw new DomainError("wrong_state");
    const full = current.disputeStatement ? `${current.disputeStatement}\n\n${statement}` : statement;
    await tx.update(financialReports).set({ status: waits ? "awaiting_guardian" : "disputed", disputeStatement: full, updatedAt: new Date() }).where(eq(financialReports.id, id));
    if (waits) await askGuardian(tx, actor, "financial_report", id);
    await audit(tx, { actorId: actor.userId, action: "report.dispute", entityType: "financial_report", entityId: id, details: { version: current.version, waits } });
  });
  if (waits) await notify(db, { userId: actor.userId, type: "guardian_approval_needed", href: `/app/reports/${id}` });
}

/** Staff who are the member, their guardian, or part of the agency concerned leave the report to someone else. */
async function isInvolved(db: Db, staff: Actor, memberId: string, agencyId: string | null): Promise<boolean> {
  if (memberId === staff.userId || (agencyId && staff.agencyIds.includes(agencyId))) return true;
  const [guardian] = await db.select({ id: guardianRelationships.id }).from(guardianRelationships).where(and(eq(guardianRelationships.minorUserId, memberId), eq(guardianRelationships.guardianUserId, staff.userId))).limit(1);
  if (guardian) return true;
  if (staff.agencyIds.length === 0) return false;
  const [colleague] = await db.select({ id: agencyRepresentatives.userId }).from(agencyRepresentatives)
    .where(and(eq(agencyRepresentatives.userId, memberId), inArray(agencyRepresentatives.agencyId, staff.agencyIds), isNull(agencyRepresentatives.revokedAt))).limit(1);
  return Boolean(colleague);
}

async function decide(db: Database, staff: Actor, id: string, action: "start" | "verify" | "reject", reason: string | null = null) {
  const report = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(financialReports).where(eq(financialReports.id, id)).for("update").limit(1);
    if (!current || NOT_SENT.includes(current.status)) throw new DomainError("not_found");
    const [booking] = await tx.select({ agencyId: bookingRecords.agencyId }).from(bookingRecords).where(eq(bookingRecords.id, current.bookingId)).limit(1);
    if (await isInvolved(tx, staff, current.userId, booking?.agencyId ?? null)) throw new DomainError("conflict_of_interest");
    if (action === "start" ? !WAITING.includes(current.status) : current.status !== "under_review") throw new DomainError("wrong_state");
    await tx.update(financialReports).set(action === "start"
      ? { status: "under_review", updatedAt: new Date() }
      : { status: action === "verify" ? "verified" : "rejected", reason, decidedBy: staff.userId, decidedAt: new Date(), updatedAt: new Date() }).where(eq(financialReports.id, id));
    await audit(tx, { actorId: staff.userId, asStaff: true, action: `report.${action}`, entityType: "financial_report", entityId: id, reason, details: { version: current.version, from: current.status } });
    return current;
  });
  if (action !== "start") await notify(db, { userId: report.userId, type: action === "verify" ? "report_verified" : "report_rejected", href: `/app/reports/${id}` });
}

// --- Reading -----------------------------------------------------------------

/** No access check. Callers decide who may see it: the member, their guardian, or a reviewer. */
export async function loadReport(db: Db, id: string): Promise<{ report: ReportRow; data: ReportData } | null> {
  const [found] = await db.select({ report: financialReports, booking: bookingRecords, agencyName: agencyProfiles.name }).from(financialReports)
    .innerJoin(bookingRecords, eq(bookingRecords.id, financialReports.bookingId)).leftJoin(agencyProfiles, eq(agencyProfiles.id, bookingRecords.agencyId)).where(eq(financialReports.id, id)).limit(1);
  if (!found) return null;
  const [items, evidence] = await Promise.all([
    db.select().from(financialReportItems).where(eq(financialReportItems.reportId, id)),
    db.select({ id: financialEvidence.fileId }).from(financialEvidence).where(eq(financialEvidence.reportId, id)).orderBy(asc(financialEvidence.createdAt), asc(financialEvidence.id)),
  ]);
  const { report, booking } = found;
  const text = (value: string) => plainAmount(value, report.currency);
  const order = (category: DeductionCategory) => DEDUCTION_CATEGORIES.indexOf(category);
  return {
    report,
    data: {
      reference: booking.reference, category: booking.category, agencyId: booking.agencyId, agencyName: found.agencyName, country: booking.country, city: booking.city, startsOn: booking.startsOn, endsOn: booking.endsOn,
      currency: report.currency, grossAmount: text(report.grossAmount), invoiceStatus: report.invoiceStatus, invoicedAmount: text(report.invoicedAmount), invoicedOn: report.invoicedOn, dueOn: report.dueOn,
      receivedAmount: text(report.receivedAmount), receivedOn: report.receivedOn, outstandingAmount: text(report.outstandingAmount),
      deductions: items.sort((a, b) => order(a.category) - order(b.category) || new Decimal(b.amount).cmp(a.amount)).map((item) => ({ category: item.category, amount: text(item.amount), responsibleParty: item.responsibleParty, note: item.note })),
      deductionsAmount: text(report.deductionsAmount), netAmount: text(report.netAmount), evidence: evidence.map((item) => item.id),
    },
  };
}

/** The member's own report, or "not found" for everyone else. */
export async function ownReport(db: Db, actor: Actor, id: string) {
  const found = await loadReport(db, id);
  if (!found || found.report.userId !== actor.userId) throw new DomainError("not_found");
  return found;
}

export interface ReportVersion {
  version: number;
  data: ReportData;
  previous: NonNullable<Snapshot["previous"]> | null;
  reason: string | null;
  createdAt: Date;
}

/** Newest first. */
export async function reportVersions(db: Db, id: string): Promise<ReportVersion[]> {
  const rows = await db.select().from(financialReportVersions).where(eq(financialReportVersions.reportId, id)).orderBy(desc(financialReportVersions.version));
  return rows.map((item) => {
    const { previous, ...data } = item.snapshot as unknown as Snapshot;
    return { version: item.version, data, previous: previous ?? null, reason: item.reason, createdAt: item.createdAt };
  });
}

/** Files that still exist, in the order given. */
export async function evidenceFiles(db: Db, ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db.select({ id: files.id, name: files.originalName, size: files.size }).from(files).where(and(inArray(files.id, ids), isNull(files.deletedAt)));
  return ids.flatMap((id) => rows.find((file) => file.id === id) ?? []);
}

const HISTORY = ["report.submit", "report.amend", "report.dispute", "report.start", "report.verify", "report.reject", "guardian.approve", "guardian.decline"] as const;
export type HistoryAction = (typeof HISTORY)[number];

/** What happened to the report, oldest first. A guardian's note is between them and the young member. */
export async function reportHistory(db: Db, id: string, viewer: "member" | "staff") {
  const rows = await db.select().from(auditLogs).where(and(eq(auditLogs.entityType, "financial_report"), eq(auditLogs.entityId, id), inArray(auditLogs.action, [...HISTORY]))).orderBy(asc(auditLogs.id));
  return rows.map((item) => ({ id: item.id, action: item.action as HistoryAction, at: item.createdAt, reason: item.asStaff || viewer === "member" ? item.reason : null }));
}

export const REPORTS_PER_PAGE = 20;

export async function myReports(db: Db, userId: string, page = 1) {
  const where = eq(financialReports.userId, userId);
  const [rows, [total]] = await Promise.all([
    db.select({
      id: financialReports.id, status: financialReports.status, version: financialReports.version, currency: financialReports.currency, grossAmount: financialReports.grossAmount, outstandingAmount: financialReports.outstandingAmount, netAmount: financialReports.netAmount,
      reference: bookingRecords.reference, category: bookingRecords.category, city: bookingRecords.city, country: bookingRecords.country, startsOn: bookingRecords.startsOn, endsOn: bookingRecords.endsOn, agencyName: agencyProfiles.name,
    }).from(financialReports).innerJoin(bookingRecords, eq(bookingRecords.id, financialReports.bookingId)).leftJoin(agencyProfiles, eq(agencyProfiles.id, bookingRecords.agencyId))
      .where(where).orderBy(desc(bookingRecords.startsOn), desc(financialReports.createdAt)).limit(REPORTS_PER_PAGE).offset((page - 1) * REPORTS_PER_PAGE),
    db.select({ n: count() }).from(financialReports).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

/** One set of totals per currency. Drafts are left out. Added up by the database in exact decimals. */
export async function myTotals(db: Db, userId: string) {
  const add = (column: AnyPgColumn) => sql<string>`sum(${column})`;
  return db.select({
    currency: financialReports.currency, reports: count(), grossAmount: add(financialReports.grossAmount), invoicedAmount: add(financialReports.invoicedAmount), receivedAmount: add(financialReports.receivedAmount),
    outstandingAmount: add(financialReports.outstandingAmount), netAmount: add(financialReports.netAmount),
  }).from(financialReports).where(and(eq(financialReports.userId, userId), ne(financialReports.status, "draft"))).groupBy(financialReports.currency).orderBy(desc(count()), asc(financialReports.currency));
}

export async function reportQueue(db: Db, filter: { status?: ReportStatus | "waiting"; q?: string; page: number }) {
  const like = filter.q ? `%${filter.q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const where = and(
    inArray(financialReports.status, filter.status === "waiting" ? [...WAITING] : filter.status ? [filter.status].filter((status) => !NOT_SENT.includes(status)) : [...QUEUE_STATUSES]),
    like ? or(ilike(users.name, like), ilike(users.email, like), ilike(bookingRecords.reference, like)) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select({ id: financialReports.id, status: financialReports.status, version: financialReports.version, submittedAt: financialReports.submittedAt, name: users.name, reference: bookingRecords.reference, category: bookingRecords.category })
      .from(financialReports).innerJoin(bookingRecords, eq(bookingRecords.id, financialReports.bookingId)).innerJoin(users, eq(users.id, financialReports.userId))
      .where(where).orderBy(asc(financialReports.submittedAt)).limit(REPORTS_PER_PAGE).offset((filter.page - 1) * REPORTS_PER_PAGE),
    db.select({ n: count() }).from(financialReports).innerJoin(bookingRecords, eq(bookingRecords.id, financialReports.bookingId)).innerJoin(users, eq(users.id, financialReports.userId)).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

/** For reviewers. Someone with a conflict of interest learns only that the report exists, not what is in it. */
export async function reportForReview(db: Db, staff: Actor, id: string) {
  const found = await loadReport(db, id);
  if (!found || NOT_SENT.includes(found.report.status)) return null;
  if (await isInvolved(db, staff, found.report.userId, found.data.agencyId)) return { involved: true as const };
  const [member] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, found.report.userId)).limit(1);
  return { involved: false as const, ...found, member: member! };
}

// --- Operations --------------------------------------------------------------

const daily = (maximum: number) => ({ max: maximum, windowSeconds: 86_400 });

export const reportOperations = [
  op({
    method: "GET", path: "/reports", tag: "Financial reports", summary: "Your own reports, with totals per currency", auth: "user", output: dto.reportPageDto, input: z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) }),
    handler: async ({ db, actor, input }) => ({ ...(await myReports(db, actor.userId, input.page)), totals: await myTotals(db, actor.userId) }),
  }),
  op({
    method: "GET", path: "/reports/:id", tag: "Financial reports", summary: "One of your own reports, with every submitted version", auth: "user", output: dto.reportDto,
    handler: async ({ db, actor, params }) => {
      const { report, data } = await ownReport(db, actor, params.id!);
      return { id: report.id, status: report.status, version: report.version, reason: report.reason, disputeStatement: report.disputeStatement, ...data, versions: await reportVersions(db, report.id) };
    },
  }),
  op({
    method: "POST", path: "/reports", tag: "Financial reports", summary: "Create a report as a draft, or submit it", auth: "user", output: dto.reportResultDto, input: saveInput, limit: daily(100),
    handler: ({ db, actor, settings, input }) => saveReport(db, actor, settings, null, input, input.intent, input.reason),
  }),
  op({
    method: "PATCH", path: "/reports/:id", tag: "Financial reports", summary: "Change a draft, or submit it", auth: "user", output: dto.reportResultDto, input: saveInput,
    handler: ({ db, actor, settings, params, input }) => saveReport(db, actor, settings, params.id!, input, input.intent, input.reason),
  }),
  op({
    method: "POST", path: "/reports/:id/amend", tag: "Financial reports", summary: "Submit a new version of a decided report, with a reason", auth: "user", output: dto.reportResultDto, input: amendInput, limit: daily(50),
    handler: ({ db, actor, settings, params, input }) => saveReport(db, actor, settings, params.id!, input, "amend", input.reason),
  }),
  op({
    method: "POST", path: "/reports/:id/dispute", tag: "Financial reports", summary: "Dispute a rejection, with a statement", auth: "user", output: dto.emptyDto, input: z.object({ statement: f.text(3000, 20) }), limit: daily(20),
    handler: ({ db, actor, settings, params, input }) => dispute(db, actor, settings, params.id!, input.statement),
  }),
  op({
    method: "POST", path: "/admin/reports/:id/start", tag: "Administration", summary: "Start reviewing a financial report", auth: { staff: "reports" }, output: dto.emptyDto, input: z.object({}),
    handler: ({ db, actor, params }) => decide(db, actor, params.id!, "start"),
  }),
  op({
    method: "POST", path: "/admin/reports/:id/verify", tag: "Administration", summary: "Verify a financial report", auth: { staff: "reports" }, output: dto.emptyDto, input: z.object({}),
    handler: ({ db, actor, params }) => decide(db, actor, params.id!, "verify"),
  }),
  op({
    method: "POST", path: "/admin/reports/:id/reject", tag: "Administration", summary: "Reject a financial report, with a reason", auth: { staff: "reports" }, output: dto.emptyDto, input: z.object({ reason: f.reason }),
    handler: ({ db, actor, params, input }) => decide(db, actor, params.id!, "reject", input.reason),
  }),
];
