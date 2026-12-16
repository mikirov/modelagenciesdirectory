import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { Badge, PageHeader } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myApplications } from "@/lib/domain/applications";
import { MEMBER_ROLES, ROLE_PRODUCT } from "@/lib/domain/constants";
import { livePrices } from "@/lib/stripe";
import { formatPrice } from "@/lib/i18n/money";
import { toneOf } from "@/lib/ui/tones";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("apply"))("title") };
}

export default async function ApplyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requireActor();
  const { agency } = await searchParams;
  const [t, labels, settings, mine] = await Promise.all([getTranslations("apply"), getTranslations("labels"), getSettings(), myApplications(getDb(), actor.userId)]);
  const prices = await livePrices(settings);
  return (
    <>
      <PageHeader title={t("title")} intro={t("intro")} />
      <ul className="divide-y divide-line border-y border-line">
        {MEMBER_ROLES.map((role) => {
          const application = mine.find((item) => item.role === role);
          const price = prices[ROLE_PRODUCT[role]];
          const editable = !application || ["draft", "info_requested"].includes(application.status);
          return (
            <li key={role} className="grid items-center gap-x-10 gap-y-4 py-6 md:grid-cols-[1fr_14rem_auto]">
              <div>
                <h2 className="heading text-[1.375rem]">{labels(`role.${role}`)}</h2>
                <p className="mt-1 max-w-[58ch] text-soft">{t(`choose.${role}`)}</p>
              </div>
              <p className="figures">
                {application ? <Badge tone={toneOf(application.status)}>{labels(`application.${application.status}`)}</Badge>
                  : price === null ? t("priceUnconfirmed") : price === 0 ? t("priceFree") : t("priceMonthly", { price: formatPrice(price) })}
              </p>
              <ButtonLink
                variant={application && !editable ? "tertiary" : "secondary"}
                href={editable ? `/app/apply/${role}${agency ? `?agency=${encodeURIComponent(agency)}` : ""}` : "/app/application"}
                aria-label={`${application ? (editable ? t("continue") : t("view")) : t("start")}: ${labels(`role.${role}`)}`}
              >
                {application ? (editable ? t("continue") : t("view")) : t("start")}
              </ButtonLink>
            </li>
          );
        })}
      </ul>
    </>
  );
}
