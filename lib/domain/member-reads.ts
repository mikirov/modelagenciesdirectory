import "server-only";
import { z } from "zod";
import { op } from "@/lib/api/define";
import * as dto from "@/lib/api/dto";
import type { Database } from "@/lib/db";
import messages from "@/messages/en/notifications";
import { authorize, can } from "@/lib/permissions/check";
import { CAPABILITIES } from "@/lib/permissions/matrix";
import { isNotificationType, NOTIFICATIONS_PER_PAGE, notificationsOf } from "./account";
import { agenciesByIds, agencyBySlug, agencyFilterSchema, recordView, savedAgencyIds, searchAgencies } from "./agencies";
import { hiddenFrom } from "./blocks";
import { brandByUserId, brandFilterSchema, searchBrands } from "./brands";
import type { ReviewStatus, ReviewTargetType } from "./constants";
import { DomainError } from "./errors";
import { modelBySlug, modelFilterSchema, provenCampaigns, searchModels } from "./models";
import { photographerByUserId, photographerFilterSchema, searchPhotographers } from "./photographers";
import { PUBLIC_MEMBER_TYPES, publicSummaryFilterSchema, searchPublicDirectory } from "./public-directory";
import { publishedReviews } from "./published-reviews";
import { reputationOf } from "./reputation";
import type { Settings } from "./settings";

const found = <T>(row: T | null): T => {
  if (!row) throw new DomainError("not_found");
  return row;
};

const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) });

/** Month and year only, as on the website, so an exact date cannot reveal who wrote the review. */
const month = (date: string) => date.slice(0, 7);

async function reviewsFor(db: Database, type: ReviewTargetType, id: string) {
  return (await publishedReviews(db, type, id)).map(({ startedOn, endedOn, ...review }) => ({
    ...review, status: review.status as ReviewStatus, startedMonth: month(startedOn), endedMonth: endedOn ? month(endedOn) : null,
  }));
}

const reputationFor = async (db: Database, settings: Settings, type: ReviewTargetType, id: string) =>
  (await reputationOf(db, type, [id], settings["reputation.minimum_reviews"])).get(id) ?? null;

export const memberReadOperations = [
  op({
    method: "GET", path: "/directory", tag: "Directory", summary: "Public summaries of agencies, models, photographers or brands", auth: "public", output: dto.publicMemberPageDto,
    input: publicSummaryFilterSchema.extend({ type: z.enum(PUBLIC_MEMBER_TYPES) }),
    handler: ({ db, input: { type, ...filter } }) => searchPublicDirectory(db, type, filter),
  }),
  op({
    method: "GET", path: "/me", tag: "Account", summary: "Your account, roles and what you can do", auth: "user", output: dto.meDto,
    handler: async ({ db, actor, settings }) => ({
      id: actor.userId, name: actor.name, email: actor.email, timeZone: actor.timeZone, twoFactorEnabled: actor.twoFactorEnabled,
      roles: actor.roles, activeRoles: actor.activeRoles, agencyIds: actor.agencyIds, modelProfileId: actor.modelProfileId,
      isMinor: actor.isMinor, capabilities: CAPABILITIES.filter((capability) => can(actor, capability, settings)),
      unreadNotifications: (await notificationsOf(db, actor.userId, 1, 1)).unread,
    }),
  }),
  op({
    method: "GET", path: "/notifications", tag: "Account", summary: "Your notifications, newest first", auth: "user", output: dto.notificationPageDto, input: pageSchema,
    handler: async ({ db, actor, input }) => {
      const { rows, total, unread } = await notificationsOf(db, actor.userId, input.page, NOTIFICATIONS_PER_PAGE);
      return { rows: rows.flatMap((row) => (isNotificationType(row.type) ? [{ ...row, text: messages[row.type] }] : [])), total, unread };
    },
  }),
  op({
    method: "GET", path: "/saved-agencies", tag: "Directory", summary: "Your private shortlist", auth: "user", output: dto.memberAgencyListDto,
    handler: async ({ db, actor, settings }) => {
      authorize(actor, "save_and_compare", settings);
      return { rows: await agenciesByIds(db, await savedAgencyIds(db, actor.userId), settings, await hiddenFrom(db, actor)) };
    },
  }),
  op({
    method: "GET", path: "/member/agencies", tag: "Member directory", summary: "Search agencies with ratings", auth: "user", output: dto.memberAgencyPageDto, input: agencyFilterSchema,
    handler: async ({ db, actor, settings, input }) => {
      authorize(actor, "browse_directory", settings);
      return searchAgencies(db, input, settings, { hidden: await hiddenFrom(db, actor) });
    },
  }),
  op({
    method: "GET", path: "/member/agencies/:slug", tag: "Member directory", summary: "One agency with its published reviews", auth: "user", output: dto.memberAgencyProfileDto,
    handler: async ({ db, actor, settings, params }) => {
      authorize(actor, "browse_directory", settings);
      const agency = found(await agencyBySlug(db, params.slug!, settings, await hiddenFrom(db, actor)));
      const [reviews, saved] = await Promise.all([
        can(actor, "read_agency_reviews", settings) ? reviewsFor(db, "agency", agency.id) : null,
        savedAgencyIds(db, actor.userId),
      ]);
      if (!actor.agencyIds.includes(agency.id)) await recordView(db, actor.userId, agency.id);
      return { ...agency, saved: saved.includes(agency.id), reviews };
    },
  }),
  op({
    method: "GET", path: "/member/models", tag: "Member directory", summary: "Search models", auth: "user", output: dto.memberModelPageDto, input: modelFilterSchema,
    handler: ({ db, actor, settings, input }) => searchModels(db, actor, settings, input),
  }),
  op({
    method: "GET", path: "/member/models/:slug", tag: "Member directory", summary: "One model with checked campaigns and published reviews", auth: "user", output: dto.memberModelProfileDto,
    handler: async ({ db, actor, settings, params }) => {
      const model = found(await modelBySlug(db, actor, settings, params.slug!));
      const [campaigns, reviews] = await Promise.all([provenCampaigns(db, model.id), model.reputation ? reviewsFor(db, "model", model.id) : null]);
      return { ...model, campaigns, reviews };
    },
  }),
  op({
    method: "GET", path: "/member/photographers", tag: "Member directory", summary: "Search photographers", auth: "user", output: dto.memberPhotographerPageDto,
    input: photographerFilterSchema.omit({ visibility: true }),
    handler: ({ db, actor, settings, input }) => searchPhotographers(db, actor, settings, input),
  }),
  op({
    method: "GET", path: "/member/photographers/:userId", tag: "Member directory", summary: "One photographer with published reviews", auth: "user", output: dto.memberPhotographerProfileDto,
    handler: async ({ db, actor, settings, params }) => {
      const photographer = found(await photographerByUserId(db, actor, settings, params.userId!));
      const [reputation, reviews] = await Promise.all([reputationFor(db, settings, "photographer", photographer.userId), reviewsFor(db, "photographer", photographer.userId)]);
      return { ...photographer, reputation, reviews };
    },
  }),
  op({
    method: "GET", path: "/member/brands", tag: "Member directory", summary: "Search brands and clients", auth: "user", output: dto.memberBrandPageDto, input: brandFilterSchema,
    handler: ({ db, actor, settings, input }) => searchBrands(db, actor, settings, input),
  }),
  op({
    method: "GET", path: "/member/brands/:userId", tag: "Member directory", summary: "One brand or client with published reviews", auth: "user", output: dto.memberBrandProfileDto,
    handler: async ({ db, actor, settings, params }) => {
      const brand = found(await brandByUserId(db, actor, settings, params.userId!));
      const [reputation, reviews] = await Promise.all([reputationFor(db, settings, "brand", brand.userId), reviewsFor(db, "brand", brand.userId)]);
      return { ...brand, reputation, reviews };
    },
  }),
];
