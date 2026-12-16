import { and, desc, eq } from "drizzle-orm";
import type { MetadataRoute } from "next";
import { guides } from "@/content/guides";
import { getDb, schema } from "@/lib/db";
import { listedAgencyCount } from "@/lib/domain/agencies";
import { APPLICATION_PATHS } from "@/lib/domain/constants";
import { countryIndexable, cityIndexable, indexedAgencies, listedPlaces, placePath } from "@/lib/domain/places";
import { isConfigured, isIndexable } from "@/lib/env";
import { absolute } from "@/lib/seo";

/** Built on request, because listings change and the address is only known at run time. */
export const dynamic = "force-dynamic";

const latestGuideDate = [...guides].map((guide) => guide.updated).sort().at(-1);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isIndexable()) return [];
  const articles = guides.map((guide) => ({ url: absolute(`/guides/${guide.slug}`), lastModified: guide.updated }));
  if (!isConfigured()) {
    const pages = ["/", "/how-it-works", "/membership", "/trust", "/about", "/guides", "/withdraw"].map((path) => ({ url: absolute(path), ...(path === "/guides" && latestGuideDate ? { lastModified: latestGuideDate } : {}) }));
    return [...pages, ...APPLICATION_PATHS.map((path) => ({ url: absolute(path) })), ...articles];
  }
  const db = getDb();
  const [agencies, countries, listings, policies] = await Promise.all([
    indexedAgencies(db), listedPlaces(db), listedAgencyCount(db),
    db.select({ slug: schema.policyVersions.slug, publishedAt: schema.policyVersions.publishedAt })
      .from(schema.policyVersions)
      .where(and(eq(schema.policyVersions.status, "published"), eq(schema.policyVersions.legallyReviewed, true)))
      .orderBy(desc(schema.policyVersions.version)),
  ]);
  const pages = [...(listings > 0 ? ["/agencies"] : []), "/how-it-works", "/membership", "/trust", "/about", "/guides", "/withdraw"]
    .map((path) => ({ url: absolute(path), ...(path === "/guides" && latestGuideDate ? { lastModified: latestGuideDate } : {}) }));
  const places = countries.flatMap((country) => [
    ...(countryIndexable(country) ? [placePath(country)] : []),
    ...country.cities.filter(cityIndexable).map((city) => placePath(country, city)),
  ]);
  const seen = new Set<string>();
  const reviewed = policies.filter((policy) => (seen.has(policy.slug) ? false : (seen.add(policy.slug), true)));
  return [
    { url: absolute("/") }, ...pages, ...APPLICATION_PATHS.map((path) => ({ url: absolute(path) })), ...articles,
    ...reviewed.map((policy) => ({ url: absolute(`/legal/${policy.slug}`), ...(policy.publishedAt ? { lastModified: policy.publishedAt } : {}) })),
    ...places.map((path) => ({ url: absolute(path) })),
    ...agencies.map((agency) => ({ url: absolute(`/agencies/${agency.slug}`), lastModified: agency.updatedAt })),
  ];
}
