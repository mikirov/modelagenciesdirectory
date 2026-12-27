import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/site/json-ld";
import { policyHeadings, PolicyText } from "@/components/site/policy-text";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { BG_DESCRIPTIONS, BG_POLICY_SLUGS, BG_TITLES, hasBulgarian, legalDraftBg } from "@/content/legal-bg";
import { getSettings } from "@/lib/auth/session";
import { defaultSettings } from "@/lib/domain/settings";
import { isConfigured } from "@/lib/env";
import { breadcrumbs, pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return BG_POLICY_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  if (!hasBulgarian(slug)) return { robots: { index: false } };
  // Not indexed until a lawyer has reviewed the translation, like the English drafts.
  return pageMetadata({
    title: BG_TITLES[slug], description: BG_DESCRIPTIONS[slug], path: `/legal/${slug}/bg`, index: false, locale: "bg_BG",
    languages: { en: `/legal/${slug}`, bg: `/legal/${slug}/bg` },
  });
}

/** Bulgarian versions of the consumer-facing policies, as the Consumer Protection Act requires. */
export default async function BulgarianLegalPage({ params }: Props) {
  const { slug } = await params;
  if (!hasBulgarian(slug)) notFound();
  const text = legalDraftBg(slug, isConfigured() ? await getSettings() : defaultSettings());
  const contents = <ul className="mt-3 space-y-1 border-l border-gold pl-4">{policyHeadings(text).map((item) => <li key={item.id}><a className="inline-block py-1.5 hover:underline" href={`#${item.id}`}>{item.title}</a></li>)}</ul>;
  return (
    <div lang="bg" className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: "Начало", path: "/" }, { name: BG_TITLES[slug], path: `/legal/${slug}/bg` }])} />
      <PublicTitle title={BG_TITLES[slug]} />
      <p className="mt-4"><Link className="link inline-flex min-h-11 items-center" href={`/legal/${slug}`} hrefLang="en" lang="en">English version</Link></p>
      <div className="grid gap-x-16 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="max-w-[46rem]">
          <details className="mt-6 border-y border-line py-1 lg:hidden">
            <summary className="link inline-flex min-h-11 items-center">Съдържание</summary>
            <nav aria-label="Съдържание" className="pb-4">{contents}</nav>
          </details>
          <PolicyText text={text} className="mt-8 !max-w-none" />
        </div>
        <nav aria-label="Съдържание" className="hidden text-sm lg:block"><div className="sticky top-10 max-h-[calc(100dvh-5rem)] overflow-y-auto"><p className="text-soft">Съдържание</p>{contents}</div></nav>
      </div>
      <nav aria-labelledby="other-policies" className="mt-16 border-t border-gold pt-10">
        <h2 id="other-policies" className="heading text-[1.625rem]">Други документи на български</h2>
        <ul className="mt-3 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-4">
          {BG_POLICY_SLUGS.filter((item) => item !== slug).map((item) => <li key={item}><Link className="link inline-block py-2.5" href={`/legal/${item}/bg`}>{BG_TITLES[item]}</Link></li>)}
          <li><Link className="link inline-block py-2.5" href="/withdraw/bg">Откажете се от договора тук</Link></li>
        </ul>
      </nav>
    </div>
  );
}
