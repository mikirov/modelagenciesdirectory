import type { MetadataRoute } from "next";
import { guides } from "@/content/guides";
import { getDb } from "@/lib/db";
import { indexedAgencies, listedPlaces, PLACE_MINIMUM, placePath } from "@/lib/domain/places";
import { isConfigured } from "@/lib/env";
import { absolute } from "@/lib/seo";

/** Built on request, because listings change and the address is only known at run time. */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = ["/", ...(isConfigured() ? ["/agencies"] : []), "/how-it-works", "/membership", "/trust", "/about", "/guides", "/withdraw"].map((path) => ({ url: absolute(path) }));
  const articles = guides.map((guide) => ({ url: absolute(`/guides/${guide.slug}`), lastModified: guide.updated }));
  if (!isConfigured()) return [...pages, ...articles];
  const [agencies, countries] = await Promise.all([indexedAgencies(getDb()), listedPlaces(getDb())]);
  const places = countries.flatMap((country) => [
    ...(country.indexed >= PLACE_MINIMUM ? [placePath(country)] : []),
    ...country.cities.filter((city) => city.indexed >= PLACE_MINIMUM).map((city) => placePath(country, city)),
  ]);
  return [...pages, ...articles, ...places.map((path) => ({ url: absolute(path) })), ...agencies.map((agency) => ({ url: absolute(`/agencies/${agency.slug}`), lastModified: agency.updatedAt }))];
}
