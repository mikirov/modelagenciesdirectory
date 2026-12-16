import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/site/json-ld";
import { Paragraphs, PublicTitle, Split, WRAP } from "@/components/site/public-page";
import { entity, entityAddress } from "@/lib/entity";
import { breadcrumbs, pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.about");
  return pageMetadata({ title: t("metaTitle"), description: t("metaDescription"), path: "/about", share: { kind: "page", slug: "about", title: t("title") } });
}

export default async function AboutPage() {
  const [t, site] = await Promise.all([getTranslations("public.about"), getTranslations("site.nav")]);
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/about" }])} />
      <PublicTitle title={t("title")} />
      <p className="heading max-w-[30ch] text-[clamp(1.5rem,5.5vw,2.375rem)] leading-snug">{t("lead")}</p>
      <div className="my-12 max-w-[66ch] text-[1.0625rem] leading-relaxed md:my-16"><Paragraphs items={t.raw("body") as string[]} /></div>
      <Split title={t("founderTitle")}><p>{t("founder")}</p></Split>
      <Split title={t("entityTitle")}>
        <p>{t("entityBody", { company: entity.legalName, uic: entity.uic, address: entityAddress })}</p>
        <p className="mt-4"><a className="link" href={entity.registryUrl} rel="noreferrer">{t("registry")}</a></p>
      </Split>
      <Split title={t("conflictTitle")}><ul className="list-disc space-y-2.5 pl-5">{(t.raw("conflict") as string[]).map((item) => <li key={item}>{item}</li>)}</ul></Split>
      <Split title={t("contactTitle")}><p>{t("contact", { email: entity.email, phone: entity.phone })}</p></Split>
    </div>
  );
}
