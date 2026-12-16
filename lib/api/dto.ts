import { z } from "zod";
import {
  APPLICATION_STATUSES, DECISION_STATUSES, DEDUCTION_CATEGORIES, INVOICE_STATUSES, JOB_CATEGORIES, MEMBER_ROLES, MEMBERSHIP_STATUSES, PRODUCTS, RELATIONSHIP_KINDS, REPORT_STATUSES, REVIEW_STATUSES,
} from "@/lib/domain/constants";

/**
 * What the API answers with. Every operation names one of these, and the answer
 * is passed through it before it is sent: a field that is not listed here never
 * leaves the server, even when a query returns more than it should.
 *
 * Safe to import in the browser: descriptions only, no access to data.
 */
const named = <S extends z.ZodType>(id: string, schema: S): S => {
  dtoNames.add(schema, { id });
  return schema;
};
/** Gives the types their names in the API description. */
export const dtoNames = z.registry<{ id: string }>();

/** Dates leave as text, always in UTC. */
const timestamp = z.date().transform((value) => value.toISOString()).pipe(z.iso.datetime());
/** A calendar day, such as "2026-12-16". */
const day = z.iso.date();
/** Exact decimal text, such as "1250.50". Never a number, which would be rounded. */
const money = z.string().regex(/^-?\d+(\.\d+)?$/);
const id = z.uuid();
const text = z.string();
const n = <S extends z.ZodType>(schema: S) => schema.nullable();

// --- Shared -----------------------------------------------------------------

export const emptyDto = named("Empty", z.object({}));
export const createdDto = named("Created", z.object({ id }));
export const redirectDto = named("Redirect", z.object({ url: z.url() }));
/** The acknowledgment of an online withdrawal: when it arrived, and whether the email went out. */
export const withdrawalReceiptDto = named("WithdrawalReceipt", z.object({ id, receivedAt: timestamp, acknowledged: z.boolean() }));
export const errorDto = named("Problem", z.object({
  error: z.object({ code: text, message: text, fields: z.record(text, text).optional() }),
}));

// --- Files ------------------------------------------------------------------

export const fileDto = named("File", z.object({ id, name: text, size: z.number().int() }));
/** Works for 60 seconds, for the person who asked. */
export const fileLinkDto = named("FileLink", z.object({ url: text }));

// --- Directory --------------------------------------------------------------

export const reputationDto = named("Reputation", z.object({
  count: z.number().int(),
  /** null below the minimum number of reviews. */
  average: n(z.number()), categories: z.array(z.object({ dimension: text, average: n(z.number()) })),
}));
export const agencyDto = named("Agency", z.object({
  id, slug: text, name: text, kind: z.enum(["mother", "local"]), country: text, city: text, description: text, markets: z.array(text),
  website: n(text), instagram: n(text), logoFileId: n(id), claimed: z.boolean(), businessVerified: z.boolean(),
  /** null until MAD. has checked it. */
  offersOnStay: n(z.boolean()), offersDirectBooking: n(z.boolean()), founderAffiliated: z.boolean(), synthetic: z.boolean(), updatedAt: timestamp, reputation: reputationDto,
}));
export const agencyPageDto = named("AgencyPage", z.object({ rows: z.array(agencyDto), total: z.number().int() }));

// --- Applications and reviews -----------------------------------------------

export const applicationDto = named("ApplicationResult", z.object({ id, status: z.enum(APPLICATION_STATUSES) }));
export const reviewDto = named("ReviewResult", z.object({ id, type: z.enum(["agency", "model"]) }));

// --- Financial reports ------------------------------------------------------

const reportStatus = z.enum(REPORT_STATUSES);
const jobCategory = z.enum(JOB_CATEGORIES);
const reportFields = {
  reference: text, category: jobCategory, agencyId: n(id), agencyName: n(text), country: text, city: text, startsOn: day, endsOn: day, currency: text,
  grossAmount: money, invoiceStatus: z.enum(INVOICE_STATUSES), invoicedAmount: money, invoicedOn: n(day), dueOn: n(day), receivedAmount: money, receivedOn: n(day), outstandingAmount: money,
  deductions: z.array(z.object({ category: z.enum(DEDUCTION_CATEGORIES), amount: money, responsibleParty: text, note: n(text) })), deductionsAmount: money, netAmount: money,
  /** File ids. Ask for a link to open one. */
  evidence: z.array(id),
};
export const reportResultDto = named("FinancialReportResult", z.object({ id, status: reportStatus }));
export const reportVersionDto = named("FinancialReportVersion", z.object({
  version: z.number().int(), data: z.object(reportFields), previous: n(z.object({ status: reportStatus, reason: n(text), disputeStatement: n(text) })), reason: n(text), createdAt: timestamp,
}));
export const reportDto = named("FinancialReport", z.object({ id, status: reportStatus, version: z.number().int(), reason: n(text), disputeStatement: n(text), ...reportFields, versions: z.array(reportVersionDto) }));
export const reportPageDto = named("FinancialReportPage", z.object({
  rows: z.array(z.object({
    id, status: reportStatus, version: z.number().int(), currency: text, grossAmount: money, outstandingAmount: money, netAmount: money, reference: text, category: jobCategory, city: text, country: text,
    startsOn: day, endsOn: day, agencyName: n(text),
  })),
  total: z.number().int(),
  /** One entry per currency. Amounts are never converted. */
  totals: z.array(z.object({ currency: text, reports: z.number().int(), grossAmount: money, invoicedAmount: money, receivedAmount: money, outstandingAmount: money, netAmount: money })),
}));

// --- Insights ---------------------------------------------------------------

export const insightsDto = named("Insights", z.discriminatedUnion("state", [
  z.object({ state: z.literal("closed") }),
  z.object({
    state: z.literal("open"), minimum: z.number().int(), leftOut: z.enum(["some", "most"]),
    groups: z.array(z.object({
      key: text, country: n(text), city: n(text), category: n(text), currency: text, commissionRate: z.number(), daysToPayment: n(z.number()), sharePaid: n(z.number()), membersAtLeast: z.number().int(),
    })),
  }),
]));

// --- Privacy ----------------------------------------------------------------

export const erasureDto = named("ErasureResult", z.object({ filesDeleted: z.number().int(), filesHeld: z.number().int() }));

const at = timestamp;
const scores = z.record(text, z.number());
const decision = z.enum(DECISION_STATUSES);
const reviewStatus = z.enum(REVIEW_STATUSES);
/** Everything MAD. holds about one person. Anything added to the export has to be added here too. */
export const exportDto = named("AccountExport", z.object({
  fileName: text,
  content: z.object({
    about: text, createdAt: at,
    account: z.object({
      name: text.optional(), email: text.optional(), emailConfirmed: z.boolean().optional(), timeZone: text.optional(), twoFactorSignIn: n(z.boolean()).optional(), createdAt: at.optional(),
      signInWith: z.array(text), roles: z.array(z.object({ role: z.enum(MEMBER_ROLES), grantedAt: at, endedAt: n(at) })),
    }),
    memberships: z.array(z.object({ product: z.enum(PRODUCTS), status: z.enum(MEMBERSHIP_STATUSES), periodEnds: n(at), endsAtPeriodEnd: z.boolean(), createdAt: at })),
    applications: z.array(z.object({
      role: z.enum(MEMBER_ROLES), status: z.enum(APPLICATION_STATUSES), dateOfBirth: n(day), answers: z.record(text, z.unknown()), submittedAt: n(at), decidedAt: n(at), decisionReason: n(text), createdAt: at,
      history: z.array(z.object({ status: z.enum(APPLICATION_STATUSES), message: n(text), at })),
    })),
    profile: z.object({
      model: n(z.object({
        professionalName: text, dateOfBirth: n(day), legalName: n(text), country: text, city: n(text), showCity: z.boolean(), bio: text, experience: text, portfolioUrl: n(text), instagramUrl: n(text), visibility: text, createdAt: at, updatedAt: at,
        campaigns: z.array(z.object({ title: text, brand: n(text), category: jobCategory, year: z.number().int(), status: decision, reason: n(text), createdAt: at })),
      })),
      photographer: n(z.object({ professionalName: text, country: text, city: n(text), portfolioUrl: text, createdAt: at })),
      brandOrClient: n(z.object({ companyName: text, country: text, website: n(text), representativeName: text, position: text, createdAt: at })),
      agenciesRepresented: z.array(z.object({ agency: text, position: n(text), verifiedAt: at, endedAt: n(at) })),
      agencyClaims: z.array(z.object({ agency: text, position: text, statement: text, status: decision, reason: n(text), decidedAt: n(at), createdAt: at })),
    }),
    professionalRelationships: z.array(z.object({
      as: z.enum(MEMBER_ROLES), agency: n(text), kind: z.enum(RELATIONSHIP_KINDS), startedOn: day, endedOn: n(day), description: text, status: decision, reason: n(text), createdAt: at,
    })),
    reviewsWritten: z.array(z.object({
      about: z.enum(["agency", "model"]), agency: text.optional(), title: text, text, status: reviewStatus, version: z.number().int(), submittedAt: n(at), publishedAt: n(at), scores,
      history: z.array(z.object({ status: n(reviewStatus), message: n(text), earlierText: n(text), at })),
    })),
    repliesWritten: z.array(z.object({ text, status: text, reason: n(text), createdAt: at })),
    reviewsAboutYou: z.array(z.object({ writtenBy: z.enum(MEMBER_ROLES), title: text, text, status: reviewStatus, publishedAt: n(at), scores })),
    disputesOpened: z.array(z.object({ reason: text, statement: text, status: text, outcome: n(text), rationale: n(text), createdAt: at, decidedAt: n(at) })),
    appealsOpened: z.array(z.object({ grounds: text, status: text, outcome: n(text), rationale: n(text), createdAt: at, decidedAt: n(at) })),
    financialReports: z.array(z.object({
      agency: n(text), reference: text, category: jobCategory, country: text, city: text, startsOn: day, endsOn: day, currency: text, gross: money, invoiceStatus: z.enum(INVOICE_STATUSES), invoiced: money, invoicedOn: n(day),
      received: money, receivedOn: n(day), outstanding: money, dueOn: n(day), deductions: money, net: money, status: reportStatus, version: z.number().int(), reason: n(text), disputeStatement: n(text), submittedAt: n(at), decidedAt: n(at), createdAt: at,
      deductionItems: z.array(z.object({ category: z.enum(DEDUCTION_CATEGORIES), amount: money, responsible: text, note: n(text) })), payments: z.array(z.object({ amount: money, receivedOn: day })),
    })),
    consents: z.object({
      policies: z.array(z.object({ policy: text, version: z.number().int(), accepted: z.boolean(), at })),
      guardian: z.array(z.object({
        as: z.enum(["young member", "guardian"]), relationship: text, status: text, consentedAt: n(at), verifiedAt: n(at), withdrawnAt: n(at), history: z.array(z.object({ consent: text, granted: z.boolean(), at })),
      })),
    }),
    savedAgencies: z.array(z.object({ agency: text, savedAt: at })),
    recentlyViewedAgencies: z.array(z.object({ agency: text, viewedAt: at })),
    notifications: z.array(z.object({ text, createdAt: at, readAt: n(at) })),
    supportCases: z.array(z.object({ topic: text, subject: text, status: text, createdAt: at, messages: z.array(z.object({ from: z.enum(["support", "you"]), text, at })) })),
    dataRequests: z.array(z.object({ kind: text, details: n(text), status: text, answer: n(text), createdAt: at, closedAt: n(at) })),
    contentReported: z.array(z.object({ about: text, category: text, text, status: text, createdAt: at })),
    files: z.array(z.object({ name: text, purpose: text, type: text, bytes: z.number().int(), uploadedAt: at })),
    signIns: z.array(z.object({ device: n(text), address: n(text), signedInAt: at })),
  }),
}));

// --- Outside /api/v1 --------------------------------------------------------

export const healthDto = named("Health", z.object({ status: z.enum(["ok", "unavailable"]) }));

/** Read by Stripe, which only looks at the status code. */
export const webhookDto = named("WebhookReceipt", z.object({ received: z.boolean(), outcome: text }));
/** Read in the scheduler's log. Counts only. */
export const dailyDto = named("DailyJob", z.record(text, z.number().int()));

export type WebhookDto = z.output<typeof webhookDto>;
export type DailyDto = z.output<typeof dailyDto>;
export type CreatedDto = z.output<typeof createdDto>;
export type RedirectDto = z.output<typeof redirectDto>;
export type ProblemDto = z.output<typeof errorDto>;
export type FileDto = z.output<typeof fileDto>;
export type AgencyDto = z.output<typeof agencyDto>;
export type HealthDto = z.output<typeof healthDto>;
