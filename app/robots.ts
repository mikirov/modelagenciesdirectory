import type { MetadataRoute } from "next";
import { isIndexable } from "@/lib/env";
import { absolute } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  if (!isIndexable()) return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: ["/", "/api/media/", "/apply"], disallow: ["/app/", "/admin", "/guardian", "/api/", "/design"] }, sitemap: absolute("/sitemap.xml") };
}
