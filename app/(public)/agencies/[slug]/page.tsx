import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { AgencyProfileView } from "@/components/directory/agency-profile";
import { getActor, getSettings } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { agencyBySlug } from "@/lib/domain/agencies";
import { countryName } from "@/lib/domain/countries";
import { publishedReviews } from "@/lib/domain/published-reviews";
import { isConfigured } from "@/lib/env";
import { can } from "@/lib/permissions/check";

type Props = { params: Promise<{ slug: string }> };
const load = cache(async (slug: string) => (isConfigured() ? agencyBySlug(getDb(), slug, await getSettings()) : null));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const agency = await load((await params).slug);
  if (!agency) return { robots: { index: false } };
  const labels = await getTranslations("labels.agencyKind");
  return {
    title: agency.name,
    description: `${labels(agency.kind)}, ${agency.city}, ${countryName(agency.country)}. ${agency.description}`.slice(0, 155),
    alternates: { canonical: `/agencies/${agency.slug}` },
    robots: agency.synthetic ? { index: false } : undefined,
  };
}

export default async function AgencyPage({ params }: Props) {
  const { slug } = await params;
  const [actor, settings, agency] = await Promise.all([getActor(), getSettings(), load(slug)]);
  if (!agency) notFound();
  // Members get the fuller version of the same page.
  if (can(actor, "browse_directory", settings)) redirect(`/app/agencies/${slug}`);
  const reviews = settings["visibility.public_agency_reviews"] === "full" ? await publishedReviews(getDb(), "agency", agency.id) : null;
  const apply = `/app/apply?agency=${encodeURIComponent(slug)}`;
  return (
    <div className="mx-auto max-w-[84rem] px-5 py-10 md:px-10 md:py-14">
      <AgencyProfileView
        agency={agency} reviews={reviews} minimum={settings["reputation.minimum_reviews"]} backHref="/agencies"
        claimHref={can(actor, "claim_agency", settings) ? `/app/agencies/${slug}/claim` : actor ? apply : `/sign-up?next=${encodeURIComponent(apply)}`}
      />
    </div>
  );
}
