import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthForm } from "@/components/auth/auth-form";
import { safeNext } from "@/lib/auth/next-path";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.verify"))("title") };
}

/** Where an expired or used confirmation link ends up. */
export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const next = safeNext((await searchParams).next, "/app/apply");
  const t = await getTranslations("auth");
  return (
    <>
      <h1 className="display text-[2.5rem]">{t("verify.title")}</h1>
      <p className="mb-8 mt-4 text-soft">{t("verify.failedBody")}</p>
      <AuthForm
        endpoint="/send-verification-email" submitLabel={t("verify.submit")} extra={{ callbackURL: next }}
        done={{ title: t("verify.doneTitle"), body: t("verify.doneBody") }}
        resend={{ label: t("verify.again"), sent: t("verify.sentAgain") }}
        fields={[{ name: "email", label: t("email"), type: "email", autoComplete: "email", required: true }]}
      />
    </>
  );
}
