import "server-only";
import { and, asc, count, desc, eq, ilike, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { brandClientProfiles, userRoles, users } from "@/lib/db/schema";
import { authorize, type Actor } from "@/lib/permissions/check";
import type { Settings } from "./settings";

export const BRAND_SORTS = ["name", "newest"] as const;
export const BRANDS_PER_PAGE = 24;

export const brandFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  country: z.string().length(2).optional(),
  sort: z.enum(BRAND_SORTS).default("name"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type BrandFilter = z.input<typeof brandFilterSchema>;

export interface PublicBrand {
  userId: string;
  companyName: string;
  country: string;
  website: string | null;
  representativeName: string;
  position: string;
  profileImageFileId: string | null;
  createdAt: Date;
}

const like = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

const visibleBrand = and(
  sql`exists (select 1 from ${users} u where u.id = ${brandClientProfiles.userId} and u.suspended_at is null)`,
  sql`exists (select 1 from ${userRoles} ur where ur.user_id = ${brandClientProfiles.userId} and ur.role = 'brand_client' and ur.revoked_at is null)`,
);

const columns = {
  userId: brandClientProfiles.userId,
  companyName: brandClientProfiles.companyName,
  country: brandClientProfiles.country,
  website: brandClientProfiles.website,
  representativeName: brandClientProfiles.representativeName,
  position: brandClientProfiles.position,
  profileImageFileId: brandClientProfiles.profileImageFileId,
  createdAt: brandClientProfiles.createdAt,
};

function filterConditions(filter: BrandFilter): Array<SQL | undefined> {
  return [
    filter.q ? ilike(brandClientProfiles.companyName, like(filter.q)) : undefined,
    filter.country ? eq(brandClientProfiles.country, filter.country) : undefined,
  ];
}

function orderBy(filter: BrandFilter): SQL[] {
  return filter.sort === "newest"
    ? [desc(brandClientProfiles.createdAt), asc(brandClientProfiles.companyName)]
    : [asc(brandClientProfiles.companyName), asc(brandClientProfiles.userId)];
}

export async function searchBrands(db: Db, actor: Actor, settings: Settings, filter: BrandFilter): Promise<{ rows: PublicBrand[]; total: number }> {
  authorize(actor, "browse_brands", settings);
  const where = and(visibleBrand, ...filterConditions(filter));
  const current = typeof filter.page === "number" ? filter.page : 1;
  const [rows, [total]] = await Promise.all([
    db.select(columns).from(brandClientProfiles).where(where).orderBy(...orderBy(filter)).limit(BRANDS_PER_PAGE).offset((current - 1) * BRANDS_PER_PAGE),
    db.select({ n: count() }).from(brandClientProfiles).where(where),
  ]);
  return { rows, total: total?.n ?? 0 };
}

export async function brandByUserId(db: Db, actor: Actor, settings: Settings, userId: string): Promise<PublicBrand | null> {
  authorize(actor, "browse_brands", settings);
  const [row] = await db.select(columns).from(brandClientProfiles)
    .where(and(eq(brandClientProfiles.userId, userId), visibleBrand)).limit(1);
  return row ?? null;
}

export async function listedBrandCountries(db: Db): Promise<string[]> {
  return (await db.selectDistinct({ country: brandClientProfiles.country }).from(brandClientProfiles).where(visibleBrand)).map((row) => row.country);
}
