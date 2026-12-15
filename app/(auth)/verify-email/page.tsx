import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthForm } from "@/components/auth/auth-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.verify"))("title") };
}

/** Where an expired or used confirmation link ends up. */
export default async function VerifyEmailPage() {
  const t = await getTranslations("auth");
  return (
    <>
      <h1 className="display text-[2.5rem]">{t("verify.title")}</h1>
      <p className="mb-8 mt-4 text-soft">{t("verify.failedBody")}</p>
      <AuthForm
        endpoint="/send-verification-email" submitLabel={t("verify.submit")} extra={{ callbackURL: "/app" }}
        done={{ title: t("verify.doneTitle"), body: t("verify.doneBody") }}
        fields={[{ name: "email", label: t("email"), type: "email", autoComplete: "email", required: true }]}
      />
    </>
  );
}
