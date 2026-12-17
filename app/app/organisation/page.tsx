import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OpForm } from "@/components/form/op-form";
import { ButtonLink } from "@/components/ui/button";
import { Badge, EmptyState, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { managedAgencies, viewerCount } from "@/lib/domain/agencies";
import { MARKETS } from "@/lib/domain/constants";
import { can } from "@/lib/permissions/check";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.organisation"))("title") };
}

export default async function OrganisationPage() {
  const [actor, settings] = await Promise.all([requireActor(), getSettings()]);
  const db = getDb();
  const [t, labels, agencies, claims] = await Promise.all([
    getTranslations("profile.organisation"), getTranslations("labels"), managedAgencies(db, actor),
    db.select({ claim: schema.agencyClaims, name: schema.agencyProfiles.name }).from(schema.agencyClaims).innerJoin(schema.agencyProfiles, eq(schema.agencyProfiles.id, schema.agencyClaims.agencyId)).where(eq(schema.agencyClaims.userId, actor.userId)).orderBy(desc(schema.agencyClaims.createdAt)),
  ]);
  const paid = can(actor, "view_insights", settings);
  const viewers = new Map(await Promise.all(agencies.map(async (agency) => [agency.id, paid ? await viewerCount(db, agency.id) : null] as const)));
  return (
    <>
      <PageHeader title={t("title")} intro={agencies.length > 0 ? t("intro") : undefined} />
      <div className="max-w-4xl space-y-6">
        {agencies.length === 0 ? <EmptyState title={t("none")} action={<ButtonLink href="/agencies">{t("view")}</ButtonLink>}>{t("noneBody")}</EmptyState> : null}
        {agencies.map((agency) => (
          <div key={agency.id} className="space-y-6">
            {agency.archivedAt ? <Notice title={t("archivedTitle")}>{t("archivedBody")}</Notice> : null}
            <Panel title={agency.name} actions={<ButtonLink variant="tertiary" href={`/agencies/${agency.slug}`}>{t("view")}</ButtonLink>}>
              <h3 className="font-semibold">{t("insights")}</h3>
              <p className="mt-1 text-soft">{!paid ? t("insightsLocked") : viewers.get(agency.id) == null ? t("viewersFew") : t("viewers", { count: viewers.get(agency.id)! })}</p>
            </Panel>
            {agency.archivedAt ? null : (
              <Panel title={t("edit")}>
                <OpForm
                  action={`/api/v1/agencies/${agency.id}`} method="PATCH" submitLabel={t("save")} success={t("saved")}
                  fields={[
                    { name: "description", label: t("description"), type: "textarea", required: true, maxLength: 1500, defaultValue: agency.description },
                    { name: "markets", label: t("markets"), type: "multiselect", required: true, options: MARKETS.map((value) => ({ value, label: labels(`job.${value}`) })), defaultValue: agency.markets },
                    { name: "website", label: t("website"), type: "url", required: true, half: true, defaultValue: agency.website ?? "" },
                    { name: "instagram", label: t("instagram"), type: "url", half: true, defaultValue: agency.instagram ?? "" },
                    { name: "offersOnStay", label: t("onStay"), type: "checkbox", required: true, defaultValue: agency.offersOnStay ?? false },
                    { name: "offersDirectBooking", label: t("direct"), type: "checkbox", required: true, help: t("arrangementsHelp"), defaultValue: agency.offersDirectBooking ?? false },
                    { name: "logo", label: t("logo"), help: t("logoHelp"), type: "files", purpose: "agency_logo", maxFiles: 1, accept: ".jpg,.jpeg,.png,.webp", defaultValue: agency.logoFileId ? [{ id: agency.logoFileId, name: t("logo"), size: 0 }] : [] },
                  ]}
                />
              </Panel>
            )}
          </div>
        ))}
        {claims.length > 0 ? (
          <Panel title={t("claims")}>
            <ul className="divide-y divide-line">
              {claims.map(({ claim, name }) => (
                <li key={claim.id} className="flex flex-wrap justify-between gap-4 py-3"><span>{name}{claim.reason ? <span className="block text-sm text-soft">{claim.reason}</span> : null}</span><Badge tone={toneOf(claim.status)}>{labels(`decision.${claim.status}`)}</Badge></li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
    </>
  );
}
