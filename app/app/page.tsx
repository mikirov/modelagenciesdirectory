import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Steps } from "@/components/dashboard/sections";
import { Button, ButtonLink } from "@/components/ui/button";
import { SearchIcon } from "@/components/ui/icons";
import { EmptyState, Notice, PageHeader } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myApplications } from "@/lib/domain/applications";
import { countryName } from "@/lib/domain/countries";
import { nextSteps, type Step } from "@/lib/domain/dashboard";
import { explore, type ExploreAccess, type ExploreAgency } from "@/lib/domain/explore";
import { wardsOf } from "@/lib/domain/guardians";
import { paywallTarget } from "@/lib/domain/public-directory";
import { one, withQuery, type Query } from "@/lib/ui/query";

const URGENT: ReadonlySet<Step["key"]> = new Set(["approvals", "replies", "payment", "amend", "evidence"]);

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("member.explore"))("title") };
}

export default async function ExplorePage({ searchParams }: { searchParams: Promise<Query> }) {
  const [actor, settings, query] = await Promise.all([requireActor(), getSettings(), searchParams]);
  const db = getDb();
  const [t, home, wards, applications] = await Promise.all([getTranslations("member.explore"), getTranslations("member.home"), wardsOf(db, actor.userId), myApplications(db, actor.userId)]);
  if (actor.suspended) return <><PageHeader title={t("title")} /><Notice tone="negative" title={home("suspendedTitle")}>{home("suspended")} {process.env.SUPPORT_EMAIL ? home("suspendedContact", { email: process.env.SUPPORT_EMAIL }) : null}</Notice></>;
  if (actor.roles.length === 0 && applications.length === 0 && wards.length === 0 && actor.staffRoles.length === 0) redirect("/app/apply");

  const wardModels = wards.flatMap((ward) => (ward.relationship.status === "verified" && ward.profile ? [ward.profile.id] : []));
  const filter = { q: one(query, "q"), country: one(query, "country"), city: one(query, "city") };
  const [found, steps] = await Promise.all([explore(db, actor, settings, filter), nextSteps(db, actor, settings, wardModels)]);
  const paused = actor.isMinor && !actor.guardianRelationshipId && actor.roles.length > 0;
  const unlock = paywallTarget(actor, applications.length > 0, "/app");
  const full = found.access === "full";
  const searchPath = full ? "/app" : "/agencies";
  const filtered = full && Boolean(filter.q || filter.country || filter.city);
  return (
    <div className="mx-auto max-w-3xl space-y-10">
      {paused ? <Notice tone="caution" title={home("paused.title")}>{home("paused.body")}</Notice> : null}
      <Steps actor={actor} steps={steps.filter((step) => URGENT.has(step.key))} quiet />

      <header className="text-center">
        <h1 className="display text-[2.25rem] md:text-[3.25rem]">{t("heading")}</h1>
        <p className="mx-auto mt-3 max-w-[48ch] text-soft">{t("intro", { count: found.total })}</p>
        <form action={searchPath} method="get" role="search" className="mt-6 flex items-center gap-2">
          <label className="flex-1"><span className="sr-only">{t("searchLabel")}</span><input type="search" name="q" defaultValue={full ? filter.q : undefined} maxLength={100} enterKeyHint="search" placeholder={t("searchPlaceholder")} className="control !min-h-13 !rounded-full !px-5" /></label>
          <Button type="submit" aria-label={t("search")} className="!min-h-13 !w-13 !rounded-full !px-0"><SearchIcon className="size-5" /></Button>
        </form>
        {found.cities.length > 0 ? (
          <ul aria-label={t("cities")} className="mt-4 flex flex-wrap justify-center gap-2">
            {found.cities.map(({ city, count }) => (
              <li key={city}>
                <Link href={full ? withQuery("/app", {}, { city }) : withQuery("/agencies", {}, { q: city })} aria-current={full && filter.city === city ? "true" : undefined} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-surface px-4 text-sm font-medium ring-1 ring-line hover:ring-ink aria-[current=true]:ring-2 aria-[current=true]:ring-ink">
                  {city}<span className="figures font-normal text-soft">{count}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </header>

      <section aria-labelledby="explore-agencies">
        <h2 id="explore-agencies" className="heading text-[1.75rem]">{filtered ? t("results") : t("byCountry")}</h2>
        <p className="mt-1 text-sm text-soft">{t("summary", { agencies: found.total, countries: found.countryOptions.length })}</p>
        {full ? (
          <form action="/app" method="get" className="mt-4 flex flex-wrap items-center gap-3">
            <label><span className="sr-only">{t("country")}</span>
              <select name="country" defaultValue={filter.country ?? ""} className="control !w-auto !rounded-full !pl-4">
                <option value="">{t("allCountries")}</option>
                {found.countryOptions.map((code) => <option key={code} value={code}>{countryName(code)}</option>)}
              </select>
            </label>
            <Button type="submit" variant="secondary" className="!rounded-full">{t("show")}</Button>
            {filtered ? <Link className="link inline-flex min-h-11 items-center text-sm" href="/app">{t("clear")}</Link> : null}
          </form>
        ) : null}

        {found.total === 0 ? <div className="mt-6"><EmptyState title={filtered ? t("noMatch") : t("empty")}>{filtered ? t("noMatchBody") : t("emptyBody")}</EmptyState></div> : null}
        {found.countries.map(({ country, agencies }) => (
          <div key={country} className="mt-8">
            <h3 className="mb-3 flex items-center gap-2 font-semibold"><span aria-hidden>{flag(country)}</span>{countryName(country)}</h3>
            <ul className="space-y-3">{agencies.map((agency) => <li key={agency.id}><AgencyCard agency={agency} access={found.access} /></li>)}</ul>
          </div>
        ))}

        {found.lockedCount > 0 ? (
          <div className="mt-8 rounded-card bg-surface p-6 text-center ring-1 ring-gold md:p-8">
            <h3 className="heading text-[1.5rem]">{t("unlock.title", { count: found.lockedCount })}</h3>
            <p className="mx-auto mt-2 max-w-[48ch] text-soft">{t(`unlock.${unlock.kind}.body`)}</p>
            <ButtonLink className="mt-5" href={unlock.href}>{t(`unlock.${unlock.kind}.action`)}</ButtonLink>
          </div>
        ) : null}
      </section>
    </div>
  );
}

const flag = (country: string) => String.fromCodePoint(...[...country.toUpperCase()].map((letter) => 0x1f1a5 + letter.charCodeAt(0)));

async function AgencyCard({ agency, access }: { agency: ExploreAgency; access: ExploreAccess }) {
  const [t, d] = await Promise.all([getTranslations("member.explore"), getTranslations("directory.review")]);
  const clamp = access === "full" ? "line-clamp-3" : "";
  return (
    <article className="relative rounded-card bg-surface p-5 ring-1 ring-line hover:ring-ink">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h4 className="break-words font-semibold">
            <Link href={`/agencies/${agency.slug}`} className="after:absolute after:inset-0 after:rounded-card">{agency.name}</Link>
          </h4>
          <p className="text-sm text-soft">{agency.city}</p>
        </div>
        <div className="shrink-0 text-right">
          {agency.average === null ? null : (
            <p className="figures flex items-center justify-end gap-1.5 text-[1.25rem] font-semibold"><span aria-hidden className="text-gold">★</span><span className="sr-only">{t("rating")}</span>{agency.average.toFixed(1)}</p>
          )}
          <p className="text-sm text-soft">{t("reviewCount", { count: agency.reviewCount })}</p>
        </div>
      </div>
      {agency.review ? (
        <div className="mt-4 border-t border-line pt-4">
          <p className="break-words font-medium">{agency.review.title}</p>
          {agency.review.disputed ? <p className="mt-1 text-sm font-medium">{d("disputed")}</p> : null}
          <p className={`mt-1 whitespace-pre-line break-words text-soft ${clamp}`}>{agency.review.body}</p>
          {agency.review.response ? (
            <div className="mt-3 border-l-[3px] border-gold pl-4">
              <p className="text-sm font-semibold">{d("reply")}</p>
              <p className={`whitespace-pre-line break-words text-sm text-soft ${clamp}`}>{agency.review.response}</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
