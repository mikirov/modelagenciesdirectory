import { getTranslations } from "next-intl/server";
import { PublicShell } from "@/components/site/chrome";
import { ButtonLink } from "@/components/ui/button";

export default async function NotFound() {
  const t = await getTranslations("site.notFound");
  return (
    <PublicShell>
      <div className="mx-auto max-w-[84rem] px-5 py-24 md:px-10">
        <h1 className="display text-[2.75rem] md:text-[4rem]">{t("title")}</h1>
        <p className="mt-5 max-w-[48ch] text-base text-soft">{t("body")}</p>
        <div className="mt-9 flex flex-wrap gap-3">
          <ButtonLink href="/">{t("home")}</ButtonLink>
          <ButtonLink variant="secondary" href="/agencies">{t("directory")}</ButtonLink>
        </div>
      </div>
    </PublicShell>
  );
}
