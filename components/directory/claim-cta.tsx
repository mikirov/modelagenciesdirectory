import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";

export async function ClaimCta({
  href,
  namespace = "public.profileClaim",
}: {
  href?: string;
  namespace?: "public.profileClaim" | "member.profileClaim";
}) {
  if (!href) return null;
  const t = await getTranslations(namespace);
  return (
    <Notice title={t("title")} actions={<ButtonLink variant="secondary" href={href}>{t("cta")}</ButtonLink>}>
      {t("body")}
    </Notice>
  );
}
