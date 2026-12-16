"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { useAuthCall } from "./auth-form";

export function SocialButtons({ providers, next, signUp = false, terms }: { providers: Array<"google" | "apple">; next: string; signUp?: boolean; terms?: ReactNode }) {
  const t = useTranslations("auth.social");
  const ui = useTranslations("ui");
  const call = useAuthCall();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (providers.length === 0) return null;

  async function start(provider: string) {
    setBusy(provider);
    setError(null);
    const result = await call<{ url?: string }>("/sign-in/social", {
      provider, callbackURL: next, newUserCallbackURL: next, errorCallbackURL: `/auth?mode=${signUp ? "sign-up" : "sign-in"}&next=${encodeURIComponent(next)}`, disableRedirect: true,
      ...(signUp ? { requestSignUp: true, acceptTerms: true } : {}),
    });
    if (result.ok && result.data.url) return window.location.assign(result.data.url);
    setBusy(null);
    setError(result.ok ? t("problems.other") : result.message);
  }

  return (
    <div className="mb-8">
      {error ? <div className="mb-4"><Notice tone="negative" role="alert" title={error} /></div> : null}
      <div className="grid gap-3">
        {providers.map((provider) => (
          <Button key={provider} type="button" variant="secondary" className="w-full" loading={busy === provider} loadingLabel={ui("working")} disabled={busy !== null} onClick={() => void start(provider)}>
            {t(provider)}
          </Button>
        ))}
      </div>
      {terms ? <p className="mt-3 text-sm text-soft">{terms}</p> : null}
      <p className="mt-8 flex items-center gap-4 text-sm text-soft before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{t("or")}</p>
    </div>
  );
}
