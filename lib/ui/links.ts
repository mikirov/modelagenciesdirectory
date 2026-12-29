const RESERVED = new Set(["p", "reel", "reels", "explore", "stories", "tv"]);

export function linkLabel(href: string) {
  const url = new URL(href);
  const host = url.hostname.replace(/^www\./, "");
  const handle = url.pathname.split("/")[1] ?? "";
  return host === "instagram.com" && /^[\w.]{1,30}$/.test(handle) && !RESERVED.has(handle) ? `@${handle}` : host;
}
