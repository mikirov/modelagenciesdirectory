"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { authClient } from "@/lib/auth/client";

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

export function PasskeySignIn({ next }: { next: string }) {
  const t = useTranslations("auth.passkeys");
  const errors = useTranslations("auth.passkeys.errors");
  const ui = useTranslations("ui");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  type ErrorKey = Parameters<typeof errors>[0];
  function errorMessage(code?: string, message?: string): string {
    const fromCode = code ? ERROR_ALIASES[code] ?? code : undefined;
    const candidate = (fromCode && errors.has(fromCode as ErrorKey) ? fromCode : messageKey(message)) ?? "generic";
    const key = candidate as ErrorKey;
    return errors.has(key) ? errors(key) : errors("generic");
  }

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      const result = await authClient.signIn.passkey({ autoFill: false });
      if (result.error || !result.data) {
        const failure = result.error as { code?: string; message?: string } | null;
        setError(errorMessage(failure?.code, failure?.message));
        setBusy(false);
        return;
      }
      window.location.assign(next);
    } catch {
      setBusy(false);
      setError(ui("offline"));
    }
  }

  return (
    <div className="mb-6">
      {error ? <div className="mb-4"><Notice tone="negative" role="alert" title={error} /></div> : null}
      <Button type="button" variant="secondary" className="w-full" loading={busy} loadingLabel={t("signingIn")} onClick={() => void signIn()}>
        {t("signIn")}
      </Button>
    </div>
  );
}
