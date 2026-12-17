"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { callApi } from "@/components/form/api";
import type { ApiError } from "@/components/form/types";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/primitives";

interface InviteResult {
  url: string;
  expiresAt: string;
}

export function AgencyInvitePanel({ applicationId, hasLink, days }: { applicationId: string; hasLink: boolean; days: number }) {
  const t = useTranslations("apply.status.invite");
  const ui = useTranslations("ui");
  const format = useFormatter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [result, setResult] = useState<InviteResult | null>(null);
  const [generated, setGenerated] = useState(false);
  const [copied, setCopied] = useState(false);

  async function generate() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    const response = await callApi<InviteResult>(`/api/v1/applications/${applicationId}/agency-invite`, {
      method: "POST",
      body: {},
      offline: ui("offline"),
      unexpected: ui("unexpected"),
    });
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setResult(response.data);
    setGenerated(true);
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.url);
      setCopied(true);
    } catch {
      input.current?.select();
    }
  }

  return (
    <div className="space-y-4">
      <p className="max-w-[66ch] text-sm text-soft">{t("explanation", { days })}</p>
      {error ? <Notice tone="negative" role="alert" title={error.message} /> : null}
      <div>
        <Button type="button" variant={result ? "secondary" : "primary"} loading={busy} loadingLabel={ui("working")} onClick={() => void generate()}>
          {hasLink || generated ? t("regenerate") : t("generate")}
        </Button>
      </div>
      {result ? (
        <div className="space-y-3 rounded-control border border-line bg-surface p-4">
          <div>
            <label htmlFor={`${id}-link`} className="block font-medium">{t("linkLabel")}</label>
            <input
              ref={input}
              id={`${id}-link`}
              readOnly
              value={result.url}
              onFocus={(event) => event.currentTarget.select()}
              className="control figures mt-1.5"
            />
          </div>
          <p className="text-sm text-soft">
            {t("expires", {
              date: format.dateTime(new Date(result.expiresAt), { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }),
            })}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={() => void copy()}>{t("copy")}</Button>
            {copied ? <span role="status" className="text-sm font-medium text-positive">{t("copied")}</span> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
