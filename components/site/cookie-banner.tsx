"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CookieBanner({
  labels,
}: {
  labels: { title: string; body: string; policy: string; dismiss: string };
}) {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;

  function dismiss() {
    document.cookie = "mad-cookie-banner=dismissed; path=/; max-age=31536000; samesite=lax";
    setVisible(false);
  }

  return (
    <section aria-label={labels.title} className="border-b border-line bg-sunken">
      <div className="mx-auto flex max-w-[84rem] flex-col gap-3 px-5 py-4 text-sm md:flex-row md:items-center md:justify-between md:gap-8 md:px-10">
        <div className="max-w-[68ch]">
          <p className="font-semibold">{labels.title}</p>
          <p className="mt-1 text-soft">{labels.body}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2">
          <Link className="link" href="/legal/cookies">{labels.policy}</Link>
          <Button type="button" variant="secondary" className="!min-h-10 !py-1.5" onClick={dismiss}>{labels.dismiss}</Button>
        </div>
      </div>
    </section>
  );
}
