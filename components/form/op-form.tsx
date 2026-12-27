"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";
import { ageOn, isIsoDate, today } from "@/lib/domain/dates";
import { callApi } from "./api";
import { Field } from "./field";
import type { ApiError, FieldSpec, FormAnswer, UploadedFile } from "./types";

type Values = Record<string, unknown>;

export function initialValues(fields: FieldSpec[]): Values {
  return Object.fromEntries(
    fields.map((field) => [
      field.name,
      field.defaultValue ??
        (field.type === "checkbox" ? false : field.type === "multiselect" || field.type === "files" ? [] : field.type === "scores" ? {} : ""),
    ]),
  );
}

/** Only once the whole date of birth is there. */
const isYoungerThan = (dateOfBirth: string, age: number) => isIsoDate(dateOfBirth) && ageOn(dateOfBirth, today()) < age;

const ageProblem = ({ name, tooYoung }: FieldSpec, values: Values): string | undefined =>
  tooYoung && isYoungerThan(String(values[name] ?? ""), tooYoung.under) ? tooYoung.message : undefined;

export function isVisible(field: FieldSpec, values: Values): boolean {
  if (!field.showWhen) return true;
  const value = String(values[field.showWhen.field] ?? "");
  if ("in" in field.showWhen) return field.showWhen.in.includes(value);
  return isYoungerThan(value, field.showWhen.under);
}

const CLEARABLE_TEXT_TYPES: ReadonlySet<string> = new Set(["text", "email", "url", "tel", "textarea"]);

/** Turns form state into the JSON the API expects. Empty answers are left out unless asked to send cleared text. */
export function toBody(fields: FieldSpec[], values: Values, sendEmpty = false): Values {
  const body: Values = {};
  for (const field of fields) {
    if (!isVisible(field, values)) continue;
    const value = values[field.name];
    if (field.type === "files") body[field.name] = ((value as UploadedFile[]) ?? []).map((file) => file.id);
    else if (value !== "" && value !== undefined) body[field.name] = typeof value === "string" ? value.trim() : value;
    else if (sendEmpty && !field.required && (field.clearable || field.type === undefined || CLEARABLE_TEXT_TYPES.has(field.type))) body[field.name] = "";
  }
  return body;
}

export function OpForm({
  action,
  method = "POST",
  fields,
  submitLabel,
  submitVariant = "primary",
  extra,
  success,
  redirectTo,
  draft,
  resetOnSuccess = false,
  note,
  followUrl = false,
  sendEmpty = false,
}: {
  action: string;
  method?: string;
  fields: FieldSpec[];
  submitLabel: string;
  submitVariant?: ButtonVariant;
  extra?: Values;
  success?: string;
  /** May contain {id}, replaced from the API response. */
  redirectTo?: string;
  draft?: { label: string; success: string };
  /** true starts again from the beginning. A list empties only those fields. */
  resetOnSuccess?: boolean | string[];
  note?: string;
  /** Sends the browser to `url` from the response, used for hosted checkout. */
  followUrl?: boolean;
  /** Sends empty optional text fields as "", so edits can clear stored values. */
  sendEmpty?: boolean;
}) {
  const t = useTranslations("ui");
  const router = useRouter();
  const [values, setValues] = useState<Values>(() => initialValues(fields));
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<"submit" | "draft" | null>(null);
  const summary = useRef<HTMLDivElement>(null);
  // State changes only after the next render. This stops a second press before that.
  const sending = useRef(false);

  async function send(intent: "submit" | "draft") {
    if (sending.current) return;
    sending.current = true;
    setBusy(intent);
    setError(null);
    setDone(null);
    const result = await callApi<FormAnswer>(action, {
      method,
      body: { ...extra, ...toBody(fields, values, sendEmpty), ...(draft ? { intent } : {}) },
      offline: t("offline"),
      unexpected: t("unexpected"),
    });
    if (!result.ok) {
      sending.current = false;
      setBusy(null);
      setError(result.error);
      requestAnimationFrame(() => summary.current?.focus());
      return;
    }
    if (intent === "draft" && draft) {
      sending.current = false;
      setBusy(null);
      setDone(draft.success);
      return;
    }
    if (followUrl && result.data.url) {
      window.location.assign(result.data.url);
      return;
    }
    if (redirectTo) {
      router.push(redirectTo.replace("{id}", String(result.data.id ?? "")));
      router.refresh();
      return;
    }
    sending.current = false;
    setBusy(null);
    setDone(success ?? t("saved"));
    if (resetOnSuccess === true) setValues(initialValues(fields));
    else if (resetOnSuccess) setValues((current) => ({ ...current, ...initialValues(fields.filter((field) => resetOnSuccess.includes(field.name))) }));
    router.refresh();
    requestAnimationFrame(() => summary.current?.focus());
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send("submit");
  }

  const visible = fields.filter((field) => isVisible(field, values));

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <div ref={summary} tabIndex={-1} className="outline-none">
        {error ? (
          <Notice tone="negative" role="alert" title={error.message}>
            {error.fields && Object.keys(error.fields).length > 0 ? (
              <ul className="list-disc pl-5">
                {Object.entries(error.fields).map(([name, message]) => (
                  <li key={name}>
                    {fields.find((field) => field.name === name)?.label ?? name}: {message}
                  </li>
                ))}
              </ul>
            ) : null}
          </Notice>
        ) : done ? (
          <Notice tone="positive" role="status" title={done} />
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-x-6 gap-y-6 sm:grid-cols-2">
        {visible.map((field) => (
          <div key={field.name} className={field.half ? "min-w-0" : "min-w-0 sm:col-span-2"}>
            {field.section ? (
              <div className="mb-5 border-t border-line pt-6">
                <h3 className="heading text-[1.1875rem]">{field.section.title}</h3>
                {field.section.intro ? <p className="mt-1 max-w-[66ch] text-sm text-soft">{field.section.intro}</p> : null}
              </div>
            ) : null}
            <Field
              spec={field}
              value={values[field.name]}
              error={ageProblem(field, values) ?? error?.fields?.[field.name]}
              onChange={(value) => setValues((current) => {
                const next = { ...current, [field.name]: value };
                if (value === false) for (const name of field.clears ?? []) next[name] = false;
                if (value === true) for (const name of field.ticks ?? []) next[name] = true;
                return next;
              })}
            />
          </div>
        ))}
      </div>
      {note ? <p className="max-w-[66ch] text-sm text-soft">{note}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant={submitVariant} loading={busy === "submit"} disabled={busy !== null} loadingLabel={t("working")}>
          {submitLabel}
        </Button>
        {draft ? (
          <Button type="button" variant="secondary" loading={busy === "draft"} disabled={busy !== null} loadingLabel={t("working")} onClick={() => void send("draft")}>
            {draft.label}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
