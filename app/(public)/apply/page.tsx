import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/site/json-ld";
import { PublicTitle, WRAP } from "@/components/site/public-page";
import { ButtonLink } from "@/components/ui/button";
import { APPLICATION_TYPES } from "@/lib/domain/constants";
import { breadcrumbs, pageMetadata, webPage } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const [t, apply] = await Promise.all([getTranslations("public.apply"), getTranslations("apply")]);
  return pageMetadata({
    title: t("metaTitle"),
    description: t("metaDescription"),
    path: "/apply",
    share: { kind: "page", slug: "apply", title: apply("title") },
  });
}

export default async function PublicApplyPage() {
  const [apply, t, groups, labels, site] = await Promise.all([
    getTranslations("apply"),
    getTranslations("public.apply"),
    getTranslations("apply.groups"),
    getTranslations("labels.role"),
    getTranslations("site.nav"),
  ]);
  return (
    <div className={`${WRAP} pb-20`}>
      <JsonLd data={breadcrumbs([{ name: site("home"), path: "/" }, { name: apply("title"), path: "/apply" }])} />
      <JsonLd data={webPage(apply("title"), t("metaDescription"), "/apply")} />
      <PublicTitle title={apply("title")} intro={apply("intro")} />
      {APPLICATION_TYPES.map((type) => (
        <section key={type.key} aria-labelledby={`group-${type.key}`} className="border-t border-line py-10 md:py-14">
          <h2 id={`group-${type.key}`} className="heading text-[1.625rem] md:text-[1.75rem]">{groups(`${type.key}.title`)}</h2>
          <p className="mt-3 max-w-[60ch] text-soft">{groups(`${type.key}.intro`)}</p>
          <ul className="mt-6 divide-y divide-line border-y border-line">
            {type.roles.map((role) => (
              <li key={role} className="grid items-center gap-x-10 gap-y-4 py-6 md:grid-cols-[1fr_auto]">
                <div>
                  <h3 className="heading text-[1.375rem]">{labels(role)}</h3>
                  <p className="mt-1 max-w-[58ch] text-soft">{apply(`choose.${role}`)}</p>
                </div>
                <ButtonLink variant="secondary" className="w-full sm:w-auto" href={`/apply/${role}`}>{t(`roles.${role}.cta`)}</ButtonLink>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="mt-10 flex flex-wrap gap-x-8 gap-y-2">
        <Link className="link" href="/membership">{site("membership")}</Link>
        <Link className="link" href="/how-it-works">{site("how")}</Link>
      </p>
    </div>
  );
}
