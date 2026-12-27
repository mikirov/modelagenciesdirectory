import { AsyncLocalStorage } from "node:async_hooks";
import { siteUrl } from "@/lib/env";

const COOKIE = "_vercel_jwt";
const PARAM = "_vercel_share";

interface Claims {
  bypass: string;
  aud?: string;
  exp?: number;
}

/** A request, or the headers of the current one in a server component. */
type WithHeaders = { headers: Pick<Headers, "get"> };

function cookieFrom(request: WithHeaders | undefined, name: string): string | null {
  const header = request?.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key !== name) continue;
    const value = rest.join("=");
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

function bypassClaims(token: string): Claims | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof claims.bypass !== "string" || claims.bypass.length === 0) return null;
    return {
      bypass: claims.bypass,
      aud: typeof claims.aud === "string" ? claims.aud : undefined,
      exp: typeof claims.exp === "number" ? claims.exp : undefined,
    };
  } catch {
    return null;
  }
}

const sameHost = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/** The visitor's own token, for work that later runs without them, such as a payment webhook. Never on the live site. */
export function shareTokenOf(request?: WithHeaders): string | undefined {
  if (process.env.VERCEL_ENV === "production") return undefined;
  const claims = bypassClaims(cookieFrom(request, COOKIE) ?? "");
  return claims && sameHost(claims.aud, new URL(siteUrl()).host) ? claims.bypass : undefined;
}

const lent = new AsyncLocalStorage<string | undefined>();
export const withShareToken = <T>(token: string | undefined, run: () => T): T => lent.run(token, run);

/**
 * Vercel deployment protection strips `_vercel_share` from the address and leaves
 * the bypass token in an HttpOnly cookie. Links we email must carry the token
 * again, or a browser without that cookie is stopped by Vercel's sign-in page.
 * This is for staging and previews only.
 */
export function withVercelShare(url: string, request?: WithHeaders): string {
  // The token opens the protected deployment to whoever holds the email. The live site must never hand it out.
  if (process.env.VERCEL_ENV === "production") return url;
  const token = lent.getStore();
  const claims: Claims | null = token ? { bypass: token, aud: new URL(siteUrl()).host } : bypassClaims(cookieFrom(request, COOKIE) ?? "");
  if (!claims) return url;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!sameHost(claims.aud, parsed.host)) return url;
  if (claims.exp !== undefined && claims.exp * 1000 <= Date.now()) return url;

  const callback = parsed.searchParams.get("callbackURL");
  if (callback) {
    const target = new URL(callback, parsed.origin);
    if (target.origin === parsed.origin) {
      target.searchParams.set(PARAM, claims.bypass);
      parsed.searchParams.set("callbackURL", callback.startsWith("/") ? `${target.pathname}${target.search}${target.hash}` : target.toString());
    }
  }
  parsed.searchParams.set(PARAM, claims.bypass);
  return parsed.toString();
}
