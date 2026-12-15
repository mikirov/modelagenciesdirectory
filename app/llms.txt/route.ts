import { guides } from "@/content/guides";
import { absolute } from "@/lib/seo";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

/** A short plain-text summary for AI assistants that answer questions about the site. */
export async function GET() {
  const [site, t] = await Promise.all([getTranslations("site"), getTranslations("site.nav")]);
  const link = (label: string, path: string) => `- [${label}](${absolute(path)})`;
  const lines = [
    `# ${site("metaTitle")}`, "", `> ${site("metaDescription")}`, "", "## Pages", "",
    link(t("directory"), "/agencies"), link(t("how"), "/how-it-works"), link(t("membership"), "/membership"), link(t("trust"), "/trust"), link(t("about"), "/about"),
    "", "## Guides", "", ...guides.map((guide) => `${link(guide.title, `/guides/${guide.slug}`)}: ${guide.description}`), "",
  ];
  return new Response(lines.join("\n"), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
