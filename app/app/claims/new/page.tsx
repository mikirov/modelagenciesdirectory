import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { PROFILE_CLAIM_TARGET_TYPES, type ProfileClaimTargetType } from "@/lib/db/schema/claims";
import { claimTargetVisibleForClaim } from "@/lib/domain/profile-claim-links";
import { isClaimableTarget, isOwnApplicationAgency, resolveClaimTarget } from "@/lib/domain/profile-claims";
import { one, type Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("member"))("claims.new.title") };
}

export default async function NewProfileClaimPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const actor = await requireActor();
  const type = one(query, "type");
  const key = one(query, "key");
  if (!type || !key || !PROFILE_CLAIM_TARGET_TYPES.includes(type as ProfileClaimTargetType)) notFound();
  const db = getDb();
  const target = await resolveClaimTarget(db, type as ProfileClaimTargetType, key);
  if (!target) notFound();
  const t = await getTranslations("member");
  const own = target.ownerUserIds.includes(actor.userId)
    || (target.type === "agency" && await isOwnApplicationAgency(db, target.id, actor.userId));
  const visible = await claimTargetVisibleForClaim(db, target);
  if (own || target.archived || !isClaimableTarget(target) || !visible) {
    const body = own
      ? t("claims.new.ownBody")
      : target.archived ? t("claims.new.archivedBody") : t("claims.new.ineligibleBody");
    return (
      <>
        <PageHeader
          title={t("claims.new.ineligibleTitle")}
          back={<Link className="link" href={target.link}>{t("claims.new.back")}</Link>}
        />
        <Notice tone="caution">{body}</Notice>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title={t("claims.new.title")}
        intro={t("claims.new.intro")}
        back={<Link className="link" href={target.link}>{t("claims.new.back")}</Link>}
      />
      <div className="max-w-2xl space-y-6">
        <Panel title={t("claims.new.target")}>
          <Details items={[
            { label: t("claims.new.profile"), value: <Link className="link" href={target.link}>{target.displayName}</Link> },
            { label: t("claims.new.type"), value: t(`claims.targetTypes.${target.type}`) },
          ]} />
        </Panel>
        <Panel title={t("claims.new.formTitle")}>
          <OpForm
            action="/api/v1/claims"
            submitLabel={t("claims.new.submit")}
            success={t("claims.new.sent")}
            redirectTo="/app/claims"
            extra={{ targetType: target.type, targetId: target.id }}
            fields={[
              { name: "statement", label: t("claims.new.statement"), help: t("claims.new.statementHelp"), type: "textarea", required: true, maxLength: 1500, rows: 6 },
              { name: "files", label: t("claims.new.files"), help: t("claims.new.filesHelp"), type: "files", purpose: "claim", required: true },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
