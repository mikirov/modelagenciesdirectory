import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AgencySearch } from "@/components/directory/agency-search";
import { DirectorySections } from "@/components/directory/directory-sections";
import { PageHeader } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import type { Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("directory"))("title") };
}

export default async function MemberDirectoryPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { actor, settings } = await requireCapability("browse_directory", {
    membershipPending: query.checkout === "done" ? "/app/membership?checkout=done" : undefined,
  });
  if (query.checkout === "done") redirect("/app/agencies");
  const t = await getTranslations("directory");
  return (
    <>
      <DirectorySections active="agencies" actor={actor} settings={settings} />
      <PageHeader title={t("title")} intro={t("intro")} />
      <AgencySearch query={query} path="/app/agencies" roles={actor.activeRoles.length ? actor.activeRoles : actor.roles} />
    </>
  );
}
