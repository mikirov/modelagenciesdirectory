import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { DirectoryTabs } from "@/components/directory/public-directory-tabs";
import { PublicDirectoryList } from "@/components/directory/public-directory-list";
import { JsonLd } from "@/components/site/json-ld";
import { NotOpen } from "@/components/site/not-open";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { isConfigured } from "@/lib/env";
import { breadcrumbs, pageMetadata, webPage } from "@/lib/seo";
import type { Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("directory.public.models");
  return pageMetadata({
    title: t("metaTitle"),
    description: t("metaDescription"),
    path: "/models",
    share: { kind: "page", slug: "models", title: t("metaTitle") },
  });
}

export default async function ModelsPage({ searchParams }: { searchParams: Promise<Query> }) {
  if (!isConfigured()) return <div className={`${WRAP} py-16`}><NotOpen directory /></div>;
  const [t, site, query] = await Promise.all([getTranslations("directory.public.models"), getTranslations("site.nav"), searchParams]);
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/models" }])} />
      <JsonLd data={webPage(t("title"), t("metaDescription"), "/models")} />
      <PublicTitle title={t("title")} intro={t("intro")} />
      <DirectoryTabs active="model" />
      <PublicDirectoryList type="model" query={query} />
    </div>
  );
}
