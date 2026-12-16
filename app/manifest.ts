import type { MetadataRoute } from "next";
import { getTranslations } from "next-intl/server";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const t = await getTranslations("site");
  return {
    name: t("metaTitle"), short_name: "MAD.", description: t("metaDescription"), id: "/", start_url: "/app", scope: "/", display: "standalone", lang: "en",
    background_color: "#f6f3ed", theme_color: "#f6f3ed", icons: [{ src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
