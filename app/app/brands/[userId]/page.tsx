import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ClaimCta } from "@/components/directory/claim-cta";
import { Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { brandByUserId } from "@/lib/domain/brands";
import { claimCtaHrefFor } from "@/lib/domain/profile-claim-links";
import { countryName } from "@/lib/domain/countries";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.brands"))("title") };
}

export default async function BrandPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const { actor, settings } = await requireCapability("browse_brands");
  const db = getDb();
  const brand = await brandByUserId(db, actor, settings, userId);
  if (!brand) notFound();
  const claimHref = await claimCtaHrefFor(db, "brand", userId, actor);
  const t = await getTranslations("profile.brands");
  const d = await getTranslations("directory.profile");
  const external = (href: string) => <a className="link" href={href} target="_blank" rel="noopener noreferrer nofollow">{new URL(href).hostname.replace(/^www\./, "")}</a>;
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/app/brands">{t("back")}</Link>}
        title={brand.companyName}
        intro={countryName(brand.country)}
      />
      {brand.archived ? <div className="mb-6"><Notice title={d("archivedTitle")}>{d("archivedBody")}</Notice></div> : null}
      {claimHref ? <div className="mb-6"><ClaimCta href={claimHref} namespace="member.profileClaim" /></div> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[17rem_1fr]">
        {brand.profileImageFileId ? (
          <img src={`/api/media/${brand.profileImageFileId}`} alt={t("imageAlt", { name: brand.companyName })} width={272} height={340} className="aspect-[4/5] w-full bg-sunken object-cover" />
        ) : (
          <div className="grid aspect-[4/5] place-items-center bg-sunken text-sm text-soft">{t("noImage")}</div>
        )}
        <Panel title={t("details")}>
          <Details items={[
            brand.website ? { label: t("website"), value: external(brand.website) } : null,
            { label: t("representative"), value: brand.representativeName },
            { label: t("position"), value: brand.position },
          ]} />
        </Panel>
      </div>
    </>
  );
}
