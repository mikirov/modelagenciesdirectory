import type { Metadata } from "next";
import { entity } from "./entity";
import { siteUrl } from "./env";

export const absolute = (path: string) => `${siteUrl()}${path}`;

/** For descriptions taken from longer text: ends at a whole word, within what search results show. */
export function shorten(text: string, max = 155): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).replace(/[\s,.;:]*\S*$/, "")}…`;
}

/** Which share picture a page uses. Its words are looked up on the server, so nobody can put their own into it. */
export interface ShareCard { kind: "page" | "guide" | "policy" | "agency" | "model" | "photographer" | "brand" | "place"; slug: string; title: string }

const CARD = { width: 1200, height: 630 };
const card = (share?: ShareCard) => share
  ? { url: absolute(`/og/${share.kind}/${share.slug}`), type: "image/png", ...CARD, alt: `“${share.title}” in black serif letters on ivory, under the MAD. logo` }
  : { url: absolute("/brand/share.png"), type: "image/png", ...CARD, alt: "The MAD. logo: Model Agencies Directory by VÈLISHE Model Management, in black on ivory" };

/** Words that describe the site itself; a page adds its own in front of them. */
export const DEFAULT_KEYWORDS = [
  "model agency directory", "modelling agencies", "modeling agencies", "model agency reviews",
  "modelling agency Bulgaria", "model agencies by country", "MAD.",
];

/** Title, description, canonical address and sharing details from one place, so they never disagree. */
export function pageMetadata({ title, description, path, type = "website", index = true, share, updated, keywords, absoluteTitle = false, languages, locale = "en_GB" }: {
  title: string; description: string; path: string; type?: "website" | "article"; index?: boolean; share?: ShareCard; updated?: string; keywords?: string[]; absoluteTitle?: boolean;
  /** Other language versions of the same page, for hreflang, such as { en: "/legal/terms", bg: "/legal/terms/bg" }. */
  languages?: Record<string, string>; locale?: string;
}): Metadata {
  const image = card(share);
  const text = shorten(description);
  return {
    title: absoluteTitle ? { absolute: title } : title, description: text, keywords: [...new Set([...(keywords ?? []), ...DEFAULT_KEYWORDS])],
    alternates: { canonical: path, ...(languages ? { languages } : {}) },
    openGraph: {
      title, description: text, url: path, siteName: "MAD. Model Agencies Directory", locale, images: [image],
      ...(type === "article" ? { type, ...(updated ? { publishedTime: updated, modifiedTime: updated } : {}) } : { type }),
    },
    twitter: { card: "summary_large_image", title, description: text, images: [{ url: image.url, alt: image.alt }] },
    ...(index ? {} : { robots: { index: false, follow: true } }),
  };
}

export const organizationId = () => absolute("/#organization");

const logo = () => ({ "@type": "ImageObject", url: absolute("/brand/icon-512.png"), width: 512, height: 512 });

export const publisherRef = () => ({ "@id": organizationId(), "@type": "Organization", name: "MAD. Model Agencies Directory", logo: logo() });

export const siteGraph = () => ({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization", "@id": organizationId(), name: "MAD. Model Agencies Directory", alternateName: ["MAD.", "Model Agencies Directory"], legalName: entity.legalName, taxID: entity.uic,
      url: absolute("/"), logo: logo(), slogan: "Transparency. Reputation. Accountability.",
      address: { "@type": "PostalAddress", streetAddress: entity.street, postalCode: entity.postalCode, addressLocality: entity.city, addressCountry: entity.countryCode },
      contactPoint: [{ "@type": "ContactPoint", contactType: "customer support", email: entity.email, telephone: entity.phone, availableLanguage: ["English", "Bulgarian"] }],
      founder: { "@type": "Organization", name: "VÈLISHE Model Management", url: entity.agencyUrl },
      sameAs: [entity.agencyUrl, entity.registryUrl],
    },
    {
      "@type": "WebSite", "@id": absolute("/#website"), name: "MAD. Model Agencies Directory", alternateName: "MAD.", url: absolute("/"), publisher: { "@id": organizationId() }, inLanguage: "en",
      potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${absolute("/agencies")}?q={search_term_string}` }, "query-input": "required name=search_term_string" },
    },
  ],
});

export const breadcrumbs = (items: Array<{ name: string; path: string }>) => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, name: item.name, item: absolute(item.path) })),
});

export const webPage = (name: string, description: string, path: string) => ({
  "@context": "https://schema.org", "@type": "WebPage", name, description, url: absolute(path), inLanguage: "en",
});
