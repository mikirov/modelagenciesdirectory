import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Chip, EmptyState, PageHeader, Pagination } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { countryName } from "@/lib/domain/countries";
import { MODELS_PER_PAGE, searchModels } from "@/lib/domain/models";
import { one, pageOf, withQuery, type Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("profile.models"))("title") };
}

export default async function ModelsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { actor, settings } = await requireCapability("browse_models");
  const query = await searchParams;
  const page = pageOf(query);
  const [t, d, { rows, total }] = await Promise.all([getTranslations("profile.models"), getTranslations("directory"), searchModels(getDb(), actor, settings, { q: one(query, "q")?.slice(0, 100), page })]);
  const pageCount = Math.max(1, Math.ceil(total / MODELS_PER_PAGE));
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <form method="get" role="search" className="mb-9 flex max-w-xl flex-wrap items-end gap-4">
        <label className="min-w-60 flex-1 space-y-1.5"><span className="block text-sm">{t("search")}</span><input type="search" name="q" defaultValue={one(query, "q")} className="control" /></label>
        <Button type="submit">{t("apply")}</Button>
      </form>
      <p role="status" className="figures mb-4 font-medium">{t("results", { count: total })}</p>
      {rows.length === 0 ? <EmptyState title={t("empty")}>{t("emptyBody")}</EmptyState> : (
        <ul className="border-t border-ink">
          {rows.map((model) => (
            <li key={model.id} className="relative grid items-center gap-x-10 gap-y-2 border-b border-line py-5 hover:bg-surface md:grid-cols-[1fr_auto] md:px-3">
              <div>
                <h2 className="heading text-[1.375rem]"><Link className="decoration-gold underline-offset-4 after:absolute after:inset-0 hover:underline" href={`/app/models/${model.slug}`}>{model.professionalName}</Link></h2>
                <p className="mt-1 text-soft">{[model.city, countryName(model.country)].filter(Boolean).join(", ")}</p>
                {model.synthetic ? <p className="mt-2"><Chip>{d("synthetic")}</Chip></p> : null}
              </div>
              {model.reputation ? <p className="figures text-sm text-soft">{d("reviews", { count: model.reputation.count })}</p> : null}
            </li>
          ))}
        </ul>
      )}
      <Pagination page={page} pageCount={pageCount} hrefFor={(next) => withQuery("/app/models", query, { page: next })} labels={{ nav: d("pages.nav"), previous: d("pages.previous"), next: d("pages.next"), position: d("pages.position", { page, total: pageCount }) }} />
    </>
  );
}
