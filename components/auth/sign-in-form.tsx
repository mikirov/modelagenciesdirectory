"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { Field } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { authClient } from "@/lib/auth/client";
import { useAuthCall } from "./auth-form";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export function SignInForm({ next }: { next: string }) {
  const t = useTranslations("auth");
  const passkeys = useTranslations("auth.passkeys");
  const passkeyErrors = useTranslations("auth.passkeys.errors");
  const problems = useTranslations("auth.problems");
  const ui = useTranslations("ui");
  const call = useAuthCall();
  const top = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<"email" | "password" | "passkey">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"check" | "password" | "passkey" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);

  type ErrorKey = Parameters<typeof passkeyErrors>[0];
  function passkeyMessage(code?: string, message?: string): string {
    const fromCode = code ? ERROR_ALIASES[code] ?? code : undefined;
    const candidate = (fromCode && passkeyErrors.has(fromCode as ErrorKey) ? fromCode : messageKey(message)) ?? "generic";
    const key = candidate as ErrorKey;
    return passkeyErrors.has(key) ? passkeyErrors(key) : passkeyErrors("generic");
  }

  function focusTop() {
    requestAnimationFrame(() => top.current?.focus());
  }

  function changeEmail() {
    setStep("email");
    setPassword("");
    setError(null);
    setPasskeyError(null);
    setBusy(null);
    focusTop();
  }

  async function signInWithPasskey() {
    if (busy === "passkey") return;
    setBusy("passkey");
    setPasskeyError(null);
    setError(null);
    try {
      const result = await authClient.signIn.passkey({ autoFill: false });
      if (result.error || !result.data) {
        const failure = result.error as { code?: string; message?: string } | null;
        setPasskeyError(passkeyMessage(failure?.code, failure?.message));
        setBusy(null);
        focusTop();
        return;
      }
      window.location.assign(next);
    } catch {
      setPasskeyError(ui("offline"));
      setBusy(null);
      focusTop();
    }
  }

  async function submitEmail(event: FormEvent) {
    event.preventDefault();
    const normalized = email.trim().toLowerCase();
    if (!EMAIL.test(normalized)) {
      setError(problems("INVALID_EMAIL"));
      focusTop();
      return;
    }
    setBusy("check");
    setError(null);
    setPasskeyError(null);
    const result = await call<{ hasPasskey?: boolean }>("/passkey/check", { email: normalized });
    if (!result.ok) {
      setBusy(null);
      setError(result.message);
      focusTop();
      return;
    }
    setEmail(normalized);
    if (result.data?.hasPasskey) {
      setStep("passkey");
      setBusy(null);
      await signInWithPasskey();
      return;
    }
    setStep("password");
    setBusy(null);
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    setBusy("password");
    setError(null);
    const result = await call<{ twoFactorRedirect?: boolean }>("/sign-in/email", { email, password, callbackURL: "/app" });
    if (!result.ok) {
      setBusy(null);
      setError(result.message);
      focusTop();
      return;
    }
    if (result.data?.twoFactorRedirect) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/two-factor?next=${encodeURIComponent(next ?? "/app")}`);
      return;
    }
    window.location.assign(next);
  }

  function usePassword() {
    setStep("password");
    setPasskeyError(null);
    setBusy(null);
    focusTop();
  }

  const errorNotice = error ? <Notice tone="negative" role="alert" title={error} /> : null;

  if (step === "email") {
    return (
      <form onSubmit={submitEmail} noValidate className="space-y-5">
        <div ref={top} tabIndex={-1} className="outline-none">{errorNotice}</div>
        <Field
          spec={{ name: "email", label: t("email"), type: "email", autoComplete: "username", required: true, maxLength: 254 }}
          value={email}
          onChange={(value) => setEmail(typeof value === "string" ? value : "")}
        />
        <Button type="submit" loading={busy === "check"} loadingLabel={ui("working")} className="w-full">
          {t("signIn.continue")}
        </Button>
      </form>
    );
  }

  if (step === "passkey") {
    return (
      <div className="space-y-4">
        <div ref={top} tabIndex={-1} className="outline-none">
          {passkeyError ? <Notice tone="negative" role="alert" title={passkeyError} /> : null}
        </div>
        <p className="text-sm text-soft">
          {t("signIn.signingInAs")} <span className="font-medium text-ink">{email}</span>
        </p>
        {passkeyError ? (
          <div className="grid gap-3">
            <Button type="button" variant="secondary" className="w-full" loading={busy === "passkey"} loadingLabel={passkeys("signingIn")} onClick={() => void signInWithPasskey()}>
              {passkeys("signIn")}
            </Button>
            <Button type="button" variant="tertiary" className="w-full" onClick={usePassword}>
              {t("signIn.usePassword")}
            </Button>
          </div>
        ) : (
          <>
            <p className="text-sm">{t("signIn.passkeyIntro")}</p>
            <Button type="button" variant="secondary" className="w-full" loading={busy === "passkey"} loadingLabel={passkeys("signingIn")} onClick={() => void signInWithPasskey()}>
              {passkeys("signIn")}
            </Button>
          </>
        )}
        <p className="text-sm">
          <button type="button" className="link" onClick={changeEmail}>{t("signIn.changeEmail")}</button>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submitPassword} noValidate className="space-y-5">
      <div ref={top} tabIndex={-1} className="outline-none">{errorNotice}</div>
      <p className="text-sm text-soft">
        {t("signIn.signingInAs")} <span className="font-medium text-ink">{email}</span>{" "}
        <button type="button" className="link" onClick={changeEmail}>{t("signIn.changeEmail")}</button>
      </p>
      <input type="email" name="email" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden className="sr-only" />
      <Field
        spec={{ name: "password", label: t("password"), type: "password", autoComplete: "current-password", required: true }}
        value={password}
        onChange={(value) => setPassword(typeof value === "string" ? value : "")}
      />
      <Button type="submit" loading={busy === "password"} loadingLabel={ui("working")} className="w-full">
        {t("signIn.submit")}
      </Button>
    </form>
  );
}
