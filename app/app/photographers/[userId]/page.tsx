import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Details, PageHeader, Panel } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { photographerByUserId } from "@/lib/domain/photographers";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.photographers"))("title") };
}

export default async function PhotographerPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const { actor, settings } = await requireCapability("browse_photographers");
  const db = getDb();
  const photographer = await photographerByUserId(db, actor, settings, userId);
  if (!photographer) notFound();
  const t = await getTranslations("profile.photographers");
  const external = (href: string) => <a className="link" href={href} target="_blank" rel="noopener noreferrer nofollow">{new URL(href).hostname.replace(/^www\./, "")}</a>;
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/app/photographers">{t("back")}</Link>}
        title={photographer.professionalName}
        intro={[photographer.city, countryName(photographer.country)].filter(Boolean).join(", ")}
      />
      <Panel title={t("details")}>
        <Details items={[
          { label: t("portfolio"), value: external(photographer.portfolioUrl) },
          photographer.hasVerifiedRelationship ? { label: t("relationship"), value: t("verifiedRelationship") } : null,
        ]} />
      </Panel>
    </>
  );
}
