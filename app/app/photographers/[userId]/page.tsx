import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ClaimCta } from "@/components/directory/claim-cta";
import { Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { photographerByUserId } from "@/lib/domain/photographers";
import { claimCtaHrefFor } from "@/lib/domain/profile-claim-links";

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
  const t = await getTranslations("profile.photographers");
  const d = await getTranslations("directory.profile");
  const external = (href: string) => <a className="link" href={href} target="_blank" rel="noopener noreferrer nofollow">{new URL(href).hostname.replace(/^www\./, "")}</a>;
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/app/photographers">{t("back")}</Link>}
        title={photographer.professionalName}
        intro={[photographer.city, countryName(photographer.country)].filter(Boolean).join(", ")}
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
    </>
  );
}
