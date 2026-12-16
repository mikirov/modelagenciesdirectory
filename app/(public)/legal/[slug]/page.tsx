import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { cache } from "react";
import { JsonLd } from "@/components/site/json-ld";
import { policyHeadings, PolicyText } from "@/components/site/policy-text";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { Notice } from "@/components/ui/primitives";
import { legalDraft } from "@/content/legal";
import { getSettings } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { POLICY_SLUGS, type PolicySlug } from "@/lib/domain/constants";
import { defaultSettings } from "@/lib/domain/settings";
import { isConfigured } from "@/lib/env";
import { dateFormat } from "@/lib/i18n/format";
import { breadcrumbs, pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: PolicySlug) => {
  if (!isConfigured()) return null;
  const [row] = await getDb().select().from(schema.policyVersions).where(and(eq(schema.policyVersions.slug, slug), eq(schema.policyVersions.status, "published"))).orderBy(desc(schema.policyVersions.version)).limit(1);
  return row ?? null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = (await params).slug as PolicySlug;
  if (!POLICY_SLUGS.includes(slug)) return { robots: { index: false } };
  const [t, row] = await Promise.all([getTranslations("legal"), load(slug)]);
  return pageMetadata({ title: t(`titles.${slug}`), description: t(`descriptions.${slug}`), path: `/legal/${slug}`, index: row?.legallyReviewed === true, share: { kind: "policy", slug, title: t(`titles.${slug}`) } });
}

export default async function LegalPage({ params }: Props) {
  const slug = (await params).slug as PolicySlug;
  if (!POLICY_SLUGS.includes(slug)) notFound();
  const [titles, t, site, format, row] = await Promise.all([getTranslations("legal.titles"), getTranslations("public.legal"), getTranslations("site.nav"), dateFormat(), load(slug)]);
  const text = row?.body ?? legalDraft(slug, isConfigured() ? await getSettings() : defaultSettings());
  const contents = <ul className="mt-3 space-y-1 border-l border-gold pl-4">{policyHeadings(text).map((item) => <li key={item.id}><a className="inline-block py-1.5 hover:underline" href={`#${item.id}`}>{item.title}</a></li>)}</ul>;
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: titles(slug), path: `/legal/${slug}` }])} />
      <PublicTitle title={titles(slug)} />
      <div className="grid gap-x-16 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="max-w-[46rem]">
          {row?.legallyReviewed ? null : <Notice tone="caution">{t("draft")}</Notice>}
          <p className="mt-6 text-sm text-soft">{row?.publishedAt ? t("updated", { version: row.version, date: format.date(row.publishedAt) }) : t("draftVersion")}</p>
          <details className="mt-6 border-y border-line py-1 lg:hidden">
            <summary className="flex min-h-11 items-center font-medium">{t("contents")}</summary>
            <nav aria-label={t("contents")} className="pb-4">{contents}</nav>
          </details>
          <PolicyText text={text} className="mt-8 !max-w-none" />
        </div>
        <nav aria-label={t("contents")} className="hidden text-sm lg:block"><div className="sticky top-10 max-h-[calc(100dvh-5rem)] overflow-y-auto"><p className="text-soft">{t("contents")}</p>{contents}</div></nav>
      </div>
      <nav aria-labelledby="other-policies" className="mt-16 border-t border-gold pt-10">
        <h2 id="other-policies" className="heading text-[1.625rem]">{t("others")}</h2>
        <ul className="mt-3 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-4">{POLICY_SLUGS.filter((item) => item !== slug).map((item) => <li key={item}><Link className="link inline-block py-2.5" href={`/legal/${item}`}>{titles(item)}</Link></li>)}</ul>
      </nav>
    </div>
  );
}
