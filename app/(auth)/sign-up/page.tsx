import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/auth-form";
import { safeNext } from "@/lib/auth/next-path";
import { getActor } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.signUp"))("title") };
}

export default async function SignUpPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const next = safeNext((await searchParams).next, "/app/apply");
  if (await getActor()) redirect(next);
  const [t, legal] = await Promise.all([getTranslations("auth"), getTranslations("legal.titles")]);
  return (
    <>
      <h1 className="display text-[2.5rem]">{t("signUp.title")}</h1>
      <p className="mb-8 mt-4 text-soft">{t("signUp.intro")}</p>
      <AuthForm
        endpoint="/sign-up/email" submitLabel={t("signUp.submit")} extra={{ callbackURL: next }}
        done={{ title: t("signUp.doneTitle"), body: t("signUp.doneBody") }}
        fields={[
          { name: "name", label: t("name"), help: t("nameHelp"), autoComplete: "name", required: true, maxLength: 120 },
          { name: "email", label: t("email"), type: "email", autoComplete: "email", required: true },
          { name: "password", label: t("password"), help: t("passwordHelp"), type: "password", autoComplete: "new-password", required: true },
          { name: "acceptTerms", label: t("signUp.terms"), type: "checkbox", required: true },
        ]}
      />
      <p className="mt-5 text-sm text-soft">
        <Link className="link" href="/legal/terms">{legal("terms")}</Link>, <Link className="link" href="/legal/privacy">{legal("privacy")}</Link>
      </p>
      <p className="mt-3 text-sm text-soft">{t("signUp.minors")}</p>
      <p className="mt-6">{t("signUp.haveAccount")} <Link className="link" href="/sign-in">{t("signIn.submit")}</Link></p>
    </>
  );
}
