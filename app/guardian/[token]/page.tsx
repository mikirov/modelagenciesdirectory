import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SignOutButton } from "@/components/auth/security-panels";
import { OpButton } from "@/components/form/op-button";
import { OpForm } from "@/components/form/op-form";
import { PublicShell } from "@/components/site/chrome";
import { ButtonLink } from "@/components/ui/button";
import { Notice, Panel } from "@/components/ui/primitives";
import { getActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { CONSENT_TYPES } from "@/lib/domain/constants";
import { invitation } from "@/lib/domain/guardians";

export const metadata: Metadata = { title: "Guardian invitation", robots: { index: false }, referrer: "no-referrer" };

export default async function GuardianInvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [t, labels, actor, found] = await Promise.all([getTranslations("guardian.invite"), getTranslations("labels.consent"), getActor(), invitation(getDb(), token)]);

  if (!found || found.expired) {
    return (
      <PublicShell signedIn={actor !== null}>
        <div className="mx-auto max-w-2xl px-5 py-20">
          <h1 className="display text-[2.5rem]">{found ? t("expiredTitle") : t("invalidTitle")}</h1>
          <p className="mt-5 text-base text-soft">{found ? t("expiredBody") : t("invalidBody")}</p>
        </div>
      </PublicShell>
    );
  }

  const email = found.relationship.guardianEmail;
  const here = `/guardian/${token}`;
  const matches = actor?.email.toLowerCase() === email;
  return (
    <PublicShell signedIn={actor !== null}>
      <div className="mx-auto max-w-3xl px-5 py-14 md:py-20">
        <h1 className="display text-[2.5rem] md:text-[3.25rem]">{t("title", { name: found.minorName })}</h1>
        <p className="mt-5 max-w-[60ch] text-[1.0625rem]">{t("intro", { name: found.minorName })}</p>
        <div className="prose-mad mt-10">
          <h2>{t("whatTitle")}</h2>
          <p>{t("what")}</p>
          <h2>{t("controlTitle")}</h2>
          <ul>{(["0", "1", "2", "3"] as const).map((index) => <li key={index}>{t(`control.${index}`)}</li>)}</ul>
          <h2>{t("dataTitle")}</h2>
          <p>{t("data")}</p>
        </div>
        <div className="mt-12">
          {!actor ? (
            <Panel title={t("signInTitle")} intro={t("signInBody", { email })}>
              <div className="flex flex-wrap gap-3">
                <ButtonLink href={`/sign-up?next=${encodeURIComponent(here)}`}>{t("create")}</ButtonLink>
                <ButtonLink variant="secondary" href={`/sign-in?next=${encodeURIComponent(here)}`}>{t("signIn")}</ButtonLink>
              </div>
            </Panel>
          ) : !matches ? (
            <Notice tone="caution" title={t("wrongAccount", { current: actor.email, email })} actions={<SignOutButton className="link min-h-11" />} />
          ) : (
            <Panel title={t("consentsTitle")}>
              <OpForm
                action={`/api/v1/guardian/invitations/${token}/consent`} submitLabel={t("submit")} redirectTo="/app/guardian"
                fields={[
                  { name: "consents", label: t("consents"), help: t("consentsHelp"), type: "multiselect", required: true, options: CONSENT_TYPES.map((value) => ({ value, label: labels(value) })) },
                  { name: "files", label: t("files"), help: t("filesHelp"), type: "files", purpose: "guardian", required: true },
                  { name: "authority", label: t("authority"), type: "checkbox", required: true },
                ]}
              />
              <div className="mt-6 border-t border-line pt-5">
                <OpButton action={`/api/v1/guardian/invitations/${token}/decline`} label={t("decline")} variant="tertiary" redirectTo="/app" confirm={{ title: t("declineTitle"), body: t("declineBody"), confirmLabel: t("decline") }} />
              </div>
            </Panel>
          )}
        </div>
      </div>
    </PublicShell>
  );
}
