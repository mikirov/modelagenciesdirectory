import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";

/** Shown while the database is not connected yet, so early visitors never meet an error. */
export async function NotOpen({ directory = false }: { directory?: boolean }) {
  const t = await getTranslations("public.notOpen");
  return (
    <div className="max-w-xl">
      <h1 className="display text-[2.5rem]">{t(directory ? "directoryTitle" : "title")}</h1>
      <p className="mb-8 mt-4 text-base text-soft">{t("body")}</p>
      <ButtonLink href="/">{t("home")}</ButtonLink>
    </div>
  );
}
