"use client";

import type { ApiResponse } from "@/lib/api/types";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { callApi } from "./api";

/** Opens a private file. The link is created on click and works for one minute. */
export function FileLink({ id, name, label }: { id: string; name: string; label: string }) {
  const t = useTranslations("ui");
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-3">
      <button
        type="button"
        className="link min-h-9 text-left"
        onClick={async () => {
          setError(null);
          // Opened before waiting, or the browser treats it as a pop-up.
          const tab = window.open("", "_blank");
          const result = await callApi<ApiResponse<"POST /files/:id/link">>(`/api/v1/files/${id}/link`, { body: {}, offline: t("offline"), unexpected: t("unexpected") });
          if (result.ok && tab) tab.location.href = result.data.url;
          else {
            tab?.close();
            setError(result.ok ? t("unexpected") : result.error.message);
          }
        }}
      >
        {name}<span className="sr-only"> ({label})</span>
      </button>
      {error ? <span role="alert" className="text-sm text-negative">{error}</span> : null}
    </span>
  );
}
