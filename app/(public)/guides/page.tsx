import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/site/json-ld";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { guides } from "@/content/guides";
import { breadcrumbs, pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.guides");
  return pageMetadata({ title: t("metaTitle"), description: t("metaDescription"), path: "/guides", share: { kind: "page", slug: "guides", title: t("title") } });
}

export default async function GuidesPage() {
  const [t, site] = await Promise.all([getTranslations("public.guides"), getTranslations("site.nav")]);
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/guides" }])} />
      <PublicTitle title={t("title")} intro={t("intro")} />
      <ul className="border-t border-ink">
        {guides.map((guide) => (
          <li key={guide.slug} className="relative grid gap-x-12 gap-y-3 border-b border-line py-8 hover:bg-surface md:grid-cols-2 md:px-3">
            <h2 className="heading text-[1.625rem]"><Link href={`/guides/${guide.slug}`} className="decoration-gold decoration-1 underline-offset-4 after:absolute after:inset-0 hover:underline">{guide.title}</Link></h2>
            <p className="text-soft">{guide.description}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
