import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/site/json-ld";
import { Paragraphs, PublicTitle, Split, WRAP } from "@/components/site/public-page";
import { getSettings } from "@/lib/auth/session";
import { breadcrumbs, pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.trust");
  return pageMetadata({ title: t("metaTitle"), description: t("metaDescription"), path: "/trust", share: { kind: "page", slug: "trust", title: t("title") } });
}

export default async function TrustPage() {
  const [t, site, settings] = await Promise.all([getTranslations("public.trust"), getTranslations("site.nav"), getSettings()]);
  const sections = t.raw("sections") as Array<{ id: string; title: string; body: string[] }>;
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/trust" }])} />
      <PublicTitle title={t("title")} intro={t("intro")} />
      {sections.map((section, index) => (
        <Split key={section.id} id={section.id} title={section.title}>
          <Paragraphs items={section.body.map((_, line) => t(`sections.${index}.body.${line}` as "title", { minimum: settings["reputation.minimum_reviews"] } as never))} />
        </Split>
      ))}
      <Split title={t("report")}><p>{t("reportBody")}</p></Split>
    </div>
  );
}
