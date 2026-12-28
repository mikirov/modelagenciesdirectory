"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { authClient } from "@/lib/auth/client";
import { useAuthCall } from "./auth-form";

const ERROR_ALIASES: Record<string, string> = {
  ERROR_CEREMONY_ABORTED: "AUTH_CANCELLED",
  ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY: "AUTH_CANCELLED",
  ERROR_ABORTED: "AUTH_CANCELLED",
  NotAllowedError: "AUTH_CANCELLED",
  AbortError: "AUTH_CANCELLED",
};

function messageKey(message?: string): string | undefined {
  if (!message) return undefined;
  if (/auth cancelled|ceremony|abort|not allowed|notallowed/i.test(message)) return "AUTH_CANCELLED";
  if (/passkey not found/i.test(message)) return "PASSKEY_NOT_FOUND";
  if (/authentication failed|failed to verify/i.test(message)) return "AUTHENTICATION_FAILED";
  return undefined;
}

export function PasskeyStepUp({ next, setupHref }: { next: string; setupHref?: string }) {
  const t = useTranslations("auth.twoFactor");
  const passkeys = useTranslations("auth.passkeys");
  const errors = useTranslations("auth.passkeys.errors");
  const ui = useTranslations("ui");
  const call = useAuthCall();
  const [busy, setBusy] = useState<"passkey" | "other" | null>(null);
  const [error, setError] = useState<string | null>(null);

  type ErrorKey = Parameters<typeof errors>[0];
  function errorMessage(code?: string, message?: string): string {
    const fromCode = code ? ERROR_ALIASES[code] ?? code : undefined;
    const candidate = (fromCode && errors.has(fromCode as ErrorKey) ? fromCode : messageKey(message)) ?? "generic";
    const key = candidate as ErrorKey;
    return errors.has(key) ? errors(key) : errors("generic");
  }

  async function verifyPasskey() {
    if (busy) return;
    setBusy("passkey");
    setError(null);
    try {
      const result = await authClient.signIn.passkey({ autoFill: false });
      if (result.error || !result.data) {
        const failure = result.error as { code?: string; message?: string } | null;
        setError(errorMessage(failure?.code, failure?.message));
        setBusy(null);
        return;
      }
      window.location.assign(next);
    } catch {
      setError(ui("offline"));
      setBusy(null);
    }
  }

  async function signInAnotherWay() {
    setBusy("other");
    setError(null);
    const result = await call("/sign-out", {});
    if (result.ok) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/auth?mode=sign-in&next=${encodeURIComponent(next)}`);
      return;
    }
    setError(result.message);
    setBusy(null);
  }

  return (
    <div className="space-y-4">
      {error ? <Notice tone="negative" role="alert" title={error} /> : null}
      <Button type="button" className="w-full" loading={busy === "passkey"} loadingLabel={passkeys("signingIn")} onClick={() => void verifyPasskey()} autoFocus>
        {passkeys("signIn")}
      </Button>
      <p>
        {setupHref ? <Link className="link" href={setupHref}>{t("stepUpSetUpCode")}</Link> : (
          <Button type="button" variant="tertiary" disabled={busy !== null} onClick={() => void signInAnotherWay()}>
            {t("stepUpOther")}
          </Button>
        )}
      </p>
    </div>
  );
}
