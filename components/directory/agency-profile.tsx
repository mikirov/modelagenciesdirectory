import { getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, Chip, Details, Notice, Panel } from "@/components/ui/primitives";
import { ButtonLink } from "@/components/ui/button";
import type { PublicAgency } from "@/lib/domain/agencies";
import { countryName } from "@/lib/domain/countries";
import type { JobCategory } from "@/lib/domain/constants";
import type { PublishedReview } from "@/lib/domain/published-reviews";
import { dateFormat } from "@/lib/i18n/format";
import { ClaimCta } from "./claim-cta";
import { ReputationPanel } from "./reputation-panel";
import { ReviewCard } from "./review-card";
import { linkLabel } from "@/lib/ui/links";

export async function AgencyProfileView({
  agency, reviews, minimum, backHref, actions, claimHref, profileClaimHref, reviewActions,
}: {
  agency: PublicAgency;
  /** null when this visitor may not read full reviews. */
  reviews: PublishedReview[] | null;
  minimum: number;
  backHref: string;
  actions?: ReactNode;
  claimHref?: string;
  profileClaimHref?: string;
  reviewActions?: (review: PublishedReview) => ReactNode;
}) {
  const [t, labels, format] = await Promise.all([getTranslations("directory"), getTranslations("labels"), dateFormat()]);
  const state = agency.businessVerified ? "verified" : agency.claimed ? "claimed" : "unclaimed";
  const arrangements = [agency.offersOnStay ? t("onStay") : null, agency.offersDirectBooking ? t("direct") : null].filter(Boolean).join(", ");
  const external = (href: string) => <a className="link" href={href} target="_blank" rel="noopener noreferrer nofollow">{linkLabel(href)}</a>;
  return (
    <>
      <p className="mb-6"><Link className="link" href={backHref}>{t("profile.back")}</Link></p>
      <div className="mb-10 flex flex-wrap items-start justify-between gap-x-10 gap-y-6">
        <div className="flex items-start gap-6">
          {agency.logoFileId ? <img src={`/api/media/${agency.logoFileId}`} alt={t("profile.logoAlt", { name: agency.name })} width={88} height={88} className="size-20 rounded-control bg-surface object-contain ring-1 ring-line" /> : null}
          <div>
            <h1 className="display text-[2.5rem] md:text-[3.5rem]">{agency.name}</h1>
            <p className="mt-3 text-base text-soft">{labels(`agencyKind.${agency.kind}`)}, {agency.city}, {countryName(agency.country)}</p>
            <p className="mt-3 flex flex-wrap items-center gap-4"><Badge verified={state === "verified"} tone={state === "verified" ? "positive" : "neutral"}>{t(`states.${state}`)}</Badge>{agency.synthetic ? <Chip>{t("synthetic")}</Chip> : null}</p>
          </div>
        </div>
        {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
      </div>
      <div className="space-y-6">
        {agency.archived ? <Notice title={t("profile.archivedTitle")}>{t("profile.archivedBody")}</Notice> : null}
        {agency.founderAffiliated ? <Notice>{t("profile.founder")}</Notice> : null}
        <ClaimCta href={profileClaimHref} namespace="member.profileClaim" />
        <Panel title={t("profile.reputation")}><ReputationPanel reputation={agency.reputation} minimum={minimum} /></Panel>
        <div className="grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
          <Panel title={t("profile.about")}>
            <p className="max-w-[68ch] whitespace-pre-line break-words text-base">{agency.description || <span className="text-soft">{t("profile.noDescription")}</span>}</p>
          </Panel>
          <Panel title={t("profile.details")}>
            <Details items={[
              agency.markets.length > 0 && { label: t("profile.markets"), value: agency.markets.map((market) => labels(`job.${market as JobCategory}`)).join(", ") },
              agency.website ? { label: t("profile.website"), value: external(agency.website) } : null,
              agency.instagram ? { label: t("profile.instagram"), value: external(agency.instagram) } : null,
              arrangements ? { label: t("profile.arrangements"), value: <>{arrangements}<span className="block text-sm text-soft">{t("profile.arrangementsChecked")}</span></> } : null,
              { label: t("profile.status"), value: <>{t(`states.${state}`)}<span className="mt-1 block text-sm text-soft">{t(`profile.statusHelp.${state}`)}</span></> },
            ]} />
            <p className="mt-5 text-sm text-soft">{t("profile.updated", { date: format.date(agency.updatedAt) })}</p>
          </Panel>
        </div>
        <Panel title={t("profile.publishedReviews")}>
          {agency.reputation.count === 0 ? <p className="max-w-[66ch] text-soft">{t("profile.noReviews")}</p>
            : reviews === null ? (
              <Notice title={t("profile.membersOnly")} actions={<ButtonLink variant="secondary" href="/membership">{t("profile.seeMembership")}</ButtonLink>}>{t("profile.membersOnlyBody")}</Notice>
            ) : reviews.map((review) => <ReviewCard key={review.id} review={review} actions={reviewActions?.(review)} />)}
        </Panel>
        {!profileClaimHref && !agency.claimed && claimHref ? (
          <Notice title={t("profile.claimTitle")} actions={<ButtonLink variant="secondary" href={claimHref}>{t("profile.claim")}</ButtonLink>}>{t("profile.claimBody")}</Notice>
        ) : null}
      </div>
    </>
  );
}
