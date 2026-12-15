import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { OpForm } from "@/components/form/op-form";
import { Details, PageHeader, Panel } from "@/components/ui/primitives";
import { requireStaff } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { agencyForStaff } from "@/lib/domain/agencies";
import { MARKETS } from "@/lib/domain/constants";
import { countryOptions } from "@/lib/domain/countries";

export default async function AdminAgencyPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff("claims");
  const { id } = await params;
  const isNew = id === "new";
  if (!isNew && !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const row = isNew ? null : await agencyForStaff(getDb(), id);
  if (!isNew && !row) notFound();
  const [t, labels] = await Promise.all([getTranslations("admin"), getTranslations("labels")]);
  const agency = row?.agency;
  return (
    <>
      <PageHeader back={<Link className="link" href="/admin/agencies">{t("agencies.title")}</Link>} title={agency?.name ?? t("agencies.new")} intro={t("agencies.intro")} />
      <div className="grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
        <Panel>
          <OpForm
            action={isNew ? "/api/v1/admin/agencies" : `/api/v1/admin/agencies/${id}`} method={isNew ? "POST" : "PATCH"} submitLabel={t("agencies.save")} success={t("agencies.saved")} redirectTo={isNew ? "/admin/agencies/{id}" : undefined}
            fields={[
              { name: "name", label: t("agencies.name"), required: true, maxLength: 120, defaultValue: agency?.name },
              { name: "kind", label: t("agencies.kind"), type: "select", required: true, half: true, options: (["local", "mother"] as const).map((value) => ({ value, label: labels(`agencyKind.${value}`) })), defaultValue: agency?.kind },
              { name: "country", label: t("agencies.country"), type: "select", required: true, half: true, options: countryOptions(), defaultValue: agency?.country },
              { name: "city", label: t("agencies.city"), required: true, half: true, maxLength: 80, defaultValue: agency?.city },
              { name: "website", label: t("agencies.website"), type: "url", half: true, defaultValue: agency?.website ?? "" },
              { name: "markets", label: t("agencies.markets"), type: "multiselect", options: MARKETS.map((value) => ({ value, label: labels(`job.${value}`) })), defaultValue: agency?.markets ?? [] },
              { name: "description", label: t("agencies.description"), type: "textarea", maxLength: 1500, defaultValue: agency?.description },
              { name: "listed", label: t("agencies.listed"), type: "checkbox", required: true, defaultValue: agency?.listed ?? false },
              { name: "bookingVerified", label: t("agencies.booking"), type: "checkbox", required: true, defaultValue: Boolean(agency?.bookingModelVerifiedAt) },
              { name: "founderAffiliated", label: t("agencies.founder"), help: t("agencies.founderHelp"), type: "checkbox", required: true, defaultValue: agency?.founderAffiliated ?? false },
              { name: "reason", label: t("common.reason"), help: t("agencies.reasonHelp"), type: "textarea", rows: 3, required: true, maxLength: 2000 },
            ]}
          />
        </Panel>
        {row ? (
          <div className="space-y-6">
            <Panel title={t("agencies.representatives")}>
              {row.people.length === 0 ? <p className="text-soft">{t("agencies.noRepresentatives")}</p> : <ul className="space-y-3">{row.people.map((person) => <li key={person.email}><p className="font-medium">{person.name}</p><p className="break-all text-sm text-soft">{[person.position, person.email].filter(Boolean).join(", ")}</p></li>)}</ul>}
            </Panel>
            {row.details ? <Panel title={t("agencies.legal")}><Details items={[{ label: t("agencies.legalName"), value: row.details.legalName }, { label: t("agencies.registration"), value: row.details.registrationNumber }, { label: t("agencies.email"), value: row.details.contactEmail }, { label: t("agencies.phone"), value: row.details.contactPhone }]} /></Panel> : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
