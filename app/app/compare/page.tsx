import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Notice, PageHeader } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { hiddenFrom } from "@/lib/domain/blocks";
import { agenciesByIds, type PublicAgency } from "@/lib/domain/agencies";
import { AGENCY_DIMENSIONS, type JobCategory } from "@/lib/domain/constants";
import { countryName } from "@/lib/domain/countries";
import type { Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("directory.compare"))("title") };
}

const DASH = "–";

export default async function ComparePage({ searchParams }: { searchParams: Promise<Query> }) {
  const { actor, settings } = await requireCapability("save_and_compare");
  const ids = [(await searchParams).id ?? []].flat().filter((id) => /^[0-9a-f-]{36}$/.test(id)).slice(0, 4);
  if (ids.length === 0) redirect("/app/saved");
  const [t, labels, agencies] = await Promise.all([getTranslations("directory"), getTranslations("labels"), hiddenFrom(getDb(), actor).then((hidden) => agenciesByIds(getDb(), ids, settings, hidden))]);
  const score = (value: number | null | undefined) => (value == null ? DASH : value.toFixed(1));
  const rows: Array<{ label: string; value: (agency: PublicAgency) => string; strong?: boolean }> = [
    { label: t("profile.location"), value: (agency) => `${agency.city}, ${countryName(agency.country)}` },
    { label: t("kind"), value: (agency) => labels(`agencyKind.${agency.kind}`) },
    { label: t("state"), value: (agency) => t(`states.${agency.businessVerified ? "verified" : agency.claimed ? "claimed" : "unclaimed"}`) },
    { label: t("profile.markets"), value: (agency) => agency.markets.map((market) => labels(`job.${market as JobCategory}`)).join(", ") || DASH },
    { label: t("profile.arrangements"), value: (agency) => [agency.offersOnStay ? t("onStay") : null, agency.offersDirectBooking ? t("direct") : null].filter(Boolean).join(", ") || DASH },
    { label: t("compare.count"), value: (agency) => String(agency.reputation.count) },
    { label: t("compare.overall"), value: (agency) => score(agency.reputation.average), strong: true },
    ...AGENCY_DIMENSIONS.map((dimension) => ({ label: labels(`dimension.${dimension}`), value: (agency: PublicAgency) => score(agency.reputation.categories.find((item) => item.dimension === dimension)?.average) })),
  ];
  return (
    <>
      <PageHeader back={<Link className="link" href="/app/saved">{t("compare.back")}</Link>} title={t("compare.title")} intro={t("compare.intro")} />
      {agencies.length < 2 ? <Notice tone="caution" title={t("saved.tooFew")} /> : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("compare.title")}>
          <table className="w-full min-w-[40rem] border-collapse text-left">
            <thead>
              <tr className="border-b border-ink">
                <th scope="col" className="w-52 py-3 pr-6 text-sm font-medium text-soft">{t("compare.category")}</th>
                {agencies.map((agency) => <th key={agency.id} scope="col" className="heading py-3 pr-6 align-bottom text-[1.25rem]"><Link className="decoration-gold underline-offset-4 hover:underline" href={`/app/agencies/${agency.slug}`}>{agency.name}</Link></th>)}
              </tr>
            </thead>
            <tbody className="figures">
              {rows.map((row) => (
                <tr key={row.label} className={`border-b border-line ${row.strong ? "font-semibold" : ""}`}>
                  <th scope="row" className="py-3 pr-6 text-left font-normal text-soft">{row.label}</th>
                  {agencies.map((agency) => <td key={agency.id} className="py-3 pr-6 align-top">{row.value(agency)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
