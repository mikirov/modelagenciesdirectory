import { guides } from "@/content/guides";
import { MEMBER_ROLES, POLICY_SLUGS } from "@/lib/domain/constants";
import { absolute } from "@/lib/seo";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

/** A short plain-text summary for AI assistants that answer questions about the site. */
export async function GET() {
  const [site, t, legal, applyT, labels, directory] = await Promise.all([
    getTranslations("site"), getTranslations("site.nav"), getTranslations("legal.titles"), getTranslations("apply"), getTranslations("labels"), getTranslations("directory.public.shared"),
  ]);
  const link = (label: string, path: string) => `- [${label}](${absolute(path)})`;
  const lines = [
    `# ${site("metaTitle")}`, "", `> ${site("metaDescription")}`, "",
    "MAD. is an independent directory of modelling agencies with evidence-checked reviews by models and agencies. It does not arrange work, hold money or take a share of earnings.",
    "", "## Pages", "",
    link(directory("tabs.agencies"), "/agencies"), link(directory("tabs.models"), "/models"), link(directory("tabs.photographers"), "/photographers"), link(directory("tabs.brands"), "/brands"),
    link(t("how"), "/how-it-works"), link(t("membership"), "/membership"), link(t("trust"), "/trust"), link(t("about"), "/about"), link(t("guides"), "/guides"),
    "", "## Apply", "",
    link(applyT("title"), "/apply"),
    ...MEMBER_ROLES.map((role) => `${link(labels(`role.${role}`), `/apply/${role}`)}: ${applyT(`choose.${role}`)}`),
    "", "## Guides", "",
    ...guides.map((guide) => `${link(guide.title, `/guides/${guide.slug}`)}: ${guide.description} (updated ${guide.updated})`),
    "", "## Policies", "",
    ...POLICY_SLUGS.map((slug) => link(legal(slug), `/legal/${slug}`)), link("Withdraw from a membership", "/withdraw"),
    "",
  ];
  return new Response(lines.join("\n"), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
