import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AgencySearch } from "@/components/directory/agency-search";
import { PageHeader } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import type { Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("directory"))("title") };
}

export default async function MemberDirectoryPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { actor } = await requireCapability("browse_directory");
  const t = await getTranslations("directory");
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <AgencySearch query={await searchParams} path="/app/agencies" roles={actor.activeRoles.length ? actor.activeRoles : actor.roles} />
    </>
  );
}
