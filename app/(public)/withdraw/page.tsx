import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { OpForm } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";
import { JsonLd } from "@/components/site/json-ld";
import { Paragraphs, PublicTitle, Split, WRAP } from "@/components/site/public-page";
import { getActor } from "@/lib/auth/session";
import { PRODUCTS } from "@/lib/domain/constants";
import { breadcrumbs, pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.withdraw");
  return pageMetadata({ title: t("metaTitle"), description: t("metaDescription"), path: "/withdraw", languages: { en: "/withdraw", bg: "/withdraw/bg" }, share: { kind: "page", slug: "withdraw", title: t("title") } });
}

/**
 * The online withdrawal function. Every link to this page reads "Withdraw from contract here",
 * and the form's only button reads "Confirm withdrawal here", as Article 11a asks.
 */
export default async function WithdrawPage() {
  const [t, labels, site, legal, actor] = await Promise.all([getTranslations("public.withdraw"), getTranslations("labels.product"), getTranslations("site.nav"), getTranslations("legal.titles"), getActor()]);
  const fields: FieldSpec[] = [
    { name: "name", label: t("name"), required: true, maxLength: 200, autoComplete: "name", defaultValue: actor?.name ?? "" },
    { name: "accountEmail", type: "email", label: t("accountEmail"), required: true, maxLength: 254, autoComplete: "email", defaultValue: actor?.email ?? "" },
    { name: "product", type: "select", label: t("product"), help: t("productHelp"), options: PRODUCTS.map((value) => ({ value, label: labels(value) })), half: true },
    { name: "subscribedOn", type: "date", label: t("subscribedOn"), help: t("subscribedOnHelp"), half: true },
    { name: "confirmationEmail", type: "email", label: t("confirmationEmail"), help: t("confirmationEmailHelp"), maxLength: 254 },
  ];
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/withdraw" }])} />
      <PublicTitle title={t("title")} intro={t("intro")} />
      <p className="mt-4"><Link className="link inline-flex min-h-11 items-center" href="/withdraw/bg" hrefLang="bg" lang="bg">Български: Откажете се от договора тук</Link></p>
      <Split title={t("formTitle")}>
        <OpForm action="/api/v1/withdrawals" fields={fields} submitLabel={t("submit")} success={t("done")} resetOnSuccess />
      </Split>
      <Split title={t("afterTitle")}>
        <Paragraphs items={t.raw("after") as string[]} />
        <p className="mt-5"><Link className="link" href="/legal/subscriptions">{t("terms")}<span className="sr-only">: {legal("subscriptions")}</span></Link></p>
      </Split>
    </div>
  );
}
