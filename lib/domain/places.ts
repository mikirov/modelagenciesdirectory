import "server-only";
import { and, count, eq, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyProfiles } from "@/lib/db/schema";
import { countryName } from "./countries";
import { slugify } from "./slug";

/** A page with fewer listings than this has little to offer a searcher, so it stays out of search results. */
export const PLACE_MINIMUM = 3;

export const countryIndexable = (country: CountryPlace) => country.indexed >= PLACE_MINIMUM;

export interface Place { slug: string; name: string; count: number; indexed: number }
export interface CountryPlace extends Place { code: string }

/** Countries that have listings. Example listings count for visitors but never for search engines. */
export async function listedPlaces(db: Db): Promise<CountryPlace[]> {
  const rows = await db.select({ country: agencyProfiles.country, synthetic: agencyProfiles.synthetic, n: count() })
    .from(agencyProfiles).where(and(eq(agencyProfiles.listed, true), isNull(agencyProfiles.archivedAt))).groupBy(agencyProfiles.country, agencyProfiles.synthetic);
  const countries = new Map<string, CountryPlace>();
  for (const row of rows) {
    const name = countryName(row.country);
    const country = countries.get(row.country) ?? { code: row.country, slug: slugify(name), name, count: 0, indexed: 0 };
    countries.set(row.country, country);
    country.count += row.n;
    if (!row.synthetic) country.indexed += row.n;
  }
  return [...countries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export const placePath = (country: { slug: string }) => `/agencies/in/${country.slug}`;

/** A listed country by its address, or null. City segments are not public places. */
export async function findPlace(db: Db, countrySlug: string | undefined, citySlug?: string) {
  if (citySlug) return null;
  const country = (await listedPlaces(db)).find((item) => item.slug === countrySlug);
  return country ? { country, name: country.name, path: placePath(country) } : null;
}
