import "server-only";
import { and, asc, count, eq, ilike, isNull, lte, not, or, sql, type SQLWrapper } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import {
  agencyProfiles, brandClientProfiles, modelPrivate, modelProfiles, photographerProfiles, userRoles, users,
} from "@/lib/db/schema";
import type { Actor } from "@/lib/permissions/check";
import type { Capability } from "@/lib/permissions/matrix";
import { holdsRole, knownMinor } from "./age";
import { MODEL_ROLES } from "./constants";
import { COUNTRY_CODES, countryName } from "./countries";
import { adultCutoff, today } from "./dates";

export const PUBLIC_MEMBER_TYPES = ["agency", "model", "photographer", "brand"] as const;
export type PublicMemberType = (typeof PUBLIC_MEMBER_TYPES)[number];
export const PUBLIC_DIRECTORY_PAGE_SIZE = 24;

export interface PublicSummary {
  type: PublicMemberType;
  id: string;
  slug: string | null;
  key: string;
  name: string;
  country: string;
  imageFileId: string | null;
  city?: string | null;
  archived: boolean;
}

export const publicSummaryFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  country: z.string().length(2).optional(),
  kind: z.enum(["mother", "local"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type PublicSummaryFilter = z.input<typeof publicSummaryFilterSchema>;

const like = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

const pageOf = (filter: PublicSummaryFilter) => (typeof filter.page === "number" ? filter.page : 1);
const offsetOf = (filter: PublicSummaryFilter) => (pageOf(filter) - 1) * PUBLIC_DIRECTORY_PAGE_SIZE;

const activeRole = (userId: SQLWrapper, role: "photographer" | "brand_client") =>
  sql`exists (select 1 from ${userRoles} ur where ur.user_id = ${userId} and ur.role = ${role} and ur.revoked_at is null)`;

const agencyColumns = {
  id: agencyProfiles.id, slug: agencyProfiles.slug, name: agencyProfiles.name,
  country: agencyProfiles.country, city: agencyProfiles.city, imageFileId: agencyProfiles.logoFileId,
  archived: sql<boolean>`${agencyProfiles.archivedAt} is not null`,
};
type AgencySummaryRow = { id: string; slug: string; name: string; country: string; city: string; imageFileId: string | null; archived: boolean };
const agencySummary = (row: AgencySummaryRow): PublicSummary => ({ type: "agency", ...row, key: row.slug });

const modelColumns = {
  id: modelProfiles.id, slug: modelProfiles.slug, name: modelProfiles.professionalName,
  country: modelProfiles.country, imageFileId: modelProfiles.profileImageFileId,
  archived: sql<boolean>`${modelProfiles.archivedAt} is not null`,
};
type ModelSummaryRow = { id: string; slug: string; name: string; country: string; imageFileId: string | null; archived: boolean };
const modelSummary = (row: ModelSummaryRow): PublicSummary => ({ type: "model", ...row, city: null, key: row.slug });

const modelVisible = () => and(
  eq(modelProfiles.visibility, "members"),
  eq(modelProfiles.publicListing, true),
  isNull(users.suspendedAt),
  lte(modelPrivate.dateOfBirth, adultCutoff(today())),
  // A model whose role was revoked is not listed, even if the profile was left visible.
  holdsRole(modelProfiles.userId, MODEL_ROLES),
  not(knownMinor(modelProfiles.userId)),
);

const photographerColumns = {
  id: photographerProfiles.userId, name: photographerProfiles.professionalName,
  country: photographerProfiles.country, imageFileId: photographerProfiles.profileImageFileId,
  archived: sql<boolean>`${photographerProfiles.archivedAt} is not null`,
};
type UserSummaryRow = { id: string; name: string; country: string; imageFileId: string | null; archived: boolean };
const photographerSummary = (row: UserSummaryRow): PublicSummary => ({ type: "photographer", ...row, city: null, slug: null, key: row.id });

const photographerVisible = () => and(
  eq(photographerProfiles.visibility, "members"),
  eq(photographerProfiles.publicListing, true),
  isNull(users.suspendedAt),
  activeRole(photographerProfiles.userId, "photographer"),
  not(knownMinor(photographerProfiles.userId)),
);

const brandColumns = {
  id: brandClientProfiles.userId, name: brandClientProfiles.companyName,
  country: brandClientProfiles.country, imageFileId: brandClientProfiles.profileImageFileId,
  archived: sql<boolean>`${brandClientProfiles.archivedAt} is not null`,
};
const brandSummary = (row: UserSummaryRow): PublicSummary => ({ type: "brand", ...row, city: null, slug: null, key: row.id });

const brandVisible = () => and(
  eq(brandClientProfiles.visibility, "members"),
  eq(brandClientProfiles.publicListing, true),
  isNull(users.suspendedAt),
  activeRole(brandClientProfiles.userId, "brand_client"),
  not(knownMinor(brandClientProfiles.userId)),
);

const agencyListed = () => and(eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt));
const modelListed = () => and(modelVisible(), isNull(modelProfiles.archivedAt));
const photographerListed = () => and(photographerVisible(), isNull(photographerProfiles.archivedAt));
const brandListed = () => and(brandVisible(), isNull(brandClientProfiles.archivedAt));

async function searchAgencySummaries(db: Db, filter: PublicSummaryFilter): Promise<{ rows: PublicSummary[]; total: number }> {
  const countryCode = filter.q ? COUNTRY_CODES.find((code) => countryName(code).toLowerCase() === filter.q!.toLowerCase()) : undefined;
  const where = and(
    agencyListed(),
    filter.q ? or(ilike(agencyProfiles.name, like(filter.q)), ilike(agencyProfiles.city, like(filter.q)), eq(agencyProfiles.country, filter.q.toUpperCase()), countryCode ? eq(agencyProfiles.country, countryCode) : undefined) : undefined,
    filter.country ? eq(agencyProfiles.country, filter.country) : undefined,
    filter.kind ? eq(agencyProfiles.kind, filter.kind) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select(agencyColumns).from(agencyProfiles).where(where)
      .orderBy(asc(agencyProfiles.name), asc(agencyProfiles.id))
      .limit(PUBLIC_DIRECTORY_PAGE_SIZE).offset(offsetOf(filter)),
    db.select({ n: count() }).from(agencyProfiles).where(where),
  ]);
  return { rows: rows.map(agencySummary), total: total?.n ?? 0 };
}

async function searchModelSummaries(db: Db, filter: PublicSummaryFilter): Promise<{ rows: PublicSummary[]; total: number }> {
  const where = and(
    modelListed(),
    filter.q ? ilike(modelProfiles.professionalName, like(filter.q)) : undefined,
    filter.country ? eq(modelProfiles.country, filter.country) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select(modelColumns).from(modelProfiles)
      .innerJoin(users, eq(users.id, modelProfiles.userId))
      .innerJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id))
      .where(where).orderBy(asc(modelProfiles.professionalName), asc(modelProfiles.id))
      .limit(PUBLIC_DIRECTORY_PAGE_SIZE).offset(offsetOf(filter)),
    db.select({ n: count() }).from(modelProfiles)
      .innerJoin(users, eq(users.id, modelProfiles.userId))
      .innerJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id))
      .where(where),
  ]);
  return { rows: rows.map(modelSummary), total: total?.n ?? 0 };
}

async function searchPhotographerSummaries(db: Db, filter: PublicSummaryFilter): Promise<{ rows: PublicSummary[]; total: number }> {
  const where = and(
    photographerListed(),
    filter.q ? ilike(photographerProfiles.professionalName, like(filter.q)) : undefined,
    filter.country ? eq(photographerProfiles.country, filter.country) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select(photographerColumns).from(photographerProfiles)
      .innerJoin(users, eq(users.id, photographerProfiles.userId))
      .where(where).orderBy(asc(photographerProfiles.professionalName), asc(photographerProfiles.userId))
      .limit(PUBLIC_DIRECTORY_PAGE_SIZE).offset(offsetOf(filter)),
    db.select({ n: count() }).from(photographerProfiles)
      .innerJoin(users, eq(users.id, photographerProfiles.userId))
      .where(where),
  ]);
  return { rows: rows.map(photographerSummary), total: total?.n ?? 0 };
}

async function searchBrandSummaries(db: Db, filter: PublicSummaryFilter): Promise<{ rows: PublicSummary[]; total: number }> {
  const where = and(
    brandListed(),
    filter.q ? ilike(brandClientProfiles.companyName, like(filter.q)) : undefined,
    filter.country ? eq(brandClientProfiles.country, filter.country) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select(brandColumns).from(brandClientProfiles)
      .innerJoin(users, eq(users.id, brandClientProfiles.userId))
      .where(where).orderBy(asc(brandClientProfiles.companyName), asc(brandClientProfiles.userId))
      .limit(PUBLIC_DIRECTORY_PAGE_SIZE).offset(offsetOf(filter)),
    db.select({ n: count() }).from(brandClientProfiles)
      .innerJoin(users, eq(users.id, brandClientProfiles.userId))
      .where(where),
  ]);
  return { rows: rows.map(brandSummary), total: total?.n ?? 0 };
}

export async function searchPublicDirectory(db: Db, type: PublicMemberType, filter: PublicSummaryFilter): Promise<{ rows: PublicSummary[]; total: number }> {
  switch (type) {
    case "agency": return searchAgencySummaries(db, filter);
    case "model": return searchModelSummaries(db, filter);
    case "photographer": return searchPhotographerSummaries(db, filter);
    case "brand": return searchBrandSummaries(db, filter);
  }
}

export async function publicSummary(db: Db, type: PublicMemberType, key: string): Promise<PublicSummary | null> {
  switch (type) {
    case "agency": {
      const [row] = await db.select(agencyColumns).from(agencyProfiles)
        .where(and(eq(agencyProfiles.slug, key), eq(agencyProfiles.listed, true))).limit(1);
      return row ? agencySummary(row) : null;
    }
    case "model": {
      const [row] = await db.select(modelColumns).from(modelProfiles)
        .innerJoin(users, eq(users.id, modelProfiles.userId))
        .innerJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id))
        .where(and(eq(modelProfiles.slug, key), modelVisible())).limit(1);
      return row ? modelSummary(row) : null;
    }
    case "photographer": {
      const [row] = await db.select(photographerColumns).from(photographerProfiles)
        .innerJoin(users, eq(users.id, photographerProfiles.userId))
        .where(and(eq(photographerProfiles.userId, key), photographerVisible())).limit(1);
      return row ? photographerSummary(row) : null;
    }
    case "brand": {
      const [row] = await db.select(brandColumns).from(brandClientProfiles)
        .innerJoin(users, eq(users.id, brandClientProfiles.userId))
        .where(and(eq(brandClientProfiles.userId, key), brandVisible())).limit(1);
      return row ? brandSummary(row) : null;
    }
  }
}

export async function publicDirectoryCountries(db: Db, type: PublicMemberType): Promise<string[]> {
  const countries = (rows: Array<{ country: string }>) => rows.map((row) => row.country).sort();
  switch (type) {
    case "agency":
      return countries(await db.selectDistinct({ country: agencyProfiles.country }).from(agencyProfiles).where(agencyListed()));
    case "model":
      return countries(await db.selectDistinct({ country: modelProfiles.country }).from(modelProfiles)
        .innerJoin(users, eq(users.id, modelProfiles.userId))
        .innerJoin(modelPrivate, eq(modelPrivate.modelProfileId, modelProfiles.id)).where(modelListed()));
    case "photographer":
      return countries(await db.selectDistinct({ country: photographerProfiles.country }).from(photographerProfiles)
        .innerJoin(users, eq(users.id, photographerProfiles.userId)).where(photographerListed()));
    case "brand":
      return countries(await db.selectDistinct({ country: brandClientProfiles.country }).from(brandClientProfiles)
        .innerJoin(users, eq(users.id, brandClientProfiles.userId)).where(brandListed()));
  }
}

export function publicDirectoryPath(type: PublicMemberType): string {
  switch (type) {
    case "agency": return "/agencies";
    case "model": return "/models";
    case "photographer": return "/photographers";
    case "brand": return "/brands";
  }
}

export function publicSummaryPath(summary: Pick<PublicSummary, "type" | "key">): string {
  return `${publicDirectoryPath(summary.type)}/${summary.key}`;
}

export function memberProfilePath(type: PublicMemberType, key: string): string {
  return `/app${publicDirectoryPath(type)}/${key}`;
}

export function summaryCapability(type: PublicMemberType): Capability {
  switch (type) {
    case "agency": return "browse_directory";
    case "model": return "browse_models";
    case "photographer": return "browse_photographers";
    case "brand": return "browse_brands";
  }
}

export type PaywallTarget = { href: string; kind: "auth" | "membership" | "application" | "apply" };

export function paywallTarget(actor: Actor | null, hasApplications: boolean, path: string): PaywallTarget {
  if (!actor) return { href: `/auth?next=${encodeURIComponent(path)}`, kind: "auth" };
  if (actor.roles.length > 0 && actor.activeRoles.length === 0) return { href: "/app/membership", kind: "membership" };
  if (actor.roles.length === 0 && hasApplications) return { href: "/app/application", kind: "application" };
  return { href: "/app/apply", kind: "apply" };
}
