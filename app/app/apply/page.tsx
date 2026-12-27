import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { ApplyWizard, type ApplyWizardStrings, type ApplyWizardType } from "@/components/applications/apply-wizard";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Notice, PageHeader } from "@/components/ui/primitives";
import { getSettings, requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myApplications } from "@/lib/domain/applications";
import { APPLICATION_TYPES, ROLE_PRODUCT } from "@/lib/domain/constants";
import { waitingFreePass } from "@/lib/domain/free-passes";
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
  const [prices, freePass] = await Promise.all([livePrices(settings), waitingFreePass(getDb(), actor.userId)]);
  const priceText = (price: number | null) => (freePass ? t("priceInvited") : price === null ? t("priceUnconfirmed") : price === 0 ? t("priceFree") : t("priceMonthly", { price: formatPrice(price) }));
  if (actor.roles.length > 0) redirect("/app");
  if (mine.some((item) => !["rejected", "withdrawn"].includes(item.status))) redirect("/app/application");
  const wizardStrings: ApplyWizardStrings = {
    step: t.raw("wizard.step"), question: t("wizard.question"), intro: t("wizard.intro"),
    roleQuestion: t("wizard.roleQuestion"), roleIntro: t("wizard.roleIntro"), continue: t("wizard.continue"),
    continueAs: t.raw("wizard.continueAs"), back: t("wizard.back"), selected: t("wizard.selected"),
  };
  const wizardTypes: ApplyWizardType[] = APPLICATION_TYPES.map((type) => ({
    key: type.key,
    title: t(`groups.${type.key}.title`),
    intro: t(`groups.${type.key}.intro`),
    image: `/apply-images/${type.key}.webp`,
    features: (["f1", "f2", "f3", "f4"] as const).map((key) => t(`wizard.features.${type.key}.${key}`)),
    roles: type.roles.map((role) => {
      const application = mine.find((item) => item.role === role);
      const price = prices[ROLE_PRODUCT[role]];
      const editable = !application || ["draft", "info_requested"].includes(application.status);
      const action = application ? (editable ? t("continue") : t("view")) : t("start");
      return {
        key: role,
        title: labels(`role.${role}`),
        description: t(`choose.${role}`),
        price: priceText(price),
        application: application ? { label: labels(`application.${application.status}`), tone: toneOf(application.status) } : undefined,
        href: editable ? `/app/apply/${role}${agency ? `?agency=${encodeURIComponent(agency)}` : ""}` : "/app/application",
        action,
        actionAria: `${action}: ${labels(`role.${role}`)}`,
      };
    }),
  }));
  return (
    <>
      <PageHeader title={t("title")} intro={freePass ? undefined : t("intro")} />
      {freePass ? <div className="mb-8"><Notice tone="positive" title={t("invitedTitle")}>{t("invitedBody")}</Notice></div> : null}
      <div className="lg:hidden">
        <ApplyWizard types={wizardTypes} strings={wizardStrings} />
      </div>
      <div className="hidden lg:block">
      {APPLICATION_TYPES.map((type) => (
        <section key={type.key} aria-labelledby={`group-${type.key}`} className="border-t border-line py-8 first:border-t-0 first:pt-0 md:py-10">
          <h2 id={`group-${type.key}`} className="heading text-[1.625rem] md:text-[1.75rem]">{t(`groups.${type.key}.title`)}</h2>
          <p className="mt-3 max-w-[60ch] text-soft">{t(`groups.${type.key}.intro`)}</p>
          <ul className="mt-6 divide-y divide-line border-y border-line">
            {type.roles.map((role) => {
              const application = mine.find((item) => item.role === role);
              const price = prices[ROLE_PRODUCT[role]];
              const editable = !application || ["draft", "info_requested"].includes(application.status);
              return (
                <li key={role} className="grid items-center gap-x-10 gap-y-4 py-6 md:grid-cols-[1fr_14rem_auto]">
                  <div>
                    <h3 className="heading text-[1.375rem]">{labels(`role.${role}`)}</h3>
                    <p className="mt-1 max-w-[58ch] text-soft">{t(`choose.${role}`)}</p>
                  </div>
                  <p className="figures">
                    {application ? <Badge tone={toneOf(application.status)}>{labels(`application.${application.status}`)}</Badge>
                      : priceText(price)}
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
        </section>
      ))}
      </div>
    </>
  );
}
