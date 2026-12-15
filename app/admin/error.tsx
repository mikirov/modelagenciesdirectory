"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("ui.error");
  return (
    <div className="max-w-3xl">
      <h1 className="display text-[2.5rem]">{t("title")}</h1>
      <p className="mt-5 text-base text-soft">{t("body")}</p>
      {error.digest ? <p className="figures mt-3 text-sm text-soft">{t("reference", { digest: error.digest })}</p> : null}
      <Button className="mt-8" onClick={reset}>{t("retry")}</Button>
    </div>
  );
}
