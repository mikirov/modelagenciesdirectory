import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { hiddenFrom } from "@/lib/domain/blocks";
import { agencyBySlug } from "@/lib/domain/agencies";
import { isAgencyInviteOnly, isOwnApplicationAgency } from "@/lib/domain/profile-claims";

export const metadata: Metadata = { title: "Claim" };

export default async function ClaimPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor, settings } = await requireCapability("claim_agency");
  const db = getDb();
  const agency = await agencyBySlug(db, slug, settings, await hiddenFrom(db, actor));
  if (!agency || agency.claimed || agency.archived || await isAgencyInviteOnly(db, agency.id)
    || await isOwnApplicationAgency(db, agency.id, actor.userId)) notFound();
  const t = await getTranslations("directory");
  return (
    <>
      <PageHeader back={<Link className="link" href={`/agencies/${slug}`}>{agency.name}</Link>} title={t("claim.title", { name: agency.name })} intro={t("claim.intro")} />
      <div className="max-w-2xl">
        <Panel>
          <OpForm
            action={`/api/v1/agencies/${agency.id}/claims`} submitLabel={t("claim.submit")} success={t("claim.sent")} resetOnSuccess
            fields={[
              { name: "position", label: t("claim.position"), required: true, maxLength: 80 },
              { name: "statement", label: t("claim.statement"), type: "textarea", required: true, maxLength: 1500 },
              { name: "files", label: t("claim.files"), help: t("claim.filesHelp"), type: "files", purpose: "claim", required: true },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}
