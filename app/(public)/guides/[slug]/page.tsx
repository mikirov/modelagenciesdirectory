import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/site/json-ld";
import { WRAP } from "@/components/site/public-page";
import { ButtonLink } from "@/components/ui/button";
import { guideBySlug, guides } from "@/content/guides";
import { dateFormat } from "@/lib/i18n/format";
import { absolute, breadcrumbs, organizationId, pageMetadata, publisherRef } from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const guide = guideBySlug((await params).slug);
  return guide ? pageMetadata({ title: guide.title, description: guide.description, path: `/guides/${guide.slug}`, type: "article", updated: guide.updated, keywords: [guide.title, "modelling agency guide"], share: { kind: "guide", slug: guide.slug, title: guide.title } }) : {};
}

export default async function GuidePage({ params }: Props) {
  const guide = guideBySlug((await params).slug);
  if (!guide) notFound();
  const [t, site, format] = await Promise.all([getTranslations("public.guides"), getTranslations("site.nav"), dateFormat()]);
  const path = `/guides/${guide.slug}`;
  return (
    <div className={`${WRAP} pb-20 pt-8 md:pt-14`}>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "Article", headline: guide.title, description: guide.description, dateModified: guide.updated, datePublished: guide.updated, inLanguage: "en", mainEntityOfPage: absolute(path), image: { "@type": "ImageObject", url: absolute(`/og/guide/${guide.slug}`), width: 1200, height: 630 }, author: { "@id": organizationId(), "@type": "Organization", name: "MAD. Model Agencies Directory" }, publisher: publisherRef() }} />
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/guides" }, { name: guide.title, path }])} />
      <p><Link className="link inline-flex min-h-11 items-center" href="/guides">{t("back")}</Link></p>
      <article className="mt-4 grid gap-x-16 lg:grid-cols-[1fr_17rem]">
        <div>
          <h1 className="display max-w-[20ch] text-[clamp(2.25rem,9vw,4rem)]">{guide.title}</h1>
          <p className="mt-6 max-w-[60ch] text-[1.1875rem] leading-relaxed">{guide.intro}</p>
          <p className="mt-4 text-sm text-soft">{t("updated", { date: format.day(guide.updated) })}. {t("disclaimer")}</p>
          <p className="mt-2 text-sm"><Link className="link" href="/trust">{t("trustLink")}</Link> · <Link className="link" href="/how-it-works">{t("howLink")}</Link></p>
          <div className="prose-mad mt-10">
            {guide.sections.map((section) => (
              <section key={section.id} id={section.id} className="scroll-mt-20 space-y-4 [&:not(:first-child)]:mt-10">
                <h2 className="!mt-0">{section.title}</h2>
                {section.body.map((block, index) => (typeof block === "string" ? <p key={index}>{block}</p> : <ul key={index}>{block.list.map((item) => <li key={item}>{item}</li>)}</ul>))}
              </section>
            ))}
          </div>
        </div>
        <nav aria-label={t("contents")} className="hidden lg:block">
          <div className="sticky top-10"><p className="text-sm text-soft">{t("contents")}</p><ul className="mt-3 space-y-2 border-l border-gold pl-4">{guide.sections.map((section) => <li key={section.id}><a className="inline-block py-1.5 hover:underline" href={`#${section.id}`}>{section.title}</a></li>)}</ul></div>
        </nav>
      </article>
      <div className="mt-16 grid gap-12 border-t border-gold pt-10 md:grid-cols-2">
        <div><h2 className="heading text-[1.625rem]">{t("cta")}</h2><p className="mb-5 mt-2 text-soft">{t("ctaBody")}</p><ButtonLink href="/agencies">{site("directory")}</ButtonLink></div>
        <div><h2 className="heading text-[1.625rem]">{t("next")}</h2><ul className="mt-3">{guides.filter((item) => item.slug !== guide.slug).map((item) => <li key={item.slug}><Link className="link inline-block py-2" href={`/guides/${item.slug}`}>{item.title}</Link></li>)}</ul></div>
      </div>
    </div>
  );
}
