"use client";

import { useState } from "react";

export type Theme = "light" | "dark" | "system";

export function ThemeSwitch({
  initial,
  labels,
}: {
  initial: Theme;
  labels: { note: string; legend: string; light: string; dark: string; system: string };
}) {
  const [theme, setTheme] = useState<Theme>(initial);

  function choose(next: Theme) {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    document.cookie = `mad-theme=${next}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <label className="flex items-center gap-3 text-sm">
      <span className="text-soft">{labels.legend}</span>
      <select
        value={theme}
        onChange={(event) => choose(event.target.value as Theme)}
        className="control !w-auto !py-1.5 !text-base"
      >
        <option value="light">{labels.light}</option>
        <option value="dark">{labels.dark}</option>
        <option value="system">{labels.system}</option>
      </select>
      <span className="text-soft">{labels.note}</span>
    </label>
  );
}
