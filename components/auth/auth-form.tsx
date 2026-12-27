"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Field } from "@/components/form/field";
import { initialValues, toBody } from "@/components/form/op-form";
import type { FieldSpec } from "@/components/form/types";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";

/** Calls the sign-in service and turns its error codes into readable text. */
export function useAuthCall() {
  const ui = useTranslations("ui");
  const t = useTranslations("auth.problems");
  return async <T,>(path: string, body: unknown, method = "POST"): Promise<{ ok: true; data: T } | { ok: false; message: string }> => {
    let response: Response;
    try {
      response = await fetch(`/api/auth${path}`, {
        method, credentials: "same-origin",
        headers: method === "GET" ? undefined : { "content-type": "application/json" },
        body: method === "GET" ? undefined : JSON.stringify(body),
      });
    } catch {
      return { ok: false, message: ui("offline") };
    }
    const payload = (await response.json().catch(() => null)) as (T & { code?: string }) | null;
    if (response.ok) return { ok: true, data: payload as T };
    if (response.status === 429) return { ok: false, message: t("tooMany") };
    const code = payload?.code as Parameters<typeof t>[0] | undefined;
    return { ok: false, message: code && t.has(code) ? t(code) : t("generic") };
  };
}

export function AuthForm({
  endpoint,
  fields,
  submitLabel,
  extra,
  next,
  done,
  resend,
}: {
  endpoint: string;
  fields: FieldSpec[];
  submitLabel: string;
  extra?: Record<string, unknown>;
  /** Where to go after success. Sign-in may go to the second step first. */
  next?: string;
  done?: { title: string; body: string; action?: ReactNode };
  /** Offers to send the confirmation email again to the address in the form. */
  resend?: { label: string; sent: string };
}) {
  const ui = useTranslations("ui");
  const call = useAuthCall();
  const [values, setValues] = useState(() => initialValues(fields));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [resent, setResent] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const trap = useRef<HTMLInputElement>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await call<{ twoFactorRedirect?: boolean }>(endpoint, { ...extra, ...toBody(fields, values), ...(trap.current?.value ? { website: trap.current.value } : {}) });
    if (!result.ok) {
      setBusy(false);
      setError(result.message);
      requestAnimationFrame(() => top.current?.focus());
      return;
    }
    if (result.data?.twoFactorRedirect) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/two-factor?next=${encodeURIComponent(next ?? "/app")}`);
      return;
    }
    if (next) {
      // A full load, so that no page rendered for a visitor stays in the browser cache.
      window.location.assign(next);
      return;
    }
    setBusy(false);
    setFinished(true);
    requestAnimationFrame(() => top.current?.focus());
  }

  async function sendAgain() {
    setBusy(true);
    setError(null);
    setResent(false);
    const result = await call("/send-verification-email", { email: String(values.email).trim(), callbackURL: extra?.callbackURL });
    setBusy(false);
    if (result.ok) setResent(true);
    else setError(result.message);
  }

  if (finished && done) {
    return (
      <div ref={top} tabIndex={-1} className="outline-none">
        <Notice tone="positive" role="status" title={done.title} actions={done.action}>{done.body}</Notice>
        {resend ? (
          <div className="mt-5 space-y-4">
            <Button type="button" variant="secondary" loading={busy} loadingLabel={ui("working")} onClick={() => void sendAgain()}>{resend.label}</Button>
            {error ? <Notice tone="negative" role="alert" title={error} /> : resent ? <p role="status">{resend.sent}</p> : null}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <div ref={top} tabIndex={-1} className="outline-none">
        {error ? <Notice tone="negative" role="alert" title={error} /> : null}
      </div>
      {/* People never see this field, so only an automated sign-up fills it in. */}
      {endpoint === "/sign-up/email" ? <div aria-hidden="true" className="sr-only"><input ref={trap} type="text" name="website" tabIndex={-1} autoComplete="off" /></div> : null}
      {fields.map((field) => (
        <Field key={field.name} spec={field} value={values[field.name]} onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))} />
      ))}
      <Button type="submit" loading={busy} loadingLabel={ui("working")} className="w-full">{submitLabel}</Button>
    </form>
  );
}
