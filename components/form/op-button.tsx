"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { callApi } from "./api";
import { Field } from "./field";
import { initialValues, isVisible, toBody } from "./op-form";
import type { ApiError, FieldSpec } from "./types";

/** One action, with an optional confirmation dialog that can collect a reason. */
export function OpButton({
  action,
  method = "POST",
  body,
  label,
  icon,
  variant = "secondary",
  confirm,
  redirectTo,
  followUrl = false,
  className,
  ariaLabel,
}: {
  action: string;
  method?: string;
  body?: Record<string, unknown>;
  label: string;
  icon?: ReactNode;
  variant?: ButtonVariant;
  confirm?: { title: string; body?: string; confirmLabel: string; fields?: FieldSpec[] };
  redirectTo?: string;
  followUrl?: boolean;
  className?: string;
  /** Says more than the label when several buttons share it. Has to start with the label. */
  ariaLabel?: string;
}) {
  const t = useTranslations("ui");
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const fields = confirm?.fields ?? [];
  const [values, setValues] = useState<Record<string, unknown>>(() => initialValues(fields));
  const [busy, setBusy] = useState(false);
  // State changes only after the next render. This stops a second press before that.
  const sending = useRef(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function run() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    const result = await callApi<{ id?: string; url?: string }>(action, {
      method,
      body: { ...body, ...toBody(fields, values) },
      offline: t("offline"),
      unexpected: t("unexpected"),
    });
    if (!result.ok) {
      sending.current = false;
      setBusy(false);
      setError(result.error);
      return;
    }
    if (followUrl && result.data.url) {
      window.location.assign(result.data.url);
      return;
    }
    dialog.current?.close();
    sending.current = false;
    setBusy(false);
    setValues(initialValues(fields));
    if (redirectTo) router.push(redirectTo.replace("{id}", String(result.data.id ?? "")));
    router.refresh();
  }

  const problem = error && !error.fields ? (
    <p role="alert" className="text-sm font-medium text-negative">{error.message}</p>
  ) : null;

  if (!confirm) {
    return (
      <span className="inline-flex flex-col items-start gap-1">
        <Button type="button" variant={variant} className={className} aria-label={ariaLabel} loading={busy} loadingLabel={t("working")} onClick={() => void run()}>
          {icon}{label}
        </Button>
        {problem}
      </span>
    );
  }

  return (
    <>
      <Button type="button" variant={variant} className={className} aria-label={ariaLabel} onClick={() => dialog.current?.showModal()}>
        {icon}{label}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-card bg-surface p-6 text-left text-ink md:p-8"
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
          className="space-y-5"
        >
          <h2 id={titleId} className="heading text-[1.5rem]">{confirm.title}</h2>
          {confirm.body ? <p className="text-soft">{confirm.body}</p> : null}
          {fields.filter((field) => isVisible(field, values)).map((field) => (
            <Field
              key={field.name}
              spec={field}
              value={values[field.name]}
              error={error?.fields?.[field.name]}
              onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))}
            />
          ))}
          {problem}
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="tertiary" onClick={() => dialog.current?.close()}>{t("cancel")}</Button>
            <Button type="submit" variant={variant === "destructive" ? "destructive" : "primary"} loading={busy} loadingLabel={t("working")}>
              {confirm.confirmLabel}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
