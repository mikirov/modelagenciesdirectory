import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { Steps } from "@/components/dashboard/sections";
import { ReviewCard } from "@/components/directory/review-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { SearchIcon } from "@/components/ui/icons";
import { EmptyState, Notice, PageHeader, Pagination } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myApplications } from "@/lib/domain/applications";
import { countryName } from "@/lib/domain/countries";
import { nextSteps, type Step } from "@/lib/domain/dashboard";
import { explore } from "@/lib/domain/explore";
import { wardsOf } from "@/lib/domain/guardians";
import { paywallTarget } from "@/lib/domain/public-directory";
import { can } from "@/lib/permissions/check";
import { one, pageOf, withQuery, type Query } from "@/lib/ui/query";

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
  const [found, steps] = await Promise.all([explore(db, actor, settings, { seed: one(query, "order"), page: pageOf(query) }), nextSteps(db, actor, settings, wardModels)]);
  const paused = actor.isMinor && !actor.guardianRelationshipId && actor.roles.length > 0;
  const unlock = paywallTarget(actor, applications.length > 0, "/app");
  return (
    <>
      <PageHeader title={t("title")} intro={found.access === "full" ? t("intro") : t("introLimited")} actions={found.access === "full" && found.total > 1 ? <ButtonLink variant="secondary" href={withQuery("/app", {}, {})}>{t("shuffle")}</ButtonLink> : null} />
      <div className="max-w-5xl space-y-10">
        {paused ? <Notice tone="caution" title={home("paused.title")}>{home("paused.body")}</Notice> : null}
        <Steps actor={actor} steps={steps.filter((step) => URGENT.has(step.key))} quiet />
        <form action={can(actor, "browse_directory", settings) ? "/app/agencies" : "/agencies"} method="get" role="search" className="flex flex-col gap-3 sm:flex-row">
          <label className="flex-1"><span className="sr-only">{t("searchLabel")}</span><input type="search" name="q" maxLength={100} enterKeyHint="search" placeholder={t("searchPlaceholder")} className="control" /></label>
          <Button type="submit"><SearchIcon className="size-[1.125rem]" />{t("search")}</Button>
        </form>

        <section aria-labelledby="explore-reviews">
          <h2 id="explore-reviews" className="caps mb-6 text-[1.0625rem]">{t("reviews")}</h2>
          {found.total === 0 ? <EmptyState title={t("empty")}>{t("emptyBody")}</EmptyState> : null}
          <div>{found.reviews.map((review) => <ReviewCard key={review.id} review={review} subject={<AgencyLink agency={review.agency} />} />)}</div>
          {found.lockedCount > 0 ? (
            <div className="mt-6 rounded-card bg-surface p-6 ring-1 ring-gold md:p-8">
              <h3 className="heading text-[1.5rem]">{t("unlock.title", { count: found.lockedCount })}</h3>
              <p className="mt-2 max-w-[56ch] text-soft">{t(`unlock.${unlock.kind}.body`)}</p>
              <ButtonLink className="mt-5" href={unlock.href}>{t(`unlock.${unlock.kind}.action`)}</ButtonLink>
            </div>
          ) : null}
          <Pagination
            page={found.page} pageCount={found.pageCount} hrefFor={(page) => withQuery("/app", {}, { order: found.seed, page })}
            labels={{ nav: t("pages"), previous: t("previous"), next: t("next"), position: t("position", { page: found.page, total: found.pageCount }) }}
          />
        </section>

        {found.agencies.length > 0 ? (
          <section aria-labelledby="explore-agencies">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="explore-agencies" className="caps text-[1.0625rem]">{t("agencies")}</h2>
              <Link className="link inline-flex min-h-11 items-center text-sm" href="/agencies">{t("allAgencies")}</Link>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {found.agencies.map((agency) => <li key={agency.slug} className="rounded-card bg-surface px-5 py-4 ring-1 ring-line"><AgencyLink agency={agency} /></li>)}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}

function AgencyLink({ agency }: { agency: { slug: string; name: string; city: string; country: string } }) {
  return (
    <p>
      <Link href={`/agencies/${agency.slug}`} className="inline-flex min-h-11 items-center break-words font-semibold underline decoration-gold underline-offset-4 hover:decoration-ink">{agency.name}</Link>
      <span className="block text-sm text-soft">{agency.city}, {countryName(agency.country)}</span>
    </p>
  );
}
