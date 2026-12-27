import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import { Badge, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { ownBrandProfile } from "@/lib/domain/brands";
import { JOB_CATEGORIES } from "@/lib/domain/constants";
import { countryOptions } from "@/lib/domain/countries";
import { ownProfile } from "@/lib/domain/models";
import { ownPhotographerProfile } from "@/lib/domain/photographers";
import type { Actor } from "@/lib/permissions/check";
import { toneOf } from "@/lib/ui/tones";

type OwnModel = NonNullable<Awaited<ReturnType<typeof ownProfile>>>;
type OwnPhotographer = NonNullable<Awaited<ReturnType<typeof ownPhotographerProfile>>>;
type OwnBrand = NonNullable<Awaited<ReturnType<typeof ownBrandProfile>>>;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.own"))("title") };
}

export default async function OwnProfilePage() {
  const actor = await requireActor();
  const db = getDb();
  const [own, photographer, brand] = await Promise.all([
    ownProfile(db, actor),
    ownPhotographerProfile(db, actor),
    ownBrandProfile(db, actor),
  ]);
  if (!own && !photographer && !brand) notFound();
  const t = await getTranslations("profile.own");
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <div className="max-w-4xl space-y-6">
        {own ? <ModelProfile own={own} actor={actor} /> : null}
        {photographer ? <PhotographerProfile profile={photographer} /> : null}
        {brand ? <BrandProfile profile={brand} /> : null}
      </div>
    </>
  );
}

async function ModelProfile({ own, actor }: { own: OwnModel; actor: Actor }) {
  const [t, labels] = await Promise.all([getTranslations("profile.own"), getTranslations("labels")]);
  const { profile, campaigns } = own;
  const visible = profile.visibility === "members";
  const archived = profile.archivedAt !== null;
  return (
    <>
      {archived ? <Notice title={t("archivedTitle")}>{t("archivedBody")}</Notice> : null}
      {archived ? null : (
        <>
          <Panel title={t("visibility")}>
            <p className="mb-4">{visible ? t("visible") : t("hidden")}</p>
            {visible ? <OpButton action="/api/v1/models/me/visibility" body={{ visibility: "private" }} label={t("hide")} /> : actor.isMinor ? null : <OpButton action="/api/v1/models/me/visibility" body={{ visibility: "members" }} label={t("show")} variant="primary" />}
            {actor.isMinor ? <p className="mt-3 text-sm text-soft">{t("guardianControls")}</p> : null}
            {visible ? <PublicListing profile="model" listed={profile.publicListing} minor={actor.isMinor} label={t("visibility")} /> : null}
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
    </>
  );
}

async function PhotographerProfile({ profile }: { profile: OwnPhotographer }) {
  const t = await getTranslations("profile.own");
  const visible = profile.visibility === "members";
  const archived = profile.archivedAt !== null;
  return (
    <Panel title={t("photographerTitle")}>
      {archived ? <Notice title={t("archivedTitle")}>{t("archivedBody")}</Notice> : (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <p>{visible ? t("photographerVisible") : t("photographerHidden")}</p>
            {visible
              ? <OpButton action="/api/v1/photographers/me/visibility" method="PATCH" body={{ visibility: "private" }} label={t("hide")} ariaLabel={`${t("hide")}: ${t("photographerTitle")}`} />
              : <OpButton action="/api/v1/photographers/me/visibility" method="PATCH" body={{ visibility: "members" }} label={t("show")} variant="primary" ariaLabel={`${t("show")}: ${t("photographerTitle")}`} />}
          </div>
          {visible ? <PublicListing profile="photographer" listed={profile.publicListing} label={t("photographerTitle")} /> : null}
          <OpForm
            action="/api/v1/photographers/me" method="PATCH" submitLabel={t("save")} success={t("saved")}
            fields={[
              { name: "professionalName", label: t("professionalName"), required: true, maxLength: 120, defaultValue: profile.professionalName },
              { name: "country", label: t("countryField"), type: "select", options: countryOptions(), required: true, half: true, defaultValue: profile.country },
              { name: "city", label: t("cityField"), half: true, maxLength: 80, defaultValue: profile.city ?? "" },
              { name: "portfolioUrl", label: t("portfolioUrl"), type: "url", required: true, half: true, maxLength: 500, defaultValue: profile.portfolioUrl },
              { name: "image", label: t("image"), help: t("imageHelp"), type: "files", purpose: "profile_image", maxFiles: 1, accept: ".jpg,.jpeg,.png,.webp", defaultValue: profile.profileImageFileId ? [{ id: profile.profileImageFileId, name: t("image"), size: 0 }] : [] },
            ]}
          />
        </>
      )}
    </Panel>
  );
}

async function BrandProfile({ profile }: { profile: OwnBrand }) {
  const t = await getTranslations("profile.own");
  const visible = profile.visibility === "members";
  const archived = profile.archivedAt !== null;
  return (
    <Panel title={t("brandTitle")}>
      {archived ? <Notice title={t("archivedTitle")}>{t("archivedBody")}</Notice> : (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <p>{visible ? t("brandVisible") : t("brandHidden")}</p>
            {visible
              ? <OpButton action="/api/v1/brands/me/visibility" method="PATCH" body={{ visibility: "private" }} label={t("hide")} ariaLabel={`${t("hide")}: ${t("brandTitle")}`} />
              : <OpButton action="/api/v1/brands/me/visibility" method="PATCH" body={{ visibility: "members" }} label={t("show")} variant="primary" ariaLabel={`${t("show")}: ${t("brandTitle")}`} />}
          </div>
          {visible ? <PublicListing profile="brand" listed={profile.publicListing} label={t("brandTitle")} /> : null}
          <OpForm
            action="/api/v1/brands/me" method="PATCH" submitLabel={t("save")} success={t("saved")}
            fields={[
              { name: "companyName", label: t("companyName"), required: true, maxLength: 120, defaultValue: profile.companyName },
              { name: "country", label: t("countryField"), type: "select", options: countryOptions(), required: true, half: true, defaultValue: profile.country },
              { name: "website", label: t("website"), type: "url", half: true, maxLength: 500, defaultValue: profile.website ?? "" },
              { name: "representativeName", label: t("representativeName"), required: true, half: true, maxLength: 120, defaultValue: profile.representativeName },
              { name: "position", label: t("position"), required: true, half: true, maxLength: 80, defaultValue: profile.position },
              { name: "image", label: t("image"), help: t("imageHelp"), type: "files", purpose: "profile_image", maxFiles: 1, accept: ".jpg,.jpeg,.png,.webp", defaultValue: profile.profileImageFileId ? [{ id: profile.profileImageFileId, name: t("image"), size: 0 }] : [] },
            ]}
          />
        </>
      )}
    </Panel>
  );
}

/** Opt-out switch for the public directory. Shown only while the profile is visible to members. */
async function PublicListing({ profile, listed, minor = false, label }: { profile: "model" | "photographer" | "brand"; listed: boolean; minor?: boolean; label: string }) {
  const t = await getTranslations("profile.own");
  return (
    <div className="mt-6 mb-6 border-t border-line pt-5">
      <h3 className="mb-2 font-semibold">{t("publicTitle")}</h3>
      {minor ? <p className="text-sm text-soft">{t("publicMinor")}</p> : (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-prose">{listed ? t("publicOn") : t("publicOff")}</p>
          <OpButton
            action="/api/v1/profiles/me/public-listing" body={{ profile, listed: !listed }}
            label={listed ? t("publicHide") : t("publicShow")} ariaLabel={`${listed ? t("publicHide") : t("publicShow")}: ${label}`}
            variant={listed ? "secondary" : "primary"}
          />
        </div>
      )}
    </div>
  );
}
