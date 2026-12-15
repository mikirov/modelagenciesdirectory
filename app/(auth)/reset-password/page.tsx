import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthForm } from "@/components/auth/auth-form";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.reset"))("title"), referrer: "no-referrer" };
}

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { token, error } = await searchParams;
  const t = await getTranslations("auth");
  return (
    <>
      <h1 className="display mb-8 text-[2.5rem]">{t("reset.title")}</h1>
      {!token || error ? (
        <Notice tone="negative" title={t("reset.invalidTitle")} actions={<ButtonLink variant="secondary" href="/forgot-password">{t("forgot.title")}</ButtonLink>}>
          {t("reset.invalidBody")}
        </Notice>
      ) : (
        <AuthForm
          endpoint="/reset-password" submitLabel={t("reset.submit")} extra={{ token }}
          done={{ title: t("reset.doneTitle"), body: t("reset.doneBody"), action: <ButtonLink href="/sign-in">{t("signIn.submit")}</ButtonLink> }}
          fields={[{ name: "newPassword", label: t("newPassword"), help: t("passwordHelp"), type: "password", autoComplete: "new-password", required: true }]}
        />
      )}
    </>
  );
}
