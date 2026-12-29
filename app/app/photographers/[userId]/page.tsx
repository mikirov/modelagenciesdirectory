import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ClaimCta } from "@/components/directory/claim-cta";
import { ReportButton } from "@/components/directory/report-button";
import { ReputationPanel } from "@/components/directory/reputation-panel";
import { ReviewCard } from "@/components/directory/review-card";
import { ButtonLink } from "@/components/ui/button";
import { Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { photographerByUserId } from "@/lib/domain/photographers";
import { claimCtaHrefFor } from "@/lib/domain/profile-claim-links";
import { publishedReviews } from "@/lib/domain/published-reviews";
import { reputationOf } from "@/lib/domain/reputation";
import { can } from "@/lib/permissions/check";
import { linkLabel } from "@/lib/ui/links";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.photographers"))("title") };
}

export default async function PhotographerPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const { actor, settings } = await requireCapability("browse_photographers");
  const db = getDb();
  const photographer = await photographerByUserId(db, actor, settings, userId);
  if (!photographer) notFound();
  const claimHref = await claimCtaHrefFor(db, "photographer", userId, actor);
  const [t, d, reviews] = await Promise.all([
    getTranslations("profile.photographers"), getTranslations("directory.profile"), publishedReviews(db, "photographer", userId),
  ]);
  const reputation = (await reputationOf(db, "photographer", [userId], settings["reputation.minimum_reviews"])).get(userId) ?? null;
  const external = (href: string) => <a className="link" href={href} target="_blank" rel="noopener noreferrer nofollow">{linkLabel(href)}</a>;
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/app/photographers">{t("back")}</Link>}
        title={photographer.professionalName}
        intro={[photographer.city, countryName(photographer.country)].filter(Boolean).join(", ")}
        actions={<>{!photographer.archived && can(actor, "review_photographer", settings) ? <ButtonLink href={`/app/relationships/new?photographer=${userId}`}>{t("review")}</ButtonLink> : null}<ReportButton subjectType="photographer" subjectId={userId} /></>}
      />
      {photographer.archived ? <div className="mb-6"><Notice title={d("archivedTitle")}>{d("archivedBody")}</Notice></div> : null}
      {claimHref ? <div className="mb-6"><ClaimCta href={claimHref} namespace="member.profileClaim" /></div> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[17rem_1fr]">
        {photographer.profileImageFileId ? (
          <img src={`/api/media/${photographer.profileImageFileId}`} alt={t("photoAlt", { name: photographer.professionalName })} width={272} height={340} className="aspect-[4/5] w-full bg-sunken object-cover" />
        ) : (
          <div className="grid aspect-[4/5] place-items-center bg-sunken text-sm text-soft">{t("noImage")}</div>
        )}
        <Panel title={t("details")}>
          <Details items={[
            { label: t("portfolio"), value: external(photographer.portfolioUrl) },
            photographer.hasVerifiedRelationship ? { label: t("relationship"), value: t("verifiedRelationship") } : null,
          ]} />
        </Panel>
      </div>
      <div className="mt-6 space-y-6">
        <Panel title={t("details")}>
          {reputation ? <ReputationPanel reputation={reputation} minimum={settings["reputation.minimum_reviews"]} /> : null}
        </Panel>
        <Panel title={d("publishedReviews")}>
          {reviews.length === 0 ? <p className="text-soft">{t("noReviews")}</p> : reviews.map((review) => <ReviewCard key={review.id} review={review} actions={<ReportButton subjectType="photographer_review" subjectId={review.id} />} />)}
        </Panel>
      </div>
    </>
  );
}
