import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { agencyProfiles } from "@/lib/db/schema";
import { countryName } from "./countries";
import { slugify } from "./slug";

/** A page with fewer listings than this has little to offer a searcher, so it stays out of search results. */
export const PLACE_MINIMUM = 3;

/** A country page that repeats the only city page below it adds nothing, so it needs a second city. */
export const countryIndexable = (country: CountryPlace) => country.indexed >= PLACE_MINIMUM && country.cities.length > 1;

export const cityIndexable = (city: Place) => city.indexed >= PLACE_MINIMUM;

export interface Place { slug: string; name: string; count: number; indexed: number; spellings: string[] }
export interface CountryPlace extends Place { code: string; cities: Place[] }

/** Countries and cities that have listings. Example listings count for visitors but never for search engines. */
export async function listedPlaces(db: Db): Promise<CountryPlace[]> {
  const rows = await db.select({ country: agencyProfiles.country, city: agencyProfiles.city, synthetic: agencyProfiles.synthetic, n: count() })
    .from(agencyProfiles).where(eq(agencyProfiles.listed, true)).groupBy(agencyProfiles.country, agencyProfiles.city, agencyProfiles.synthetic);
  const countries = new Map<string, CountryPlace>();
  for (const row of rows) {
    const name = countryName(row.country);
    const country = countries.get(row.country) ?? { code: row.country, slug: slugify(name), name, count: 0, indexed: 0, spellings: [], cities: [] };
    countries.set(row.country, country);
    const slug = slugify(row.city);
    // "São Paulo" and "Sao Paulo" are the same place.
    let city = country.cities.find((item) => item.slug === slug);
    if (!city) country.cities.push((city = { slug, name: row.city, count: 0, indexed: 0, spellings: [] }));
    if (!city.spellings.includes(row.city)) city.spellings.push(row.city);
    for (const place of [country, city]) {
      place.count += row.n;
      if (!row.synthetic) place.indexed += row.n;
    }
  }
  const byName = (a: Place, b: Place) => a.name.localeCompare(b.name);
  return [...countries.values()].map((country) => ({ ...country, cities: country.cities.sort(byName) })).sort(byName);
}

export const placePath = (country: { slug: string }, city?: { slug: string }) => `/agencies/in/${country.slug}${city ? `/${city.slug}` : ""}`;

/** A listed country or city by its address, or null. */
export async function findPlace(db: Db, countrySlug: string | undefined, citySlug: string | undefined) {
  const country = (await listedPlaces(db)).find((item) => item.slug === countrySlug);
  if (!country) return null;
  if (!citySlug) return { country, city: null, place: country, name: country.name, path: placePath(country) };
  const city = country.cities.find((item) => item.slug === citySlug);
  return city ? { country, city, place: city, name: `${city.name}, ${country.name}`, path: placePath(country, city) } : null;
}

/** Agencies that search engines may list. */
export const indexedAgencies = (db: Db) =>
  db.select({ slug: agencyProfiles.slug, updatedAt: agencyProfiles.updatedAt }).from(agencyProfiles)
    .where(and(eq(agencyProfiles.listed, true), eq(agencyProfiles.synthetic, false))).orderBy(asc(agencyProfiles.slug)).limit(45_000);
