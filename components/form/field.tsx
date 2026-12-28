"use client";

import type { ApiResponse } from "@/lib/api/types";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { EyeIcon, EyeOffIcon } from "@/components/ui/icons";
import { callApi } from "./api";
import type { FieldSpec, UploadedFile } from "./types";

const INPUT_TYPES: Record<string, string> = {
  text: "text", email: "email", url: "url", tel: "tel", number: "number", date: "date", password: "password",
};

export function Field({
  spec,
  value,
  error,
  onChange,
}: {
  spec: FieldSpec;
  value: unknown;
  error?: string;
  onChange: (value: unknown) => void;
}) {
  const t = useTranslations("ui");
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const helpId = spec.help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(" ") || undefined;
  const type = spec.type ?? "text";
  const common = {
    id,
    name: spec.name,
    "aria-describedby": describedBy,
    "aria-invalid": error ? true : undefined,
    "aria-required": spec.required || undefined,
  } as const;

  const label = (
    <span className="font-medium">
      {spec.label}
      {spec.required ? null : <span className="font-normal text-soft"> {t("optional")}</span>}
    </span>
  );
  const help = spec.help ? <p id={helpId} className="text-sm text-soft">{spec.help}</p> : null;
  const errorText = error ? (
    <p id={errorId} className="text-sm font-medium text-negative">{error}</p>
  ) : null;

  if (type === "checkbox") {
    return (
      <div className="space-y-1.5">
        <label htmlFor={id} className="flex items-start gap-3">
          <input
            {...common}
            type="checkbox"
            checked={value === true}
            onChange={(event) => onChange(event.target.checked)}
            className="mt-[0.2rem] size-5 shrink-0 accent-ink"
          />
          <span>
            {spec.label}
            {spec.required ? null : <span className="text-soft"> {t("optional")}</span>}
          </span>
        </label>
        {help}
        {errorText}
      </div>
    );
  }

  if (type === "radio" || type === "multiselect") {
    const selected = type === "multiselect" ? ((value as string[]) ?? []) : [];
    return (
      <fieldset aria-describedby={describedBy} aria-invalid={error ? true : undefined} className="min-w-0 space-y-2">
        <legend className="mb-1">{label}</legend>
        {help}
        <div className={type === "multiselect" ? "flex flex-wrap gap-x-6 gap-y-2" : "space-y-2"}>
          {spec.options?.map((option) => (
            <label key={option.value} className="flex items-start gap-3">
              <input
                type={type === "radio" ? "radio" : "checkbox"}
                name={spec.name}
                value={option.value}
                checked={type === "radio" ? value === option.value : selected.includes(option.value)}
                onChange={(event) =>
                  onChange(
                    type === "radio"
                      ? option.value
                      : event.target.checked
                        ? [...selected, option.value]
                        : selected.filter((item) => item !== option.value),
                  )
                }
                className="mt-[0.2rem] size-5 shrink-0 accent-ink"
              />
              <span>
                {option.label}
                {option.help ? <span className="block text-sm text-soft">{option.help}</span> : null}
              </span>
            </label>
          ))}
        </div>
        {errorText}
      </fieldset>
    );
  }

  if (type === "scores") {
    const scores = (value as Record<string, number>) ?? {};
    return (
      <fieldset aria-describedby={describedBy} className="min-w-0 space-y-1">
        <legend className="mb-1">{label}</legend>
        {help}
        <div className="divide-y divide-line border-y border-line">
          {spec.options?.map((option) => (
            <div key={option.value} role="radiogroup" aria-label={option.label} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
              <span>
                {option.label}
                {option.help ? <span className="block text-sm text-soft">{option.help}</span> : null}
              </span>
              <span className="flex gap-1">
                {[1, 2, 3, 4, 5].map((score) => (
                  <label
                    key={score}
                    className="figures flex size-10 items-center justify-center rounded-control border border-control has-checked:border-ink has-checked:bg-ink has-checked:text-on-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink"
                  >
                    <input
                      type="radio"
                      className="sr-only"
                      name={`${spec.name}.${option.value}`}
                      value={score}
                      aria-label={t("scoreOf", { score })}
                      checked={scores[option.value] === score}
                      onChange={() => onChange({ ...scores, [option.value]: score })}
                    />
                    <span aria-hidden>{score}</span>
                  </label>
                ))}
              </span>
            </div>
          ))}
        </div>
        {errorText}
      </fieldset>
    );
  }

  if (type === "files") {
    return (
      <div className="space-y-2">
        <label htmlFor={id}>{label}</label>
        {help}
        <FileUpload id={id} spec={spec} value={(value as UploadedFile[]) ?? []} onChange={onChange} describedBy={describedBy} invalid={Boolean(error)} />
        {errorText}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block">{label}</label>
      {help}
      {type === "textarea" ? (
        <textarea
          {...common}
          rows={spec.rows ?? 5}
          maxLength={spec.maxLength}
          value={(value as string) ?? ""}
          onChange={(event) => onChange(event.target.value)}
          className="control"
        />
      ) : type === "select" ? (
        <select {...common} value={(value as string) ?? ""} onChange={(event) => onChange(event.target.value)} className="control">
          <option value="">{t("choose")}</option>
          {spec.options?.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      ) : (
        <div className="relative">
          <input
            {...common}
            type={revealed ? "text" : (INPUT_TYPES[type] ?? "text")}
            inputMode={type === "money" ? "decimal" : type === "code" ? "numeric" : undefined}
            autoComplete={type === "code" ? "one-time-code" : (spec.autoComplete ?? "off")}
            {...(type === "password" ? { autoCapitalize: "none", autoCorrect: "off", spellCheck: false } : {})}
            maxLength={spec.maxLength}
            min={spec.min}
            max={spec.max}
            value={(value as string) ?? ""}
            onChange={(event) => onChange(event.target.value)}
            className={`control ${type === "money" || type === "number" || type === "code" ? "figures" : ""} ${spec.suffix || type === "password" ? "!pr-14" : ""}`}
          />
          {spec.suffix ? (
            <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-soft">{spec.suffix}</span>
          ) : null}
          {type === "password" ? (
            <button type="button" aria-controls={id} onClick={() => setRevealed(!revealed)} className="absolute inset-y-0 right-0 flex w-12 cursor-pointer items-center justify-center rounded-control text-soft hover:text-ink">
              {revealed ? <EyeOffIcon /> : <EyeIcon />}
              <span className="sr-only">{revealed ? t("hidePassword") : t("showPassword")}</span>
            </button>
          ) : null}
        </div>
      )}
      {spec.maxLength && type === "textarea" ? (
        <p className="figures text-right text-sm text-soft">{t("characters", { used: String((value as string) ?? "").length, max: spec.maxLength })}</p>
      ) : null}
      {errorText}
    </div>
  );
}

function FileUpload({
  id,
  spec,
  value,
  onChange,
  describedBy,
  invalid,
}: {
  id: string;
  spec: FieldSpec;
  value: UploadedFile[];
  onChange: (files: UploadedFile[]) => void;
  describedBy?: string;
  invalid: boolean;
}) {
  const t = useTranslations("ui");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const max = spec.maxFiles ?? 5;

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setProblem(null);
    setBusy(true);
    let files = value;
    for (const file of Array.from(list).slice(0, max - value.length)) {
      if (file.size > 4 * 1024 * 1024) {
        setProblem(t("fileTooLarge", { name: file.name }));
        continue;
      }
      const form = new FormData();
      form.set("file", file);
      form.set("purpose", spec.purpose ?? "evidence");
      const result = await callApi<ApiResponse<"POST /files">>("/api/v1/files", { form, offline: t("offline"), unexpected: t("unexpected") });
      if (result.ok) {
        files = [...files, result.data];
        onChange(files);
      } else {
        setProblem(result.error.message);
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  }

  return (
    <div className="space-y-2">
      {value.length > 0 ? (
        <ul className="divide-y divide-line border-y border-line">
          {value.map((file) => (
            <li key={file.id} className="flex items-center justify-between gap-4 py-2">
              <span className="min-w-0 truncate">{file.name}</span>
              <button type="button" className="link min-h-11 text-sm" onClick={() => onChange(value.filter((item) => item.id !== file.id))}>
                {t("removeFile")}<span className="sr-only"> {file.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {value.length < max ? (
        <input
          ref={input}
          id={id}
          type="file"
          multiple={max > 1}
          accept={spec.accept ?? ".pdf,.jpg,.jpeg,.png,.webp"}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          disabled={busy}
          onChange={(event) => upload(event.target.files)}
          className="block w-full text-sm file:mr-4 file:min-h-11 file:cursor-pointer file:rounded-control file:border file:border-solid file:border-ink file:bg-transparent file:px-4 file:text-[0.9375rem] file:font-medium file:text-ink"
        />
      ) : null}
      <p aria-live="polite" className="text-sm text-soft">
        {busy ? t("uploading") : problem ? <span className="font-medium text-negative">{problem}</span> : t(spec.purpose === "agency_logo" || spec.purpose === "profile_image" ? "imageRules" : "fileRules")}
      </p>
    </div>
  );
}
