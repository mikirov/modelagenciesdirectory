import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/site/json-ld";
import { Paragraphs, PublicTitle, Split, WRAP } from "@/components/site/public-page";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { getActor, getSettings } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myApplications } from "@/lib/domain/applications";
import { MEMBER_ROLES, MODEL_ROLES, ROLE_PRODUCT, type MemberRole } from "@/lib/domain/constants";
import { formatPrice } from "@/lib/i18n/money";
import { breadcrumbs, pageMetadata, webPage } from "@/lib/seo";
import { livePrices } from "@/lib/stripe";

type Props = { params: Promise<{ role: string }> };

const EDITABLE_STATUSES: readonly string[] = ["draft", "info_requested", "rejected", "withdrawn"];

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { role: rawRole } = await params;
  if (!(MEMBER_ROLES as readonly string[]).includes(rawRole)) return {};
  const role = rawRole as MemberRole;
  const t = await getTranslations("public.apply");
  return pageMetadata({
    title: t(`roles.${role}.metaTitle`),
    description: t(`roles.${role}.metaDescription`),
    path: `/apply/${role}`,
    share: { kind: "page", slug: `apply/${role}`, title: t(`roles.${role}.title`) },
  });
}

export default async function PublicApplyRolePage({ params }: Props) {
  const { role: rawRole } = await params;
  if (!(MEMBER_ROLES as readonly string[]).includes(rawRole)) notFound();
  const role = rawRole as MemberRole;
  const path = `/apply/${role}`;
  const nextPath = `/app/apply/${role}`;
  const [apply, t, labels, site, legal, how, settings, actor] = await Promise.all([
    getTranslations("apply"),
    getTranslations("public.apply"),
    getTranslations("labels.role"),
    getTranslations("site.nav"),
    getTranslations("legal.titles"),
    getTranslations("public.how"),
    getSettings(),
    getActor(),
  ]);
  const prices = await livePrices(settings);
  const application = actor ? (await myApplications(getDb(), actor.userId)).find((item) => item.role === role) : undefined;
  const hasRole = Boolean(actor?.roles.length);
  const editable = !hasRole && (!application || EDITABLE_STATUSES.includes(application.status));
  const primary = !actor
    ? { href: `/auth?mode=sign-up&next=${encodeURIComponent(nextPath)}`, label: apply("start") }
    : hasRole
      ? { href: "/app", label: apply("openAccount") }
      : editable
        ? { href: nextPath, label: application ? apply("continue") : apply("start") }
        : { href: "/app/application", label: t("viewApplication") };
  const notice = MODEL_ROLES.includes(role)
    ? !settings["minors.registration_open"] || settings["minors.minimum_age"] === null
      ? apply("form.minorsClosed")
      : t("guardianNote")
    : null;
  const price = prices[ROLE_PRODUCT[role]];
  const priceText = price === null ? apply("priceUnconfirmed") : price === 0 ? apply("priceFree") : apply("priceMonthly", { price: formatPrice(price) });
  const steps = how.raw("join") as Array<{ title: string; body: string }>;
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: apply("title"), path: "/apply" }, { name: labels(role), path }])} />
      <JsonLd data={webPage(t(`roles.${role}.title`), t(`roles.${role}.lead`), path)} />
      <PublicTitle title={t(`roles.${role}.title`)} intro={t(`roles.${role}.lead`)}>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <ButtonLink href={primary.href}>{primary.label}</ButtonLink>
          {actor ? (
            <Link className="link" href={`/membership#${role}`}>{site("membership")}</Link>
          ) : (
            <p className="text-soft">
              {t("signInPrompt")} <Link className="link" href={`/auth?mode=sign-in&next=${encodeURIComponent(nextPath)}`}>{t("signIn")}</Link>
            </p>
          )}
        </div>
        {notice ? <div className="mt-8 max-w-[68ch]"><Notice>{notice}</Notice></div> : null}
      </PublicTitle>
      <Split title={t("whoTitle")}>
        <Paragraphs items={t.raw(`roles.${role}.who`) as string[]} />
      </Split>
      <Split title={t("needTitle")}>
        <ul className="list-disc space-y-2.5 pl-5">
          {(t.raw(`roles.${role}.need`) as string[]).map((item) => <li key={item}>{item}</li>)}
        </ul>
      </Split>
      <Split title={t("priceTitle")}>
        <p className="figures">{priceText}</p>
        <p className="mt-3 text-soft">{t("nothingYet")}</p>
        <p className="mt-5"><Link className="link" href={`/membership#${role}`}>{site("membership")}</Link></p>
      </Split>
      <Split title={t("nextTitle")}>
        <ol className="space-y-7">
          {steps.map((step, index) => (
            <li key={step.title} className="grid grid-cols-[2rem_1fr] gap-x-3">
              <span aria-hidden className="heading figures text-[1.375rem] leading-tight text-gold-text">{index + 1}</span>
              <div>
                <h3 className="font-semibold">{step.title}</h3>
                <p className="mt-1 text-soft">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-5"><Link className="link" href="/how-it-works">{site("how")}</Link></p>
      </Split>
      <Split title={t("otherTitle")}>
        <ul className="space-y-1">
          <li><Link className="link inline-flex min-h-11 items-center" href="/apply">{t("allTypes")}</Link></li>
          <li><Link className="link inline-flex min-h-11 items-center" href="/trust">{site("trust")}</Link></li>
          <li><Link className="link inline-flex min-h-11 items-center" href="/legal/privacy">{legal("privacy")}</Link></li>
        </ul>
      </Split>
    </div>
  );
}
