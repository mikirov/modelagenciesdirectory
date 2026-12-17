import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import { Badge, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { JOB_CATEGORIES } from "@/lib/domain/constants";
import { countryOptions } from "@/lib/domain/countries";
import { ownProfile } from "@/lib/domain/models";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.own"))("title") };
}

export default async function OwnProfilePage() {
  const actor = await requireActor();
  const own = await ownProfile(getDb(), actor);
  if (!own) notFound();
  const { profile, campaigns } = own;
  const [t, labels] = await Promise.all([getTranslations("profile.own"), getTranslations("labels")]);
  const visible = profile.visibility === "members";
  const archived = profile.archivedAt !== null;
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <div className="max-w-4xl space-y-6">
        {archived ? <Notice title={t("archivedTitle")}>{t("archivedBody")}</Notice> : null}
        {archived ? null : (
          <>
            <Panel title={t("visibility")}>
              <p className="mb-4">{visible ? t("visible") : t("hidden")}</p>
              {visible ? <OpButton action="/api/v1/models/me/visibility" body={{ visibility: "private" }} label={t("hide")} /> : actor.isMinor ? null : <OpButton action="/api/v1/models/me/visibility" body={{ visibility: "members" }} label={t("show")} variant="primary" />}
              {actor.isMinor ? <p className="mt-3 text-sm text-soft">{t("guardianControls")}</p> : null}
            </Panel>
            <Panel title={t("edit")}>
              <OpForm
                action="/api/v1/models/me" method="PATCH" submitLabel={t("save")} success={t("saved")}
                fields={[
                  { name: "professionalName", label: t("professionalName"), required: true, maxLength: 120, defaultValue: profile.professionalName },
                  { name: "country", label: t("country"), type: "select", options: countryOptions(), required: true, half: true, defaultValue: profile.country },
                  { name: "city", label: t("city"), required: true, half: true, maxLength: 80, defaultValue: profile.city ?? "" },
                  ...(actor.isMinor ? [] : [{ name: "showCity", label: t("showCity"), type: "checkbox" as const, required: true, defaultValue: profile.showCity }]),
                  { name: "bio", label: t("bio"), help: t("bioHelp"), type: "textarea", rows: 4, maxLength: 1000, defaultValue: profile.bio },
                  { name: "experience", label: t("experience"), type: "textarea", required: true, maxLength: 2000, defaultValue: profile.experience },
                  { name: "portfolioUrl", label: t("portfolioUrl"), type: "url", required: true, half: true, defaultValue: profile.portfolioUrl ?? "" },
                  { name: "instagramUrl", label: t("instagramUrl"), type: "url", half: true, defaultValue: profile.instagramUrl ?? "" },
                  { name: "image", label: t("image"), help: t("imageHelp"), type: "files", purpose: "profile_image", maxFiles: 1, accept: ".jpg,.jpeg,.png,.webp", defaultValue: profile.profileImageFileId ? [{ id: profile.profileImageFileId, name: t("image"), size: 0 }] : [] },
                ]}
              />
            </Panel>
          </>
        )}
        <Panel title={t("campaigns")} intro={t("campaignsIntro")}>
          {campaigns.length === 0 ? <p className="text-soft">{t("noCampaigns")}</p> : (
            <ul className="divide-y divide-line">
              {campaigns.map(({ campaign, brand }) => (
                <li key={campaign.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                  <span className="figures">{campaign.title}{brand ? `, ${brand}` : ""}, {campaign.year}{campaign.reason ? <span className="block text-sm text-soft">{t("reason", { reason: campaign.reason })}</span> : null}</span>
                  <span className="flex items-center gap-5"><Badge tone={toneOf(campaign.status)}>{labels(`decision.${campaign.status}`)}</Badge>{archived ? null : <OpButton action={`/api/v1/models/me/campaigns/${campaign.id}`} method="DELETE" label={t("remove")} variant="tertiary" confirm={{ title: t("removeTitle"), confirmLabel: t("remove") }} />}</span>
                </li>
              ))}
            </ul>
          )}
          {archived ? null : (
            <>
              <h3 className="mb-5 mt-8 border-t border-line pt-6 font-semibold">{t("addCampaign")}</h3>
              <OpForm
                action="/api/v1/models/me/campaigns" submitLabel={t("campaignSubmit")} success={t("campaignSent")} resetOnSuccess
                fields={[
                  { name: "title", label: t("campaignTitle"), required: true, half: true, maxLength: 160 },
                  { name: "brandName", label: t("campaignBrand"), required: true, half: true, maxLength: 120 },
                  { name: "category", label: t("campaignCategory"), type: "select", required: true, half: true, options: JOB_CATEGORIES.map((value) => ({ value, label: labels(`job.${value}`) })) },
                  { name: "year", label: t("campaignYear"), type: "number", required: true, half: true },
                  { name: "permissionConfirmed", label: t("campaignPermission"), type: "checkbox" },
                  { name: "files", label: t("campaignFile"), help: t("campaignFileHelp"), type: "files", purpose: "campaign", required: true, maxFiles: 1 },
                ]}
              />
            </>
          )}
        </Panel>
      </div>
    </>
  );
}
