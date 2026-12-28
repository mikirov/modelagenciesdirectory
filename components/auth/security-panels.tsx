"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { renderSVG } from "uqr";
import { useAuthCall } from "./auth-form";

export function TwoFactorPanel({ enabled, next }: { enabled: boolean; next?: string }) {
  const t = useTranslations("auth.security");
  const a = useTranslations("auth");
  const ui = useTranslations("ui");
  const call = useAuthCall();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(step: () => Promise<{ ok: boolean; message?: string }>) {
    setBusy(true);
    setError(null);
    const result = await step();
    setBusy(false);
    if (!result.ok) setError(result.message ?? null);
  }

  const begin = () =>
    run(async () => {
      const result = await call<{ totpURI: string; backupCodes: string[] }>("/two-factor/enable", { password });
      if (result.ok) setSetup(result.data);
      return result;
    });
  const finish = () =>
    run(async () => {
      const result = await call("/two-factor/verify-totp", { code: code.replace(/\s/g, "") });
      if (result.ok && next) {
        // A full load, so that no redirect remembered from before the code was entered is reused.
        window.location.assign(next);
      } else if (result.ok) {
        setSetup(null);
        setPassword("");
        router.refresh();
      }
      return result;
    });
  const disable = () =>
    run(async () => {
      const result = await call("/two-factor/disable", { password });
      if (result.ok) {
        setPassword("");
        router.refresh();
      }
      return result;
    });

  const alert = error ? <Notice tone="negative" role="alert" title={error} /> : null;

  if (setup) {
    const secret = new URL(setup.totpURI).searchParams.get("secret") ?? "";
    const svg = `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(setup.totpURI, { border: 2 }))}`;
    return (
      <form className="space-y-6" noValidate onSubmit={(event) => { event.preventDefault(); void finish(); }}>
        {alert}
        <div className="grid gap-6 sm:grid-cols-[12rem_1fr]">
          <img src={svg} alt={t("qrAlt")} width={192} height={192} className="size-48 bg-white" />
          <div>
            <h3 className="font-semibold">{t("scanTitle")}</h3>
            <p className="mt-1 text-soft">{t("scanBody")}</p>
            <p className="figures mt-3 break-all font-medium" data-testid="totp-secret">{secret}</p>
          </div>
        </div>
        <div>
          <h3 className="font-semibold">{t("backupTitle")}</h3>
          <p className="mt-1 max-w-[60ch] text-soft">{t("backupBody")}</p>
          <ul className="figures mt-3 grid grid-cols-2 gap-x-8 gap-y-1 sm:grid-cols-3">
            {setup.backupCodes.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
        <div className="max-w-60">
          <Field spec={{ name: "code", label: a("code"), type: "code", required: true }} value={code} onChange={(value) => setCode(String(value))} />
        </div>
        <Button type="submit" loading={busy} loadingLabel={ui("working")}>{t("confirm")}</Button>
      </form>
    );
  }

  return (
    <form className="max-w-md space-y-5" noValidate onSubmit={(event) => { event.preventDefault(); void (enabled ? disable() : begin()); }}>
      {enabled ? <Notice tone="positive" title={t("twoFactorOn")} /> : null}
      {alert}
      <Field spec={{ name: "two-factor-password", label: a("currentPassword"), type: "password", autoComplete: "current-password", required: true }} value={password} onChange={(value) => setPassword(String(value))} />
      <Button type="submit" variant={enabled ? "destructive" : "primary"} loading={busy} loadingLabel={ui("working")}>{enabled ? t("turnOff") : t("turnOn")}</Button>
    </form>
  );
}

export function SessionActions() {
  const t = useTranslations("auth.security");
  const ui = useTranslations("ui");
  const call = useAuthCall();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button
        type="button" variant="secondary" loading={busy} loadingLabel={ui("working")}
        onClick={async () => {
          setBusy(true);
          const result = await call("/revoke-other-sessions", {});
          setBusy(false);
          setMessage(result.ok ? t("revoked") : result.message);
          router.refresh();
        }}
      >
        {t("revoke")}
      </Button>
      <p role="status">{message}</p>
    </div>
  );
}

export function SignOutButton({ className = "" }: { className?: string }) {
  const t = useTranslations("auth.security");
  const call = useAuthCall();
  return (
    <button
      type="button"
      className={`text-left hover:underline ${className}`}
      onClick={async () => {
        await call("/sign-out", {});
        // A full load clears pages cached for the signed-in person.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/");
      }}
    >
      {t("signOut")}
    </button>
  );
}
