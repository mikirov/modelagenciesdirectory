import type { Metadata } from "next";
import { siteUrl } from "./env";

export const absolute = (path: string) => `${siteUrl()}${path}`;

/** Title, description, canonical address and sharing details from one place, so they never disagree. */
export function pageMetadata({ title, description, path, type = "website", index = true }: { title: string; description: string; path: string; type?: "website" | "article"; index?: boolean }): Metadata {
  return {
    title, description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, type, siteName: "MAD. Model Agencies Directory", locale: "en" },
    twitter: { card: "summary_large_image", title, description },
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
