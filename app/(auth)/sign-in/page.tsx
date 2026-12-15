import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/auth-form";
import { Notice } from "@/components/ui/primitives";
import { safeNext } from "@/lib/auth/next-path";
import { getActor } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("auth.signIn"))("title") };
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const next = safeNext(query.next);
  if (await getActor()) redirect(next);
  const t = await getTranslations("auth");
  return (
    <>
      <h1 className="display mb-8 text-[2.5rem]">{t("signIn.title")}</h1>
      {query.verified ? <div className="mb-6"><Notice tone="positive" title={t("signIn.verified")} /></div> : null}
      <AuthForm
        endpoint="/sign-in/email" next={next} submitLabel={t("signIn.submit")} extra={{ callbackURL: "/app" }}
        fields={[
          { name: "email", label: t("email"), type: "email", autoComplete: "username", required: true },
          { name: "password", label: t("password"), type: "password", autoComplete: "current-password", required: true },
        ]}
      />
      <p className="mt-6"><Link className="link" href="/forgot-password">{t("signIn.forgot")}</Link></p>
      <p className="mt-3">{t("signIn.noAccount")} <Link className="link" href="/sign-up">{t("signIn.apply")}</Link></p>
    </>
  );
}
