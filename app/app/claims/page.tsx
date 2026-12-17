import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Details, EmptyState, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myProfileClaims } from "@/lib/domain/profile-claims";
import { dateFormat } from "@/lib/i18n/format";
import { toneOf } from "@/lib/ui/tones";

const claimStatusKey = (status: string) => (status === "verified" || status === "rejected" ? status : "pending");

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("member"))("claims.title") };
}

export default async function ProfileClaimsPage() {
  const actor = await requireActor();
  const db = getDb();
  const [t, format, claims] = await Promise.all([
    getTranslations("member"), dateFormat(actor), myProfileClaims(db, actor.userId),
  ]);
  return (
    <>
      <PageHeader title={t("claims.title")} intro={t("claims.intro")} />
      {claims.length === 0 ? (
        <EmptyState title={t("claims.empty")}>{t("claims.emptyBody")}</EmptyState>
      ) : (
        <div className="space-y-6">
          {claims.map((claim) => (
            <Panel
              key={claim.id}
              title={claim.targetName ?? t("claims.unknownTarget")}
              actions={claim.editHref ? <ButtonLink variant="secondary" href={claim.editHref}>{t("claims.editProfile")}</ButtonLink> : undefined}
            >
              <Details columns={2} items={[
                claim.targetLink
                  ? { label: t("claims.target"), value: <Link className="link" href={claim.targetLink}>{claim.targetName ?? claim.targetLink}</Link> }
                  : { label: t("claims.target"), value: claim.targetName ?? t("claims.unknownTarget") },
                { label: t("claims.type"), value: t(`claims.targetTypes.${claim.targetType}`) },
                { label: t("claims.status"), value: <Badge tone={toneOf(claim.status)}>{t(`claims.statuses.${claimStatusKey(claim.status)}`)}</Badge> },
                { label: t("claims.submitted"), value: format.dateTime(claim.createdAt) },
                claim.position ? { label: t("claims.position"), value: claim.position } : null,
                { label: t("claims.statement"), value: <span className="whitespace-pre-line">{claim.statement}</span> },
                claim.reason ? { label: t("claims.reason"), value: <span className="whitespace-pre-line">{claim.reason}</span> } : null,
              ]} />
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
