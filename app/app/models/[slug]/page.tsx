import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ClaimCta } from "@/components/directory/claim-cta";
import { ReportButton } from "@/components/directory/report-button";
import { ReputationPanel } from "@/components/directory/reputation-panel";
import { ReviewCard } from "@/components/directory/review-card";
import { ButtonLink } from "@/components/ui/button";
import { Chip, Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { modelBySlug, provenCampaigns } from "@/lib/domain/models";
import { claimCtaHrefFor } from "@/lib/domain/profile-claim-links";
import { publishedReviews } from "@/lib/domain/published-reviews";
import { can } from "@/lib/permissions/check";
import { linkLabel } from "@/lib/ui/links";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.models"))("title") };
}

export default async function ModelPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor, settings } = await requireCapability("browse_models");
  const db = getDb();
  const model = await modelBySlug(db, actor, settings, slug);
  if (!model) notFound();
  const claimHref = await claimCtaHrefFor(db, "model", slug, actor);
  const [t, d, labels, campaigns, reviews] = await Promise.all([
    getTranslations("profile.models"), getTranslations("directory"), getTranslations("labels"), provenCampaigns(db, model.id), model.reputation ? publishedReviews(db, "model", model.id) : null,
  ]);
  const external = (href: string) => <a className="link" href={href} target="_blank" rel="noopener noreferrer nofollow">{linkLabel(href)}</a>;
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/app/models">{t("back")}</Link>} title={model.professionalName}
        intro={<>{[model.city, countryName(model.country)].filter(Boolean).join(", ")}{model.synthetic ? <span className="ml-3"><Chip>{d("synthetic")}</Chip></span> : null}</>}
        actions={<>{!model.archived && can(actor, "review_model", settings) ? <ButtonLink href={`/app/relationships/new?model=${model.id}`}>{t("review")}</ButtonLink> : null}<ReportButton subjectType="model" subjectId={model.id} /></>}
      />
      <div className="space-y-6">
        {model.archived ? <Notice title={d("profile.archivedTitle")}>{d("profile.archivedBody")}</Notice> : null}
        <ClaimCta href={claimHref} namespace="member.profileClaim" />
        <div className="grid items-start gap-6 lg:grid-cols-[17rem_1fr]">
          {model.profileImageFileId ? <img src={`/api/media/${model.profileImageFileId}`} alt={t("photoAlt", { name: model.professionalName })} width={272} height={340} className="aspect-[4/5] w-full bg-sunken object-cover" /> : <div className="grid aspect-[4/5] place-items-center bg-sunken text-sm text-soft">{t("noImage")}</div>}
          <Panel>
            <Details items={[
              model.bio ? { label: t("about"), value: <span className="whitespace-pre-line">{model.bio}</span> } : null,
              { label: t("experience"), value: <span className="whitespace-pre-line">{model.experience}</span> },
              model.portfolioUrl ? { label: t("portfolio"), value: external(model.portfolioUrl) } : null,
              model.instagramUrl ? { label: t("instagram"), value: external(model.instagramUrl) } : null,
            ]} />
          </Panel>
        </div>
        <Panel title={t("campaigns")} intro={t("campaignsIntro")}>
          {campaigns.length === 0 ? <p className="text-soft">{t("noCampaigns")}</p> : (
            <ul className="divide-y divide-line">
              {campaigns.map((item) => <li key={item.id} className="figures flex flex-wrap justify-between gap-4 py-3"><span>{item.title}{item.brand ? `, ${item.brand}` : ""}</span><span className="text-soft">{labels(`job.${item.category}`)}, {item.year}</span></li>)}
            </ul>
          )}
        </Panel>
        <Panel title={t("conduct")}>
          {!model.reputation ? <p className="text-soft">{t("reviewsHidden")}</p> : <ReputationPanel reputation={model.reputation} minimum={settings["reputation.minimum_reviews"]} />}
        </Panel>
        {reviews ? <Panel title={d("profile.publishedReviews")}>{reviews.length === 0 ? <p className="text-soft">{t("noReviews")}</p> : reviews.map((review) => <ReviewCard key={review.id} review={review} actions={<ReportButton subjectType="model_review" subjectId={review.id} />} />)}</Panel> : null}
      </div>
    </>
  );
}
