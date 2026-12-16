import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { DataTable, EmptyState, PageHeader, Panel, Tabs } from "@/components/ui/primitives";
import { requireCapability } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { JobCategory } from "@/lib/domain/constants";
import { countryName } from "@/lib/domain/countries";
import { GROUPINGS, loadInsights, type InsightGroup } from "@/lib/domain/insights";
import { oneOf, type Query } from "@/lib/ui/query";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("finance.insights"))("title") };
}

export default async function InsightsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { settings } = await requireCapability("view_insights");
  const by = oneOf(await searchParams, "by", GROUPINGS) ?? "country";
  const [t, labels, locale, insights] = await Promise.all([getTranslations("finance.insights"), getTranslations("labels.job"), getLocale(), loadInsights(getDb(), settings, by)]);
  if (insights.state === "closed") return <><PageHeader title={t("title")} intro={t("intro")} /><EmptyState title={t("closedTitle")}>{t("closedBody")}</EmptyState></>;

  const name = (group: InsightGroup) => (group.category ? labels(group.category as JobCategory) : group.city ? `${group.city}, ${countryName(group.country!, locale)}` : countryName(group.country!, locale));
  const currencies = [...new Set(insights.groups.map((group) => group.currency))];
  const hidden = <span className="text-soft">{t("hidden")}</span>;
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <Tabs label={t("by")} current={by} items={GROUPINGS.map((key) => ({ key, href: `/app/insights?by=${key}`, label: t(`group.${key}`) }))} />
      <div className="max-w-5xl space-y-12">
        {insights.groups.length === 0 ? <EmptyState title={t("emptyTitle")}>{t("emptyBody")}</EmptyState> : (
          <>
            {currencies.map((currency) => (
              <section key={currency}>
                <h2 className="heading mb-4 text-[1.5rem]">{t("in", { currency })}</h2>
                <DataTable
                  caption={t("in", { currency })} rowKey={(group) => group.key}
                  rows={insights.groups.filter((group) => group.currency === currency).sort((a, b) => name(a).localeCompare(name(b), locale))}
                  columns={[
                    { key: "group", header: t(`group.${by}`), cell: (group) => <span className="font-medium">{name(group)}</span> },
                    { key: "commission", header: t("commission"), align: "right", cell: (group) => t("percent", { value: group.commissionRate }) },
                    { key: "days", header: t("days"), align: "right", cell: (group) => (group.daysToPayment === null ? hidden : t("dayCount", { count: group.daysToPayment })) },
                    { key: "share", header: t("share"), align: "right", cell: (group) => (group.sharePaid === null ? hidden : t("percent", { value: group.sharePaid })) },
                    { key: "members", header: t("members"), align: "right", cell: (group) => t("atLeast", { count: group.membersAtLeast }) },
                  ]}
                />
              </section>
            ))}
            <p className="max-w-[66ch] text-soft">{t(`leftOut.${insights.leftOut}`)}</p>
          </>
        )}
        <Panel title={t("rulesTitle")}>
          <ul className="max-w-[70ch] list-disc space-y-2 pl-5"><li>{t("minimumRule", { minimum: insights.minimum })}</li>{(t.raw("rules") as string[]).map((rule) => <li key={rule}>{rule}</li>)}</ul>
        </Panel>
      </div>
    </>
  );
}
