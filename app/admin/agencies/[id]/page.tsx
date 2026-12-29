import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AgencySourceLink, ApproveAgencyButton } from "@/components/admin/agency-approval";
import { imageField, ProfileArchiveButton, reasonField } from "@/components/admin/profile";
import { OpForm } from "@/components/form/op-form";
import { Details, Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { adminAgencyDetail } from "@/lib/domain/admin-profiles";
import { agencySources, isAwaitingApproval } from "@/lib/domain/agency-imports";
import { MARKETS, type JobCategory } from "@/lib/domain/constants";
import { countryName, countryOptions } from "@/lib/domain/countries";
import { canStaff } from "@/lib/permissions/check";
import { isUuid } from "@/lib/ui/query";

export default async function AdminAgencyPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("claims");
  const { id } = await params;
  const isNew = id === "new";
  if (!isNew && !isUuid(id)) notFound();
  const agency = isNew ? null : await adminAgencyDetail(getDb(), id);
  if (!isNew && !agency) notFound();
  const [t, labels, common] = await Promise.all([getTranslations("admin"), getTranslations("labels"), getTranslations("admin.common")]);
  const archived = Boolean(agency?.archived);
  const [source, waiting] = agency
    ? await Promise.all([agencySources(getDb(), [id]).then((sources) => sources.get(id)), isAwaitingApproval(getDb(), id)])
    : [undefined, false];
  return (
    <>
      <PageHeader
        back={<Link className="link" href="/admin/agencies">{t("agencies.title")}</Link>}
        title={agency?.name ?? t("agencies.new")}
        intro={isNew ? t("agencies.createIntro") : t("agencies.intro")}
        actions={agency ? <ProfileArchiveButton apiPath={`/api/v1/admin/agencies/${id}`} archived={archived} /> : null}
      />
      {archived ? <div className="mb-6"><Notice tone="caution" title={t("profiles.archivedTitle")}>{t("profiles.archivedBody")}</Notice></div> : null}
      {agency && waiting ? <div className="mb-6"><Notice title={t("agencies.waitingOne")}><p className="mb-4">{t("agencies.waitingOneBody")}</p><ApproveAgencyButton id={id} name={agency.name} /></Notice></div> : null}
      <div className="grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
        <Panel>
          {agency && archived ? (
            <Details columns={2} items={[
              { label: t("agencies.name"), value: agency.name },
              { label: t("agencies.kind"), value: labels(`agencyKind.${agency.kind}`) },
              { label: t("agencies.city"), value: `${agency.city}, ${countryName(agency.country)}` },
              { label: t("agencies.website"), value: agency.website ?? "" },
              { label: t("agencies.instagram"), value: agency.instagram ?? "" },
              { label: t("agencies.markets"), value: agency.markets.map((market) => labels(`job.${market as JobCategory}`)).join(", ") },
              { label: t("agencies.description"), value: agency.description },
              { label: t("agencies.arrangements"), value: [agency.offersOnStay ? t("agencies.onStay") : null, agency.offersDirectBooking ? t("agencies.direct") : null].filter(Boolean).join(", ") || common("notProvided") },
              { label: t("agencies.listed"), value: agency.listed ? t("agencies.visible") : t("agencies.hidden") },
              { label: t("agencies.claimed"), value: agency.claimedAt ? t("profiles.yes") : t("profiles.no") },
              { label: t("agencies.verifiedBusiness"), value: agency.businessVerifiedAt ? t("profiles.yes") : t("profiles.no") },
              { label: t("profiles.claimable"), value: agency.claimable ? t("profiles.yes") : t("profiles.no") },
            ]} />
          ) : (
            <OpForm
              action={isNew ? "/api/v1/admin/agencies" : `/api/v1/admin/agencies/${id}`} method={isNew ? "POST" : "PATCH"}
              submitLabel={t("agencies.save")} success={t("agencies.saved")} redirectTo={isNew ? "/admin/agencies/{id}" : undefined}
              sendEmpty={!isNew}
              fields={[
                { name: "name", label: t("agencies.name"), required: true, maxLength: 120, defaultValue: agency?.name },
                { name: "kind", label: t("agencies.kind"), type: "select", required: true, half: true, options: (["mother", "local"] as const).map((value) => ({ value, label: labels(`agencyKind.${value}`) })), defaultValue: agency?.kind },
                { name: "country", label: t("agencies.country"), type: "select", required: true, half: true, options: countryOptions(), defaultValue: agency?.country },
                { name: "city", label: t("agencies.city"), required: true, half: true, maxLength: 80, defaultValue: agency?.city },
                { name: "website", label: t("agencies.website"), type: "url", half: true, maxLength: 500, defaultValue: agency?.website ?? "" },
                { name: "instagram", label: t("agencies.instagram"), type: "url", half: true, maxLength: 500, defaultValue: agency?.instagram ?? "" },
                { name: "markets", label: t("agencies.markets"), type: "multiselect", options: MARKETS.map((value) => ({ value, label: labels(`job.${value}`) })), defaultValue: agency?.markets ?? [] },
                { name: "description", label: t("agencies.description"), type: "textarea", maxLength: 1500, defaultValue: agency?.description },
                { name: "listed", label: t("agencies.listed"), type: "checkbox", required: true, defaultValue: agency?.listed ?? false },
                { name: "offersOnStay", label: t("agencies.onStay"), type: "checkbox", required: true, defaultValue: agency?.offersOnStay ?? false },
                { name: "offersDirectBooking", label: t("agencies.direct"), type: "checkbox", required: true, defaultValue: agency?.offersDirectBooking ?? false },
                { name: "bookingVerified", label: t("agencies.booking"), help: t("agencies.bookingHelp"), type: "checkbox", required: true, defaultValue: Boolean(agency?.bookingModelVerifiedAt) },
                { name: "founderAffiliated", label: t("agencies.founder"), help: t("agencies.founderHelp"), type: "checkbox", required: true, defaultValue: agency?.founderAffiliated ?? false },
                { name: "claimed", label: t("agencies.claimed"), help: t("agencies.claimedHelp"), type: "checkbox", required: true, clears: ["verifiedBusiness"], defaultValue: Boolean(agency?.claimedAt) },
                { name: "verifiedBusiness", label: t("agencies.verifiedBusiness"), help: t("agencies.verifiedBusinessHelp"), type: "checkbox", required: true, ticks: ["claimed"], defaultValue: Boolean(agency?.businessVerifiedAt) },
                { name: "claimable", label: t("profiles.claimable"), help: t("profiles.claimableHelp"), type: "checkbox", required: true, defaultValue: agency?.claimable ?? false },
                imageField("logo", t("agencies.logo"), t("profiles.imageHelp"), "agency_logo", agency?.logoFileId),
                { name: "legalName", label: t("agencies.legalName"), half: true, maxLength: 160, defaultValue: agency?.details?.legalName ?? "" },
                { name: "registrationNumber", label: t("agencies.registration"), half: true, maxLength: 60, defaultValue: agency?.details?.registrationNumber ?? "" },
                { name: "contactEmail", label: t("agencies.email"), type: "email", half: true, maxLength: 254, defaultValue: agency?.details?.contactEmail ?? "" },
                { name: "contactPhone", label: t("agencies.phone"), type: "tel", half: true, maxLength: 40, defaultValue: agency?.details?.contactPhone ?? "" },
                reasonField(common("reason"), t("agencies.reasonHelp")),
              ]}
            />
          )}
        </Panel>
        {agency ? (
          <div className="space-y-6">
            {source ? <Panel title={t("agencies.source")}><AgencySourceLink source={source} /></Panel> : null}
            <Panel title={t("agencies.representatives")}>
              {agency.people.length === 0 ? <p className="text-soft">{t("agencies.noRepresentatives")}</p> : <ul className="space-y-3">{agency.people.map((person) => <li key={person.userId}><p className="font-medium">{canStaff(actor, "users") ? <Link className="link" href={`/admin/users/${person.userId}`}>{person.name}</Link> : person.name}</p><p className="break-all text-sm text-soft">{[person.position, person.email].filter(Boolean).join(", ")}</p></li>)}</ul>}
            </Panel>
            {agency.details ? <Panel title={t("agencies.legal")}><Details items={[{ label: t("agencies.legalName"), value: agency.details.legalName }, { label: t("agencies.registration"), value: agency.details.registrationNumber }, { label: t("agencies.email"), value: agency.details.contactEmail }, { label: t("agencies.phone"), value: agency.details.contactPhone }]} /></Panel> : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
