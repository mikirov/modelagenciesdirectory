import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { Notice } from "@/components/ui/primitives";
import { legalDrafts } from "@/content/legal";
import { getDb, schema } from "@/lib/db";
import { POLICY_SLUGS, type PolicySlug } from "@/lib/domain/constants";
import { isConfigured } from "@/lib/env";
import { dateFormat } from "@/lib/i18n/format";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

const load = cache(async (slug: PolicySlug) => {
  if (!isConfigured()) return null;
  const [row] = await getDb().select().from(schema.policyVersions).where(and(eq(schema.policyVersions.slug, slug), eq(schema.policyVersions.status, "published"))).orderBy(desc(schema.policyVersions.version)).limit(1);
  return row ?? null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = (await params).slug as PolicySlug;
  if (!POLICY_SLUGS.includes(slug)) return {};
  const [t, row] = await Promise.all([getTranslations("legal.titles"), load(slug)]);
  return pageMetadata({ title: t(slug), description: `${t(slug)}. MAD. Model Agencies Directory.`, path: `/legal/${slug}`, index: row?.legallyReviewed === true });
}

export default async function LegalPage({ params }: Props) {
  const slug = (await params).slug as PolicySlug;
  if (!POLICY_SLUGS.includes(slug)) notFound();
  const [titles, t, format, row] = await Promise.all([getTranslations("legal.titles"), getTranslations("public.legal"), dateFormat(), load(slug)]);
  const blocks = row ? row.body.split(/\n{2,}/) : legalDrafts[slug];
  return (
    <div className={`${WRAP} pb-20`}>
      <PublicTitle title={titles(slug)} />
      <div className="max-w-[70ch] space-y-8">
        {row?.legallyReviewed ? null : <Notice tone="caution">{t("draft")}</Notice>}
        <p className="text-sm text-soft">{row?.publishedAt ? t("updated", { version: row.version, date: format.date(row.publishedAt) }) : t("draftVersion")}</p>
        <div className="prose-mad">{blocks.map((block, index) => (block.startsWith("## ") ? <h2 key={index}>{block.slice(3)}</h2> : <p key={index} className="whitespace-pre-line">{block}</p>))}</div>
      </div>
    </div>
  );
}
