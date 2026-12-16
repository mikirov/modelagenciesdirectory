import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/site/json-ld";
import { PublicTitle, Split, WRAP } from "@/components/site/public-page";
import { ButtonLink } from "@/components/ui/button";
import { Accordion } from "@/components/ui/primitives";
import { getSettings } from "@/lib/auth/session";
import { MEMBER_ROLES, type MemberRole } from "@/lib/domain/constants";
import { MATRIX, type Capability } from "@/lib/permissions/matrix";
import { breadcrumbs, faqPage, pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.how");
  return pageMetadata({ title: t("metaTitle"), description: t("metaDescription"), path: "/how-it-works", share: { kind: "page", slug: "how-it-works", title: t("title") } });
}

const ROWS: Array<{ key: "browse" | "models" | "reviewAgency" | "reviewModel" | "reports"; capability: Capability }> = [
  { key: "browse", capability: "read_agency_reviews" }, { key: "models", capability: "browse_models" }, { key: "reviewAgency", capability: "review_agency" },
  { key: "reviewModel", capability: "review_model" }, { key: "reports", capability: "submit_report" },
];

export default async function HowPage() {
  const [t, labels, site, settings] = await Promise.all([getTranslations("public.how"), getTranslations("labels.role"), getTranslations("site.nav"), getSettings()]);
  const join = t.raw("join") as Array<{ title: string; body: string }>;
  const faq = t.raw("faq") as Array<{ q: string; a: string }>;
  // Read from the real permission matrix, so this page cannot promise something else.
  const cell = (capability: Capability, role: MemberRole): string => {
    const rule = MATRIX[capability][role];
    if (typeof rule === "object") return settings[rule.setting] === true ? t("capabilities.yes") : t("capabilities.later");
    if (rule === "relationship") return capability === "review_agency" && role === "mother_agency" ? t("capabilities.localOnly") : t("capabilities.relationship");
    return rule === "no" ? t("capabilities.no") : t("capabilities.yes");
  };
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={faqPage(faq)} />
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: t("title"), path: "/how-it-works" }])} />
      <PublicTitle title={t("title")} intro={t("intro")} />
      <Split title={t("joinTitle")}>
        <ol className="space-y-7">{join.map((step, index) => <li key={step.title} className="grid grid-cols-[2rem_1fr] gap-x-3"><span aria-hidden className="heading figures text-[1.375rem] leading-tight text-gold-text">{index + 1}</span><div><h3 className="font-semibold">{step.title}</h3><p className="mt-1 text-soft">{step.body}</p></div></li>)}</ol>
      </Split>
      <section className="border-t border-line py-10 md:py-14">
        <h2 className="heading text-[1.625rem] md:text-[1.75rem]">{t("accountsTitle")}</h2>
        <p className="mt-3 max-w-[60ch] text-soft">{t("accountsIntro")}</p>
        {/* Phones get one block per account. Wide screens get the full table. */}
        <div className="mt-6 divide-y divide-line border-y border-line lg:hidden">
          {MEMBER_ROLES.map((role) => (
            <details key={role} className="group">
              <summary className="heading flex min-h-14 list-none items-center justify-between text-[1.25rem] [&::-webkit-details-marker]:hidden">{labels(role)}<span aria-hidden className="text-gold-text group-open:rotate-45">+</span></summary>
              <dl className="space-y-3 pb-6">{ROWS.map((row) => <div key={row.key} className="flex justify-between gap-6"><dt className="text-soft">{t(`capabilities.${row.key}`)}</dt><dd className="text-right">{cell(row.capability, role)}</dd></div>)}</dl>
            </details>
          ))}
        </div>
        <table className="mt-8 hidden w-full border-collapse text-left lg:table">
          <thead><tr className="border-b border-ink"><td className="w-60" />{MEMBER_ROLES.map((role) => <th key={role} scope="col" className="py-3 pr-4 align-bottom font-semibold">{labels(role)}</th>)}</tr></thead>
          <tbody>{ROWS.map((row) => <tr key={row.key} className="border-b border-line align-top"><th scope="row" className="py-4 pr-4 font-normal text-soft">{t(`capabilities.${row.key}`)}</th>{MEMBER_ROLES.map((role) => <td key={role} className="py-4 pr-4">{cell(row.capability, role)}</td>)}</tr>)}</tbody>
        </table>
      </section>
      <Split title={t("reviewTitle")}><p>{t("reviewBody", { days: settings["reviews.reply_window_days"] })}</p></Split>
      <Split title={t("disputeTitle")}><p>{t("disputeBody")}</p></Split>
      <Split title={t("moneyTitle")}><p>{t("moneyBody")}</p></Split>
      <Split title={t("faqTitle")}><Accordion items={faq.map((item) => ({ key: item.q, title: item.q, body: item.a }))} /></Split>
      <ButtonLink href="/membership" className="mt-4">{site("membership")}</ButtonLink>
    </div>
  );
}
