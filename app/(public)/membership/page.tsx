import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/site/json-ld";
import { PublicTitle, Split, WRAP } from "@/components/site/public-page";
import { ButtonLink } from "@/components/ui/button";
import { getSettings } from "@/lib/auth/session";
import { MEMBER_ROLES, ROLE_PRODUCT } from "@/lib/domain/constants";
import { livePrices } from "@/lib/stripe";
import { formatPrice } from "@/lib/i18n/money";
import { breadcrumbs, pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.membership");
  return pageMetadata({ title: t("metaTitle"), description: t("metaDescription"), path: "/membership", share: { kind: "page", slug: "membership", title: t("title") } });
}

export default async function PublicMembershipPage() {
  const [t, labels, choose, member, legal, site, settings] = await Promise.all([
    getTranslations("public.membership"), getTranslations("labels.role"), getTranslations("apply.choose"), getTranslations("membership"), getTranslations("legal.titles"), getTranslations("site.nav"), getSettings(),
  ]);
  const [withdraw, prices] = await Promise.all([getTranslations("public.withdraw"), livePrices(settings)]);
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/membership" }])} />
      <PublicTitle title={t("title")} intro={t("intro")} />
      <ul className="border-t border-ink">
        {MEMBER_ROLES.map((role) => {
          const price = prices[ROLE_PRODUCT[role]];
          return (
            <li key={role} id={role} className="grid scroll-mt-20 gap-x-12 gap-y-5 border-b border-line py-9 lg:grid-cols-[20rem_1fr_13rem] lg:py-11">
              <div>
                <h2 className="heading text-[1.75rem]">{labels(role)}</h2>
                <p className="figures mt-2 text-[1.0625rem]">{price === null ? <span className="text-soft">{t("unconfirmed")}</span> : <><span className="text-[1.5rem] font-medium">{formatPrice(price)}</span> {t("perMonth")}</>}</p>
              </div>
              <div>
                <p className="max-w-[58ch] text-soft">{choose(role)}</p>
                <ul className="mt-4 space-y-1.5">{(member.raw(`features.${role}`) as string[]).map((item) => <li key={item} className="border-l-2 border-gold pl-3">{item}</li>)}</ul>
                {price === null ? <p className="mt-4 text-sm text-soft">{t("unconfirmedBody")}</p> : null}
              </div>
              <div className="lg:text-right"><ButtonLink variant="secondary" className="w-full sm:w-auto" href={`/sign-up?next=${encodeURIComponent(`/app/apply/${role}`)}`} aria-label={t("apply", { role: labels(role).toLowerCase() })}>{site("apply")}</ButtonLink></div>
            </li>
          );
        })}
      </ul>
      <div className="mt-10">
        <Split title={t("billingTitle")}><ul className="list-disc space-y-2.5 pl-5">{(t.raw("billing") as string[]).map((item) => <li key={item}>{item}</li>)}</ul><p className="mt-5 flex flex-wrap gap-x-8 gap-y-2"><Link className="link" href="/legal/subscriptions">{legal("subscriptions")}</Link><Link className="link" href="/withdraw">{withdraw("link")}</Link></p></Split>
        <Split title={t("freeTitle")}><p>{t("free")}</p></Split>
      </div>
    </div>
  );
}
