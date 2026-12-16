"use client";

import type { ApiResponse } from "@/lib/api/types";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { callApi } from "@/components/form/api";
import { Button } from "@/components/ui/button";

/** The file is built on the server, sent once and saved by the browser. Nothing is kept in between. */
export function ExportButton({ forUserId, label, done }: { forUserId?: string; label: string; done: string }) {
  const t = useTranslations("ui");
  const router = useRouter();
  const busyNow = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function download() {
    if (busyNow.current) return;
    busyNow.current = true;
    setBusy(true);
    setMessage(null);
    const result = await callApi<ApiResponse<"POST /account/export">>("/api/v1/account/export", { body: { forUserId }, offline: t("offline"), unexpected: t("unexpected") });
    if (result.ok) {
      const address = URL.createObjectURL(new Blob([JSON.stringify(result.data.content, null, 2)], { type: "application/json" }));
      const link = Object.assign(document.createElement("a"), { href: address, download: result.data.fileName });
      document.body.append(link);
      link.click();
      link.remove();
      // Safari on iPhone reads the file after the click has returned.
      setTimeout(() => URL.revokeObjectURL(address), 60_000);
      router.refresh();
    }
    setMessage(result.ok ? { ok: true, text: done } : { ok: false, text: result.error.message });
    setBusy(false);
    busyNow.current = false;
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="secondary" loading={busy} loadingLabel={t("working")} onClick={() => void download()}>{label}</Button>
      {message ? <p role={message.ok ? "status" : "alert"} className={`text-sm font-medium ${message.ok ? "text-positive" : "text-negative"}`}>{message.text}</p> : null}
    </div>
  );
}
