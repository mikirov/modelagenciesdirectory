"use client";

import { useState } from "react";
import { Button, type ButtonVariant } from "./button";

export function CopyButton({ value, label, copiedLabel, failedLabel, ariaLabel, variant = "secondary" }: {
  value: string; label: string; copiedLabel: string; failedLabel: string; ariaLabel?: string; variant?: ButtonVariant;
}) {
  const [outcome, setOutcome] = useState<"copied" | "failed" | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setOutcome("copied");
    } catch {
      setOutcome("failed");
    }
  }

  return (
    <span className="inline-flex items-center gap-3">
      <Button type="button" variant={variant} aria-label={ariaLabel} onClick={() => void copy()}>{label}</Button>
      <span role="status" className={`text-sm font-medium ${outcome === "failed" ? "text-negative" : "text-positive"}`}>
        {outcome === "copied" ? copiedLabel : outcome === "failed" ? failedLabel : null}
      </span>
    </span>
  );
}
