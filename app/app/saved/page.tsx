import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AgencyRow } from "@/components/directory/agency-search";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { hiddenFrom } from "@/lib/domain/blocks";
import { agenciesByIds, savedAgencyIds } from "@/lib/domain/agencies";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("directory.saved"))("title") };
}

export default async function SavedPage() {
  const { actor, settings } = await requireCapability("save_and_compare");
  const db = getDb();
  const [t, agencies] = await Promise.all([getTranslations("directory.saved"), agenciesByIds(db, await savedAgencyIds(db, actor.userId), settings, await hiddenFrom(db, actor))]);
  return (
    <>
      <PageHeader title={t("title")} intro={agencies.length > 0 ? t("intro") : undefined} />
      {agencies.length === 0 ? (
        <EmptyState title={t("empty")} action={<ButtonLink href="/app/agencies">{t("toDirectory")}</ButtonLink>}>{t("emptyBody")}</EmptyState>
      ) : (
        <form method="get" action="/app/compare">
          <ul className="border-t border-ink">
            {agencies.map((agency) => (
              <AgencyRow key={agency.id} agency={agency} href={`/app/agencies/${agency.slug}`} trailing={<input type="checkbox" name="id" value={agency.id} aria-label={t("select", { name: agency.name })} className="size-5 accent-ink" />} />
            ))}
          </ul>
          {agencies.length > 1 ? <Button type="submit" className="mt-7">{t("compare")}</Button> : null}
        </form>
      )}
    </>
  );
}
