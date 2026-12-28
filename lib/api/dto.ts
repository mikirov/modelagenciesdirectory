import { z } from "zod";
import {
  APPLICATION_STATUSES, DECISION_STATUSES, DEDUCTION_CATEGORIES, INVOICE_STATUSES, JOB_CATEGORIES, LEGACY_MEMBER_ROLES, LEGACY_PRODUCTS, MEMBERSHIP_STATUSES, RELATIONSHIP_KINDS, REVIEW_TARGET_TYPES, REPORT_STATUSES, REVIEW_STATUSES,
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
export const profileCreatedDto = named("ProfileCreated", z.object({ id: text }));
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

export const publicAgencySummaryDto = named("PublicAgency", z.object({ id, slug: text, name: text, country: text, logoFileId: n(id) }));
export const publicAgencyPageDto = named("PublicAgencyPage", z.object({ rows: z.array(publicAgencySummaryDto), total: z.number().int() }));

// --- Applications and reviews -----------------------------------------------

export const applicationDto = named("ApplicationResult", z.object({ id, status: z.enum(APPLICATION_STATUSES) }));
export const agencyInviteDto = named("AgencyInvite", z.object({ url: z.url(), expiresAt: timestamp }));
export const reviewDto = named("ReviewResult", z.object({ id, type: z.enum(REVIEW_TARGET_TYPES) }));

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

// --- Member directory and account -------------------------------------------

const count = z.number().int();
const userId = text;
const page = <S extends z.ZodType>(row: S) => z.object({ rows: z.array(row), total: count });
const reputation = z.object({ count, average: n(z.number()), categories: z.array(z.object({ dimension: text, average: n(z.number()) })) });
const yearAndMonth = z.string().regex(/^\d{4}-\d{2}$/);
/** The reviewer is described by role only, never named. */
const publishedReview = z.object({
  id, title: text, body: text, status: z.enum(REVIEW_STATUSES), version: count, publishedAt: n(timestamp), reviewerRole: z.enum(LEGACY_MEMBER_ROLES), kind: z.enum(RELATIONSHIP_KINDS),
  startedMonth: yearAndMonth, endedMonth: n(yearAndMonth), scores: z.array(z.object({ dimension: text, score: count })), answers: z.array(z.object({ question: text, answer: z.boolean() })), response: n(text),
});
const reviews = z.array(publishedReview);

export const publicMemberPageDto = named("PublicMemberPage", page(z.object({
  type: z.enum(["agency", "model", "photographer", "brand"]), id: text, slug: n(text), name: text, country: text, city: n(text).optional(), imageFileId: n(id),
})));

export const meDto = named("Me", z.object({
  id: userId, name: text, email: text, timeZone: text, twoFactorEnabled: z.boolean(), roles: z.array(z.enum(LEGACY_MEMBER_ROLES)), activeRoles: z.array(z.enum(LEGACY_MEMBER_ROLES)),
  agencyIds: z.array(id), modelProfileId: n(id), isMinor: z.boolean(), capabilities: z.array(text), unreadNotifications: count,
}));
export const notificationPageDto = named("NotificationPage", z.object({
  rows: z.array(z.object({ id, type: text, text, href: n(text), readAt: n(timestamp), createdAt: timestamp })), total: count, unread: count,
}));

const memberAgency = z.object({
  id, slug: text, name: text, kind: z.enum(["mother", "local"]), country: text, city: text, description: text, markets: z.array(text), website: n(text), instagram: n(text), logoFileId: n(id),
  claimed: z.boolean(), businessVerified: z.boolean(), offersOnStay: n(z.boolean()), offersDirectBooking: n(z.boolean()), founderAffiliated: z.boolean(), synthetic: z.boolean(), archived: z.boolean(), reputation,
});
export const memberAgencyListDto = named("MemberAgencyList", z.object({ rows: z.array(memberAgency) }));
export const memberAgencyPageDto = named("MemberAgencyPage", page(memberAgency));
export const memberAgencyProfileDto = named("MemberAgencyProfile", memberAgency.extend({ saved: z.boolean(), reviews: n(reviews) }));

const memberModel = z.object({
  id, slug: text, professionalName: text, country: text, city: n(text), bio: text, experience: text, portfolioUrl: n(text), instagramUrl: n(text), profileImageFileId: n(id),
  synthetic: z.boolean(), archived: z.boolean(), verifiedWork: z.boolean(), reputation: n(reputation),
});
export const memberModelPageDto = named("MemberModelPage", page(memberModel));
export const memberModelProfileDto = named("MemberModelProfile", memberModel.extend({
  campaigns: z.array(z.object({ id, title: text, category: jobCategory, year: count, brand: n(text) })), reviews: n(reviews),
}));

const memberPhotographer = z.object({
  userId, professionalName: text, country: text, city: n(text), portfolioUrl: text, profileImageFileId: n(id), archived: z.boolean(), hasVerifiedRelationship: z.boolean(),
});
export const memberPhotographerPageDto = named("MemberPhotographerPage", page(memberPhotographer));
export const memberPhotographerProfileDto = named("MemberPhotographerProfile", memberPhotographer.extend({ reputation: n(reputation), reviews }));

const memberBrand = z.object({
  userId, companyName: text, country: text, website: n(text), representativeName: text, position: text, profileImageFileId: n(id), archived: z.boolean(),
});
export const memberBrandPageDto = named("MemberBrandPage", page(memberBrand));
export const memberBrandProfileDto = named("MemberBrandProfile", memberBrand.extend({ reputation: n(reputation), reviews }));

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
      signInWith: z.array(text), roles: z.array(z.object({ role: z.enum(LEGACY_MEMBER_ROLES), grantedAt: at, endedAt: n(at) })),
    }),
    memberships: z.array(z.object({ product: z.enum(LEGACY_PRODUCTS), status: z.enum(MEMBERSHIP_STATUSES), periodEnds: n(at), endsAtPeriodEnd: z.boolean(), createdAt: at })),
    applications: z.array(z.object({
      role: z.enum(LEGACY_MEMBER_ROLES), status: z.enum(APPLICATION_STATUSES), dateOfBirth: n(day), answers: z.record(text, z.unknown()), submittedAt: n(at), decidedAt: n(at), decisionReason: n(text), createdAt: at,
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
      as: z.enum(LEGACY_MEMBER_ROLES), agency: n(text), model: n(text), photographer: n(text), brand: n(text), kind: z.enum(RELATIONSHIP_KINDS), startedOn: day, endedOn: n(day), description: text, status: decision, reason: n(text), earningsAmount: n(z.number().int()), earningsCurrency: n(text), agencyPercent: n(z.number().int()), modelPercent: n(z.number().int()), expenseFairness: n(z.number().int()), websiteCharged: n(z.boolean()), createdAt: at,
    })),
    reviewsWritten: z.array(z.object({
      about: z.enum(["agency", "model", "photographer", "brand"]), agency: text.optional(), photographer: text.optional(), brand: text.optional(),
      title: text, text, status: reviewStatus, version: z.number().int(), submittedAt: n(at), publishedAt: n(at), scores, answers: z.array(z.object({ question: text, answer: z.boolean() })),
      history: z.array(z.object({ status: n(reviewStatus), message: n(text), earlierText: n(text), at })),
    })),
    repliesWritten: z.array(z.object({ text, status: text, reason: n(text), createdAt: at })),
    reviewsAboutYou: z.array(z.object({ writtenBy: z.enum(LEGACY_MEMBER_ROLES), title: text, text, status: reviewStatus, publishedAt: n(at), scores })),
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
export type PublicAgencyDto = z.output<typeof publicAgencySummaryDto>;
export type HealthDto = z.output<typeof healthDto>;

// --- App ---------------------------------------------------------------------

export const blockListDto = named("BlockList", z.object({
  rows: z.array(z.object({ id, type: z.enum(["agency", "model", "photographer", "brand"]), name: text, blockedAt: timestamp, forWard: n(text) })),
}));
export const searchDto = named("SearchResult", z.object({
  agencies: n(page(memberAgency)), models: n(page(memberModel)), photographers: n(page(memberPhotographer)), brands: n(page(memberBrand)),
}));

const ownMembership = z.object({
  id, product: text, status: z.enum(MEMBERSHIP_STATUSES), currentPeriodEnd: n(timestamp), cancelAtPeriodEnd: z.boolean(), store: n(z.enum(["app_store", "play_store"])), freePassId: n(id),
});
export const myMembershipListDto = named("MyMembershipList", z.object({ rows: z.array(ownMembership) }));
export const storePreparationDto = named("StorePreparation", z.object({ productId: text, accountToken: id }));
export const storeResultDto = named("StoreResult", z.object({ product: text, status: z.enum(MEMBERSHIP_STATUSES), currentPeriodEnd: n(timestamp) }));

export const myApplicationListDto = named("MyApplicationList", z.object({
  rows: z.array(z.object({
    id, role: text, status: z.enum(APPLICATION_STATUSES), decisionReason: n(text), createdAt: timestamp, updatedAt: timestamp,
    events: z.array(z.object({ status: text, message: n(text), at: timestamp })),
  })),
}));
export const myApplicationDto = named("MyApplication", z.object({
  id, role: text, status: z.enum(APPLICATION_STATUSES), decisionReason: n(text), dateOfBirth: n(day), answers: z.record(text, z.unknown()),
  existingAgencyId: n(id), profileImageFileId: n(id), files: z.array(z.object({ id, name: text, size: z.number().int(), purpose: text })),
}));
const ownListing = { visibility: z.enum(["private", "members"]), publicListing: z.boolean(), archived: z.boolean(), country: text, imageFileId: n(id) };
export const myProfileDto = named("MyProfile", z.object({
  model: n(z.object({
    ...ownListing, id, slug: text, professionalName: text, city: n(text), showCity: z.boolean(), bio: text, experience: text, portfolioUrl: n(text), instagramUrl: n(text),
    campaigns: z.array(z.object({ id, title: text, brand: n(text), category: z.enum(JOB_CATEGORIES), year: z.number().int(), status: text, reason: n(text) })),
  })),
  photographer: n(z.object({ ...ownListing, professionalName: text, city: n(text), portfolioUrl: text })),
  brand: n(z.object({ ...ownListing, companyName: text, website: n(text), representativeName: text, position: text })),
  agencies: z.array(z.object({
    id, slug: text, name: text, country: text, city: text, description: text, markets: z.array(text), website: n(text), instagram: n(text), logoFileId: n(id),
    offersOnStay: n(z.boolean()), offersDirectBooking: n(z.boolean()), businessVerified: z.boolean(), archived: z.boolean(),
  })),
}));
export const myRelationshipListDto = named("MyRelationshipList", z.object({
  rows: z.array(z.object({
    id, kind: text, status: text, reason: n(text), startedOn: text, endedOn: n(text), description: text,
    targetType: z.enum(REVIEW_TARGET_TYPES), targetName: text, targetCity: n(text), targetCountry: n(text), targetSlug: n(text), targetArchived: z.boolean(), hasReview: z.boolean(),
    files: z.array(z.object({ id, name: text })),
  })),
}));

const ownReview = {
  id, type: z.enum(REVIEW_TARGET_TYPES), targetName: text, status: text, title: n(text), body: text, createdAt: timestamp, replyDeadline: n(timestamp),
  scores: z.array(z.object({ dimension: text, score: z.number() })), answers: z.array(z.object({ question: text, answer: z.boolean() })),
};
export const myReviewsDto = named("MyReviews", z.object({
  written: z.array(z.object({ ...ownReview, message: n(text), reply: n(text), caseId: n(id), amendmentRequired: z.boolean() })),
  about: z.array(z.object({ ...ownReview, voice: z.enum(["yes", "no", "guardian_only"]), yourReply: n(z.object({ body: text, status: text, reason: n(text) })), caseId: n(id), openDispute: z.boolean() })),
}));

export const wardListDto = named("WardList", z.object({
  rows: z.array(z.object({
    relationshipId: id, userId, name: text, status: text, visibility: n(z.enum(["private", "members"])), consents: z.record(text, z.boolean()),
    history: z.array(z.object({ type: text, granted: z.boolean(), at: timestamp })),
    approvals: z.array(z.object({ id, subject: text, subjectId: id, status: text, createdAt: timestamp })),
    roles: z.array(text), applications: z.array(z.object({ id, role: text, status: z.enum(APPLICATION_STATUSES) })), memberships: z.array(ownMembership),
  })),
}));
export const guardianApprovalDto = named("GuardianApproval", z.object({
  id, subject: text, status: text, createdAt: timestamp, wardName: text,
  work: n(z.object({ kind: text, targetName: text, startedOn: day, endedOn: n(day), description: text, files: z.array(z.object({ id, name: text })) })),
  review: n(z.object({
    type: z.enum(REVIEW_TARGET_TYPES), targetName: text, title: n(text), body: text, scores: ownReview.scores, answers: ownReview.answers, files: z.array(z.object({ id, name: text })),
  })),
  report: n(z.object(reportFields)),
}));
