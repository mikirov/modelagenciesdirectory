import type { Metadata } from "next";
import { siteUrl } from "./env";

export const absolute = (path: string) => `${siteUrl()}${path}`;

/** For descriptions taken from longer text: ends at a whole word, within what search results show. */
export function shorten(text: string, max = 155): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).replace(/[\s,.;:]*\S*$/, "")}…`;
}

/** Which share picture a page uses. Its words are looked up on the server, so nobody can put their own into it. */
export interface ShareCard { kind: "page" | "guide" | "policy" | "agency" | "place"; slug: string; title: string }

const CARD = { width: 1200, height: 630 };
const card = (share?: ShareCard) => share
  ? { url: absolute(`/og/${share.kind}/${share.slug}`), type: "image/png", ...CARD, alt: `“${share.title}” in black serif letters on ivory, under the MAD. logo` }
  : { url: absolute("/brand/share.png"), type: "image/png", ...CARD, alt: "The MAD. logo: Model Agencies Directory by VÈLISHE Model Management, in black on ivory" };

/** Title, description, canonical address and sharing details from one place, so they never disagree. */
export function pageMetadata({ title, description, path, type = "website", index = true, share, updated }: {
  title: string; description: string; path: string; type?: "website" | "article"; index?: boolean; share?: ShareCard; updated?: string;
}): Metadata {
  const image = card(share);
  return {
    title, description,
    alternates: { canonical: path },
    openGraph: {
      title, description, url: path, siteName: "MAD. Model Agencies Directory", locale: "en", images: [image],
      ...(type === "article" ? { type, ...(updated ? { publishedTime: updated, modifiedTime: updated } : {}) } : { type }),
    },
    twitter: { card: "summary_large_image", title, description, images: [{ url: image.url, alt: image.alt }] },
    ...(index ? {} : { robots: { index: false, follow: true } }),
  };
}

export const organizationId = () => absolute("/#organization");

export const siteGraph = () => ({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization", "@id": organizationId(), name: "MAD. Model Agencies Directory", alternateName: ["MAD.", "Model Agencies Directory"], url: absolute("/"),
      logo: { "@type": "ImageObject", url: absolute("/brand/icon-512.png"), width: 512, height: 512 }, slogan: "Transparency. Reputation. Accountability.",
      founder: { "@type": "Organization", name: "VÈLISHE Model Management", url: "https://www.velishemodelmanagement.com" },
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

export const faqPage = (items: Array<{ q: string; a: string }>) => ({
  "@context": "https://schema.org", "@type": "FAQPage",
  mainEntity: items.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
});
