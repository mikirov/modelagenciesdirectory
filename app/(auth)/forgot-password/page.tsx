import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AuthForm } from "@/components/auth/auth-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.forgot"))("title") };
}

export default async function ForgotPasswordPage() {
  const t = await getTranslations("auth");
  return (
    <>
      <h1 className="display text-[2.5rem]">{t("forgot.title")}</h1>
      <p className="mb-8 mt-4 text-soft">{t("forgot.intro")}</p>
      <AuthForm
        endpoint="/request-password-reset" submitLabel={t("forgot.submit")} extra={{ redirectTo: "/reset-password" }}
        done={{ title: t("forgot.doneTitle"), body: t("forgot.doneBody") }}
        fields={[{ name: "email", label: t("email"), type: "email", autoComplete: "email", required: true }]}
      />
      <p className="mt-6"><Link className="link" href="/sign-in">{t("forgot.back")}</Link></p>
    </>
  );
}
