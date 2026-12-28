"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState, type FormEvent } from "react";
import { Field } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { authClient } from "@/lib/auth/client";
import { useAuthCall } from "./auth-form";

interface PasskeySummary {
  id: string;
  name: string | null;
  createdAt: string;
}

const ERROR_ALIASES: Record<string, string> = {
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: "PREVIOUSLY_REGISTERED",
  ERROR_CEREMONY_ABORTED: "REGISTRATION_CANCELLED",
  ERROR_ABORTED: "REGISTRATION_CANCELLED",
  NotAllowedError: "AUTH_CANCELLED",
  AbortError: "AUTH_CANCELLED",
};

export function PasskeyPanel({ isStaff, twoFactorEnabled, next }: { isStaff: boolean; twoFactorEnabled: boolean; next?: string }) {
  const t = useTranslations("auth.passkeys");
  const errors = useTranslations("auth.passkeys.errors");
  const ui = useTranslations("ui");
  const format = useFormatter();
  const call = useAuthCall();
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [passkeyName, setPasskeyName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void call<PasskeySummary[]>("/passkey/list-user-passkeys", undefined, "GET").then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.ok && Array.isArray(result.data)) {
        setPasskeys(result.data);
        setLoadError(false);
      } else {
        setLoadError(true);
      }
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  type ErrorKey = Parameters<typeof errors>[0];
  function errorMessage(code?: string): string {
    const key = (code ? ERROR_ALIASES[code] ?? code : "generic") as ErrorKey;
    return errors.has(key) ? errors(key) : errors("generic");
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    setBusy("add");
    setError(null);
    setNotice(null);
    const name = passkeyName.trim();
    try {
      const result = await authClient.passkey.addPasskey(name ? { name } : undefined);
      if (result.error || !result.data) {
        const code = result.error && "code" in result.error ? (result.error as { code?: string }).code : undefined;
        setError(errorMessage(code));
        return;
      }
      if (next) {
        // Adding a passkey does not verify the session. The second step asks for it once.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign(`/two-factor?next=${encodeURIComponent(next)}`);
        return;
      }
      setPasskeyName("");
      setNotice(t("added"));
      setLoading(true);
      setVersion((value) => value + 1);
    } catch {
      setError(ui("offline"));
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    setBusy(id);
    setError(null);
    setNotice(null);
    let response: Response;
    try {
      response = await fetch(`/api/account/passkeys/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" });
    } catch {
      setBusy(null);
      setError(ui("offline"));
      return;
    }
    const payload = (await response.json().catch(() => null)) as { code?: string } | null;
    setBusy(null);
    if (!response.ok) {
      setError(errorMessage(payload?.code));
      return;
    }
    setConfirming(null);
    setNotice(t("removed"));
    setLoading(true);
    setVersion((value) => value + 1);
  }

  const lastPasskeyGuard = isStaff && !twoFactorEnabled && passkeys.length === 1;

  return (
    <div className="space-y-6">
      {notice ? <Notice tone="positive" role="status" title={notice} /> : null}
      {error ? <Notice tone="negative" role="alert" title={error} /> : null}
      {loading ? (
        <p role="status" className="text-soft">{t("loading")}</p>
      ) : loadError ? (
        <Notice tone="negative" role="alert" title={t("loadError")} />
      ) : passkeys.length === 0 ? (
        <div className="rounded-r-control border-l-[3px] border-gold bg-sunken p-5">
          <p className="heading text-[1.25rem]">{t("setupTitle")}</p>
          <p className="mt-1 max-w-[60ch] text-soft">{t("setupBody")}</p>
          <form className="mt-4 max-w-md space-y-4" noValidate onSubmit={(event) => void add(event)}>
            <Field
              spec={{ name: "passkey-name", label: t("nameLabel"), help: t("nameHelp") }}
              value={passkeyName}
              onChange={(value) => setPasskeyName(String(value))}
            />
            <Button type="submit" loading={busy === "add"} loadingLabel={t("adding")}>{t("setupAction")}</Button>
          </form>
        </div>
      ) : (
        <>
          {!notice ? <Notice tone="positive" title={t("enabled")} /> : null}
          <ul className="divide-y divide-line border-y border-line">
          {passkeys.map((passkey) => {
            const label = passkey.name?.trim() || t("defaultName");
            const guardId = `passkey-guard-${passkey.id}`;
            const created = new Date(passkey.createdAt);
            const date = Number.isNaN(created.getTime()) ? null : format.dateTime(created, { day: "numeric", month: "long", year: "numeric" });
            const blocked = lastPasskeyGuard;
            return (
              <li key={passkey.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{label}</p>
                  {date ? <p className="text-sm text-soft">{t("created", { date })}</p> : null}
                </div>
                {confirming === passkey.id ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <p role="status">{t("confirmRemove")}</p>
                    <Button
                      type="button" variant="destructive" loading={busy === passkey.id} loadingLabel={ui("working")}
                      onClick={() => void remove(passkey.id)}
                    >
                      {t("confirmRemoveAction")}
                    </Button>
                    <Button type="button" variant="secondary" disabled={busy === passkey.id} onClick={() => setConfirming(null)}>
                      {ui("cancel")}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    {blocked ? <p id={guardId} className="text-sm text-soft">{t("guard")}</p> : null}
                    <Button
                      type="button" variant="secondary" disabled={blocked}
                      aria-describedby={blocked ? guardId : undefined}
                      aria-label={t("removeLabel", { name: label })}
                      onClick={() => { setConfirming(passkey.id); setError(null); setNotice(null); }}
                    >
                      {t("remove")}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
          </ul>
        </>
      )}
      {passkeys.length > 0 ? (
        <form className="max-w-md space-y-4" noValidate onSubmit={(event) => void add(event)}>
          <Field
            spec={{ name: "passkey-name", label: t("nameLabel"), help: t("nameHelp") }}
            value={passkeyName}
            onChange={(value) => setPasskeyName(String(value))}
          />
          <Button type="submit" loading={busy === "add"} loadingLabel={t("adding")}>{t("add")}</Button>
        </form>
      ) : null}
    </div>
  );
}
