import { getTranslations } from "next-intl/server";
import { guideBySlug } from "@/content/guides";
import { ogSize, shareImage } from "@/lib/og";

export const size = ogSize;
export const contentType = "image/png";
export const alt = "MAD. Model Agencies Directory";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const guide = guideBySlug((await params).slug);
  const t = await getTranslations("public.guides");
  return shareImage(guide?.title ?? t("title"), "MAD. Model Agencies Directory");
}
