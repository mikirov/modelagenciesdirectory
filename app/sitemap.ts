import { and, desc, eq } from "drizzle-orm";
import type { MetadataRoute } from "next";
import { guides } from "@/content/guides";
import { getDb, schema } from "@/lib/db";
import { APPLICATION_PATHS } from "@/lib/domain/constants";
import { countryIndexable, listedPlaces, placePath } from "@/lib/domain/places";
import { PUBLIC_MEMBER_TYPES, publicDirectoryPath, searchPublicDirectory } from "@/lib/domain/public-directory";
import { isConfigured, isIndexable } from "@/lib/env";
import { absolute } from "@/lib/seo";

/** Built on request, because listings change and the address is only known at run time. */
export const dynamic = "force-dynamic";

const latestGuideDate = [...guides].map((guide) => guide.updated).sort().at(-1);
const staticPaths = ["/how-it-works", "/membership", "/trust", "/about", "/guides", "/withdraw", "/withdraw/bg"];
const staticPages = () => staticPaths.map((path) => ({ url: absolute(path), ...(path === "/guides" && latestGuideDate ? { lastModified: latestGuideDate } : {}) }));

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isIndexable()) return [];
  const articles = guides.map((guide) => ({ url: absolute(`/guides/${guide.slug}`), lastModified: guide.updated }));
  if (!isConfigured()) {
    return [{ url: absolute("/") }, ...staticPages(), ...APPLICATION_PATHS.map((path) => ({ url: absolute(path) })), ...articles];
  }
  const db = getDb();
  const [countries, directories, policies] = await Promise.all([
    listedPlaces(db),
    Promise.all(PUBLIC_MEMBER_TYPES.map(async (type) => ({ path: publicDirectoryPath(type), total: (await searchPublicDirectory(db, type, { page: 1 })).total }))),
    db.select({ slug: schema.policyVersions.slug, publishedAt: schema.policyVersions.publishedAt })
      .from(schema.policyVersions)
      .where(and(eq(schema.policyVersions.status, "published"), eq(schema.policyVersions.legallyReviewed, true)))
      .orderBy(desc(schema.policyVersions.version)),
  ]);
  const pages = [...directories.filter((directory) => directory.total > 0).map((directory) => directory.path), ...staticPaths]
    .map((path) => ({ url: absolute(path), ...(path === "/guides" && latestGuideDate ? { lastModified: latestGuideDate } : {}) }));
  const places = countries.filter(countryIndexable).map((country) => placePath(country));
  const seen = new Set<string>();
  const reviewed = policies.filter((policy) => (seen.has(policy.slug) ? false : (seen.add(policy.slug), true)));
  return [
    { url: absolute("/") }, ...pages, ...APPLICATION_PATHS.map((path) => ({ url: absolute(path) })), ...articles,
    ...reviewed.map((policy) => ({ url: absolute(`/legal/${policy.slug}`), ...(policy.publishedAt ? { lastModified: policy.publishedAt } : {}) })),
    ...places.map((path) => ({ url: absolute(path) })),
  ];
}
