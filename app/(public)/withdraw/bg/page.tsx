import type { Metadata } from "next";
import Link from "next/link";
import { OpForm } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";
import { JsonLd } from "@/components/site/json-ld";
import { Paragraphs, PublicTitle, Split, WRAP } from "@/components/site/public-page";
import { withdrawBg as t } from "@/content/withdraw-bg";
import { getActor } from "@/lib/auth/session";
import { PRODUCTS } from "@/lib/domain/constants";
import { breadcrumbs, pageMetadata } from "@/lib/seo";

export function generateMetadata(): Metadata {
  return pageMetadata({
    title: t.metaTitle, description: t.metaDescription, path: "/withdraw/bg", locale: "bg_BG",
    languages: { en: "/withdraw", bg: "/withdraw/bg" }, share: { kind: "page", slug: "withdraw", title: t.title },
  });
}

/** The Bulgarian online withdrawal function. It sends the same request as the English page. */
export default async function WithdrawBulgarianPage() {
  const actor = await getActor();
  const fields: FieldSpec[] = [
    { name: "name", label: t.name, required: true, maxLength: 200, autoComplete: "name", defaultValue: actor?.name ?? "" },
    { name: "accountEmail", type: "email", label: t.accountEmail, required: true, maxLength: 254, autoComplete: "email", defaultValue: actor?.email ?? "" },
    { name: "product", type: "select", label: t.product, help: t.productHelp, options: PRODUCTS.map((value) => ({ value, label: t.products[value] })), half: true },
    { name: "subscribedOn", type: "date", label: t.subscribedOn, help: t.subscribedOnHelp, half: true },
    { name: "confirmationEmail", type: "email", label: t.confirmationEmail, help: t.confirmationEmailHelp, maxLength: 254 },
  ];
  return (
    <div lang="bg" className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: "Начало", path: "/" }, { name: t.title, path: "/withdraw/bg" }])} />
      <PublicTitle title={t.title} intro={t.intro} />
      <p className="mt-4"><Link className="link inline-flex min-h-11 items-center" href="/withdraw" hrefLang="en" lang="en">{t.english}</Link></p>
      <Split title={t.formTitle}>
        <OpForm action="/api/v1/withdrawals" fields={fields} submitLabel={t.submit} success={t.done} resetOnSuccess />
      </Split>
      <Split title={t.afterTitle}>
        <Paragraphs items={t.after} />
        <p className="mt-5"><Link className="link" href="/legal/subscriptions/bg">{t.terms}</Link></p>
      </Split>
    </div>
  );
}
