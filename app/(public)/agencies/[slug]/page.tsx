import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { AgencyProfileView } from "@/components/directory/agency-profile";
import { JsonLd } from "@/components/site/json-ld";
import { getActor, getSettings } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { agencyBySlug } from "@/lib/domain/agencies";
import { countryName } from "@/lib/domain/countries";
import { placePath } from "@/lib/domain/places";
import { publishedReviews } from "@/lib/domain/published-reviews";
import { slugify } from "@/lib/domain/slug";
import { isConfigured } from "@/lib/env";
import { absolute, breadcrumbs, pageMetadata, shorten } from "@/lib/seo";
import { can } from "@/lib/permissions/check";

type Props = { params: Promise<{ slug: string }> };
const load = cache(async (slug: string) => (isConfigured() ? agencyBySlug(getDb(), slug, await getSettings()) : null));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const agency = await load((await params).slug);
  if (!agency) return { robots: { index: false } };
  const [labels, t] = await Promise.all([getTranslations("labels.agencyKind"), getTranslations("directory.profile")]);
  return pageMetadata({
    title: t("metaTitle", { name: agency.name, city: agency.city }), path: `/agencies/${agency.slug}`,
    index: !agency.synthetic && (agency.description.trim().length > 0 || agency.reputation.count > 0),
    keywords: [agency.name, agency.kind === "mother" ? "mother agency" : "local agency", `${agency.city} modelling agency`, `${countryName(agency.country)} modelling agencies`],
    share: { kind: "agency", slug: agency.slug, title: agency.name },
    description: shorten(`${labels(agency.kind)}, ${agency.city}, ${countryName(agency.country)}. ${agency.description} ${t("metaFallback")}`),
  });
}

export default async function AgencyPage({ params }: Props) {
  const { slug } = await params;
  const [actor, settings, agency] = await Promise.all([getActor(), getSettings(), load(slug)]);
  if (!agency) notFound();
  // Members get the fuller version of the same page.
  if (can(actor, "browse_directory", settings)) redirect(`/app/agencies/${slug}`);
  const reviews = settings["visibility.public_agency_reviews"] === "full" ? await publishedReviews(getDb(), "agency", agency.id) : null;
  const apply = `/app/apply?agency=${encodeURIComponent(slug)}`;
  const t = await getTranslations("directory");
  const { average, count } = agency.reputation;
  const country = { name: countryName(agency.country), path: placePath({ slug: slugify(countryName(agency.country)) }) };
  return (
    <div className="mx-auto max-w-[84rem] px-5 py-10 md:px-10 md:py-14">
      <JsonLd data={breadcrumbs([{ name: t("title"), path: "/agencies" }, country, { name: agency.name, path: `/agencies/${agency.slug}` }])} />
      {agency.synthetic ? null : (
        <JsonLd data={{
          "@context": "https://schema.org", "@type": "Organization", "@id": absolute(`/agencies/${agency.slug}#agency`), name: agency.name, url: agency.website ?? absolute(`/agencies/${agency.slug}`),
          ...(agency.description ? { description: agency.description } : {}), ...(agency.logoFileId ? { logo: absolute(`/api/media/${agency.logoFileId}`) } : {}), ...(agency.instagram ? { sameAs: [agency.instagram] } : {}),
          address: { "@type": "PostalAddress", addressLocality: agency.city, addressCountry: agency.country },
          // Only a score that visitors can see on this page.
          ...(average !== null ? { aggregateRating: { "@type": "AggregateRating", ratingValue: average.toFixed(1), ratingCount: count, bestRating: 5, worstRating: 1 } } : {}),
        }} />
      )}
      <AgencyProfileView
        agency={agency} reviews={reviews} minimum={settings["reputation.minimum_reviews"]} backHref="/agencies"
        claimHref={can(actor, "claim_agency", settings) ? `/app/agencies/${slug}/claim` : actor ? apply : `/sign-up?next=${encodeURIComponent(apply)}`}
      />
    </div>
  );
}
