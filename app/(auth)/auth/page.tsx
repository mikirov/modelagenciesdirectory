import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/auth-form";
import { PasskeySignIn } from "@/components/auth/passkey-sign-in";
import { Notice } from "@/components/ui/primitives";
import { SocialButtons } from "@/components/auth/social-buttons";
import { safeNext } from "@/lib/auth/next-path";
import { getActor } from "@/lib/auth/session";
import { enabledProviders } from "@/lib/auth/social";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

function authPath(mode: "sign-in" | "sign-up", next?: string): string {
  const params = new URLSearchParams({ mode });
  if (next) params.set("next", next);
  return `/auth?${params.toString()}`;
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const mode = (await searchParams).mode === "sign-up" ? "sign-up" : "sign-in";
  return { title: (await getTranslations(mode === "sign-up" ? "auth.signUp" : "auth.signIn"))("title") };
}

export default async function AuthPage({ searchParams }: Props) {
  const query = await searchParams;
  const mode = query.mode === "sign-up" ? "sign-up" : "sign-in";
  const next = safeNext(query.next, mode === "sign-up" ? "/app/apply" : "/app");
  if (await getActor()) redirect(next);
  const [t, legal] = await Promise.all([getTranslations("auth"), getTranslations("legal.titles")]);
  const providers = enabledProviders();
  const key = query.error?.toLowerCase();
  const problem = !key ? null
    : key === "two_factor_required" ? t("problems.TWO_FACTOR_REQUIRED")
    : key === "suspended" ? t("problems.SUSPENDED")
    : t(`social.problems.${key === "signup_disabled" || key === "account_not_linked" || key === "access_denied" ? key : "other"}`);
  const notices = (
    <>
      {query.verified ? <div className="mb-6"><Notice tone="positive" title={t("signIn.verified")} /></div> : null}
      {problem ? <div className="mb-6"><Notice tone="negative" role="alert" title={problem} /></div> : null}
    </>
  );

  if (mode === "sign-up") {
    return (
      <>
        <h1 className="display text-[2.5rem]">{t("signUp.title")}</h1>
        <p className="mb-8 mt-4 text-soft">{t("signUp.intro")}</p>
        {notices}
        <SocialButtons
          providers={providers} next={next} signUp
          terms={t.rich("social.terms", {
            providers: providers.map((provider) => (provider === "google" ? "Google" : "Apple")).join(" / "),
            terms: (chunks) => <Link className="link" href="/legal/terms">{chunks}</Link>,
            privacy: (chunks) => <Link className="link" href="/legal/privacy">{chunks}</Link>,
          })}
        />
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
        <p className="mt-6">{t("signUp.haveAccount")} <Link className="link" href={authPath("sign-in", query.next ? next : undefined)}>{t("signIn.submit")}</Link></p>
      </>
    );
  }

  return (
    <>
      <h1 className="display mb-8 text-[2.5rem]">{t("signIn.title")}</h1>
      {notices}
      <PasskeySignIn next={next} />
      <SocialButtons providers={providers} next={next} />
      <AuthForm
        endpoint="/sign-in/email" next={next} submitLabel={t("signIn.submit")} extra={{ callbackURL: "/app" }}
        fields={[
          { name: "email", label: t("email"), type: "email", autoComplete: "username", required: true },
          { name: "password", label: t("password"), type: "password", autoComplete: "current-password", required: true },
        ]}
      />
      <p className="mt-6"><Link className="link" href="/forgot-password">{t("signIn.forgot")}</Link></p>
      <p className="mt-3">{t("signIn.noAccount")} <Link className="link" href={authPath("sign-up", query.next ? next : undefined)}>{t("signIn.apply")}</Link></p>
    </>
  );
}
