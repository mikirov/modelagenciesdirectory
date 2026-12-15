/** Only paths on this site, so a crafted link cannot send someone elsewhere after sign-in. */
export function safeNext(value: string | string[] | undefined, fallback = "/app"): string {
  if (typeof value !== "string" || !value.startsWith("/") || /^\/[/\\]/.test(value) || /[\u0000-\u001f\\]/.test(value)) return fallback;
  return value;
}
