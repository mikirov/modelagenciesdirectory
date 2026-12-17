import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { PublicMemberSummary } from "@/components/directory/public-member-summary";
import { JsonLd } from "@/components/site/json-ld";
import { WRAP } from "@/components/site/public-page";
import { getActor, getSettings } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myApplications } from "@/lib/domain/applications";
import { claimCtaHrefFor } from "@/lib/domain/profile-claim-links";
import { countryName } from "@/lib/domain/countries";
import {
  memberProfilePath, paywallTarget, publicDirectoryPath, publicSummary, publicSummaryPath, summaryCapability,
} from "@/lib/domain/public-directory";
import { isConfigured } from "@/lib/env";
import { can } from "@/lib/permissions/check";
import { breadcrumbs, pageMetadata, shorten, webPage } from "@/lib/seo";

type Props = { params: Promise<{ userId: string }> };
const load = cache(async (userId: string) => (isConfigured() ? publicSummary(getDb(), "photographer", userId) : null));
const summaryTitle = (name: string) => `${shorten(name, 48)}: profile summary`;
const summaryDescription = (name: string, country: string) =>
  `Public summary profile of ${name} in ${countryName(country)}. Sign in or apply to see the full member profile on MAD.`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const summary = await load((await params).userId);
  if (!summary) return { robots: { index: false } };
  return pageMetadata({
    title: summaryTitle(summary.name),
    description: summaryDescription(summary.name, summary.country),
    path: publicSummaryPath(summary),
    index: false,
    share: { kind: "photographer", slug: summary.key, title: summary.name },
  });
}

export default async function PublicPhotographerPage({ params }: Props) {
  const { userId } = await params;
  const [actor, settings, summary, tab] = await Promise.all([
    getActor(), getSettings(), load(userId), getTranslations("directory.public.shared"),
  ]);
  if (!summary) notFound();
  if (can(actor, summaryCapability("photographer"), settings)) redirect(memberProfilePath("photographer", summary.key));
  const path = publicSummaryPath(summary);
  const hasApplications = actor && actor.roles.length === 0 ? (await myApplications(getDb(), actor.userId)).length > 0 : false;
  const db = getDb();
  const claimHref = await claimCtaHrefFor(db, "photographer", summary.key, actor);
  const paywall = paywallTarget(actor, hasApplications, path);
  return (
    <div className={`${WRAP} py-10 md:py-14`}>
      <JsonLd data={breadcrumbs([{ name: tab("tabs.photographers"), path: publicDirectoryPath("photographer") }, { name: summary.name, path }])} />
      <JsonLd data={webPage(summaryTitle(summary.name), summaryDescription(summary.name, summary.country), path)} />
      <PublicMemberSummary type="photographer" summary={summary} paywall={paywall} backHref={publicDirectoryPath("photographer")} claimHref={claimHref} />
    </div>
  );
}
