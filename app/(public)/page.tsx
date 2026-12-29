import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/site/json-ld";
import { LockedExplore } from "@/components/site/locked-explore";
import { MoneyExample } from "@/components/site/money-example";
import { TwoWay } from "@/components/site/two-way";
import { Button, ButtonLink } from "@/components/ui/button";
import { MEMBER_ROLES } from "@/lib/domain/constants";
import { SearchIcon } from "@/components/ui/icons";
import { guides } from "@/content/guides";
import { getActor, getSettings } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { lockedReviewCount } from "@/lib/domain/explore";
import { pageMetadata, siteGraph } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.home");
  return pageMetadata({ title: t("metaTitle"), description: t("metaDescription"), path: "/", absoluteTitle: true });
}

const WRAP = "mx-auto max-w-[84rem] px-5 md:px-10";

export default async function HomePage() {
  const [t, site, labels, apply] = await Promise.all([getTranslations("public.home"), getTranslations("site"), getTranslations("labels.role"), getTranslations("apply.choose")]);
  const lockedReviews = (await getActor()) ? null : await lockedReviewCount(getDb(), await getSettings());
  const steps = t.raw("path.steps") as Array<{ title: string; body: string }>;
  const promises = t.raw("promises.items") as Array<{ title: string; body: string }>;
  return (
    <>
      <JsonLd data={siteGraph()} />
      <section className={`${WRAP} grid items-center gap-x-16 gap-y-12 pb-16 pt-12 md:pb-24 md:pt-20 lg:grid-cols-[1.1fr_0.9fr]`}>
        <div>
          <p className="caps mb-4 text-[0.8125rem] text-soft">{site("metaTitle")}</p>
          <h1 className="display text-[clamp(2.75rem,11.5vw,5.75rem)]">{t("title")}</h1>
          <p className="mt-6 max-w-[46ch] text-[1.125rem] leading-relaxed text-soft md:text-[1.25rem]">{t("intro")}</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
            <ButtonLink href="/apply" className="w-full sm:w-auto">{t("apply")}</ButtonLink>
            <Link href="/how-it-works" className="link flex min-h-11 items-center justify-center font-medium sm:justify-start">{t("how")}</Link>
          </div>
          <form action="/agencies" method="get" role="search" className="mt-9 flex max-w-xl flex-col gap-3 sm:flex-row">
            <label className="flex-1"><span className="sr-only">{t("searchLabel")}</span><input type="search" name="q" maxLength={100} enterKeyHint="search" placeholder={t("searchPlaceholder")} className="control !min-h-13 !text-[1.0625rem]" /></label>
            <Button type="submit" className="!min-h-13 px-7"><SearchIcon className="size-[1.125rem]" />{t("search")}</Button>
          </form>
          <p className="mt-6 max-w-[46ch] text-sm leading-relaxed text-soft">
            {t.rich("purpose", { privacy: (chunks) => <Link className="link" href="/legal/privacy">{chunks}</Link> })}
          </p>
        </div>
        {/* The sheet's dark tile. Always Obsidian, so it always takes the Ivory artwork. */}
        <div className="grid place-items-center rounded-card bg-[#0b0b0b] px-8 py-10 ring-1 ring-line lg:aspect-[5/6] lg:max-h-[36rem] lg:w-full lg:px-12">
          <img src="/brand/lockup-ivory.svg" fetchPriority="high" width={480} height={303} alt={site("lockupAlt")} className="h-auto w-full max-w-60 lg:max-w-[26rem]" />
        </div>
      </section>
      {lockedReviews === null ? null : <LockedExplore count={lockedReviews} />}
      <div className={`${WRAP} pb-16 md:pb-24`}><p className="broken-rule heading text-center text-[1.125rem] md:text-[1.375rem]">{site("tagline")}</p></div>

      <TwoWay />

      <section aria-labelledby="path" className={`${WRAP} py-16 md:py-32`}>
        <h2 id="path" className="display max-w-[16ch] text-[clamp(2.25rem,7.5vw,3.75rem)]">{t("path.title")}</h2>
        <ol className="mt-12 grid gap-x-8 md:mt-16 md:grid-cols-5">
          {steps.map((step, index) => (
            <li key={step.title} className="relative border-l border-gold pb-9 pl-7 last:pb-0 md:border-l-0 md:border-t md:pb-0 md:pl-0 md:pt-8">
              <span aria-hidden className="absolute -left-[5px] top-1.5 size-2.5 rounded-full bg-gold md:-top-[5px] md:left-0" />
              <h3 className="font-semibold"><span className="sr-only">{index + 1}. </span>{step.title}</h3>
              <p className="mt-1.5 max-w-[34ch] text-soft">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="money" className="bg-sunken">
        <div className={`${WRAP} grid items-center gap-x-20 gap-y-12 py-16 md:py-28 lg:grid-cols-2`}>
          <div>
            <h2 id="money" className="display text-[clamp(2.25rem,7.5vw,3.75rem)]">{t("money.title")}</h2>
            <p className="mt-6 max-w-[50ch] text-[1.0625rem] leading-relaxed">{t("money.intro")}</p>
            <p className="mt-4 max-w-[50ch] text-soft">{t("money.private")}</p>
          </div>
          <MoneyExample />
        </div>
      </section>

      <section aria-labelledby="roles" className={`${WRAP} py-16 md:py-32`}>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div><h2 id="roles" className="display text-[clamp(2.25rem,7.5vw,3.75rem)]">{t("roles.title")}</h2><p className="mt-4 text-[1.0625rem] text-soft">{t("roles.intro")}</p></div>
          <ButtonLink variant="secondary" href="/membership">{t("roles.all")}</ButtonLink>
        </div>
        <ul className="mt-12 border-t border-ink">
          {MEMBER_ROLES.map((role) => (
            <li key={role} className="grid items-baseline gap-x-10 gap-y-1.5 border-b border-line py-6">
              <h3 className="heading text-[1.5rem]"><Link href={`/apply/${role}`} className="decoration-gold decoration-1 underline-offset-4 hover:underline">{labels(role)}</Link></h3>
              <p className="max-w-[60ch] text-soft">{apply(role)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="guides" className={`${WRAP} py-16 md:py-28`}>
        <h2 id="guides" className="display text-[clamp(2.25rem,7.5vw,3.75rem)]">{t("guides")}</h2>
        <p className="mt-4 text-[1.0625rem] text-soft">{t("guidesIntro")}</p>
        <ul className="mt-10 border-t border-ink">
          {guides.map((guide) => (
            <li key={guide.slug} className="relative grid gap-x-10 gap-y-2 border-b border-line py-6 hover:bg-surface md:grid-cols-[1fr_1fr] md:px-3">
              <h3 className="heading text-[1.375rem]"><Link href={`/guides/${guide.slug}`} className="decoration-gold decoration-1 underline-offset-4 after:absolute after:inset-0 hover:underline">{guide.title}</Link></h3>
              <p className="text-soft">{guide.description}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="promises" className="bg-sunken">
        <div className={`${WRAP} py-16 md:py-28`}>
          <h2 id="promises" className="display text-[clamp(2.25rem,7.5vw,3.75rem)]">{t("promises.title")}</h2>
          <div className="mt-12 grid gap-x-14 gap-y-10 md:grid-cols-3">{promises.map((item) => <div key={item.title}><h3 className="heading text-[1.5rem]">{item.title}</h3><p className="mt-3 max-w-[40ch] text-soft">{item.body}</p></div>)}</div>
        </div>
      </section>

      <section aria-labelledby="closing" className={`${WRAP} pb-20 md:pb-36`}>
        <div className="border-t border-gold pt-12 md:flex md:items-end md:justify-between md:gap-12">
          <div><h2 id="closing" className="display text-[clamp(2.25rem,7.5vw,3.75rem)]">{t("closing.title")}</h2><p className="mt-4 max-w-[46ch] text-[1.0625rem] text-soft">{t("closing.body")}</p></div>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row md:mt-0 md:shrink-0"><ButtonLink href="/agencies">{t("closing.search")}</ButtonLink><ButtonLink variant="secondary" href="/apply">{t("apply")}</ButtonLink></div>
        </div>
      </section>
    </>
  );
}
