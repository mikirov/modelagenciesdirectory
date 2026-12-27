import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AgencyProfileView } from "@/components/directory/agency-profile";
import { ReportButton } from "@/components/directory/report-button";
import { OpButton } from "@/components/form/op-button";
import { ButtonLink } from "@/components/ui/button";
import { BookmarkIcon } from "@/components/ui/icons";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { hiddenFrom } from "@/lib/domain/blocks";
import { agencyBySlug, recordView, savedAgencyIds } from "@/lib/domain/agencies";
import { claimCtaHrefFor } from "@/lib/domain/profile-claim-links";
import { isAgencyInviteOnly, isOwnApplicationAgency } from "@/lib/domain/profile-claims";
import { publishedReviews } from "@/lib/domain/published-reviews";
import { can } from "@/lib/permissions/check";

type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("directory"))("title") };
}

export default async function MemberAgencyPage({ params }: Props) {
  const { slug } = await params;
  const { actor, settings } = await requireCapability("browse_directory");
  const db = getDb();
  const agency = await agencyBySlug(db, slug, settings, await hiddenFrom(db, actor));
  if (!agency) notFound();
  const [profileClaimHref, inviteOnly, ownApplicationAgency] = await Promise.all([
    claimCtaHrefFor(db, "agency", slug, actor), isAgencyInviteOnly(db, agency.id), isOwnApplicationAgency(db, agency.id, actor.userId),
  ]);
  const own = actor.agencyIds.includes(agency.id);
  const [t, reviews, saved] = await Promise.all([
    getTranslations("directory.profile"),
    can(actor, "read_agency_reviews", settings) ? publishedReviews(db, "agency", agency.id) : null,
    savedAgencyIds(db, actor.userId),
  ]);
  if (!own) await recordView(db, actor.userId, agency.id);
  const isSaved = saved.includes(agency.id);
  const mayReview = !own && !agency.archived && can(actor, "review_agency", settings);
  return (
    <AgencyProfileView
      agency={agency} reviews={reviews} minimum={settings["reputation.minimum_reviews"]} backHref="/app/agencies"
      claimHref={!profileClaimHref && !inviteOnly && !ownApplicationAgency && !agency.archived && can(actor, "claim_agency", settings) ? `/app/agencies/${slug}/claim` : undefined}
      profileClaimHref={profileClaimHref}
      actions={
        <>
          <OpButton action={`/api/v1/agencies/${agency.id}/save`} method={isSaved ? "DELETE" : "POST"} label={isSaved ? t("saved") : t("save")} icon={<BookmarkIcon filled={isSaved} className="size-4" />} />
          {mayReview ? <ButtonLink href={`/app/relationships/new?agency=${agency.id}`}>{t("review")}</ButtonLink> : null}
          <ReportButton subjectType="agency" subjectId={agency.id} />
        </>
      }
      reviewActions={(review) => <ReportButton subjectType="agency_review" subjectId={review.id} />}
    />
  );
}
