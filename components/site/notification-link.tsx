"use client";

import type { ApiResponse } from "@/lib/api/types";
import { useRouter } from "next/navigation";
import { useRef, type MouseEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { callApi } from "@/components/form/api";

/** A normal link that also marks the notification as read on the way. */
export function NotificationLink({ id, href, unread, className = "", children }: { id: string; href: string; unread: boolean; className?: string; children: ReactNode }) {
  const t = useTranslations("ui");
  const router = useRouter();
  const opening = useRef(false);

  async function open(event: MouseEvent) {
    if (!unread) return;
    const read = () => callApi<ApiResponse<"POST /notifications/:id/read">>(`/api/v1/notifications/${id}/read`, { body: {}, offline: t("offline"), unexpected: t("unexpected") });
    // Opened in another tab: the browser follows the link, and this page only records it.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      void read().then(() => router.refresh());
      return;
    }
    event.preventDefault();
    if (opening.current) return;
    opening.current = true;
    // Recorded first, so the next page already shows the right count. A failure never blocks the way.
    await read();
    opening.current = false;
    router.push(href);
    router.refresh();
  }

  return <a href={href} onClick={open} className={className}>{children}</a>;
}
