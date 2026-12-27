export const NATIVE_CLIENT_HEADER = "x-mad-client";
const NATIVE_CLIENTS = new Set(["ios", "android"]);
const TOKEN_HEADER = "set-auth-token";

/** Browsers add sec-fetch-site themselves and page scripts cannot remove it. */
const isNativeClient = (request: Request): boolean =>
  NATIVE_CLIENTS.has(request.headers.get(NATIVE_CLIENT_HEADER) ?? "") && !request.headers.has("sec-fetch-site");

/** On the website the session stays in an HttpOnly cookie, so scripts must never receive the token. */
export function withTokenForNativeOnly(request: Request, response: Response): Response {
  if (!response.headers.has(TOKEN_HEADER) || isNativeClient(request)) return response;
  const headers = new Headers(response.headers);
  headers.delete(TOKEN_HEADER);
  headers.delete("access-control-expose-headers");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Without a cookie nothing is sent automatically, so another site cannot act for the person. */
export const usesOnlyBearer = (request: Request): boolean =>
  /^bearer \S/i.test(request.headers.get("authorization") ?? "") && !request.headers.has("cookie");
