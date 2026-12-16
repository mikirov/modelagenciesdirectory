import type { ApiError } from "./types";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

/** Calls the versioned API and always resolves, so forms can show a clear retry state. */
/** Names the operation and gets its exact answer type: callApi<ApiResponse<"POST /files">>(…). */
export async function callApi<T>(
  url: string,
  init: { method?: string; body?: unknown; form?: FormData; offline: string; unexpected: string },
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method ?? "POST",
      headers: init.form ? undefined : { "content-type": "application/json" },
      body: init.form ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
      credentials: "same-origin",
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    return { ok: false, error: { code: "offline", message: init.offline } };
  }
  const payload = (await response.json().catch(() => null)) as
    | { data?: T; error?: ApiError }
    | null;
  if (response.ok && payload) return { ok: true, data: (payload.data ?? {}) as T };
  return {
    ok: false,
    error: payload?.error ?? { code: "unexpected", message: init.unexpected },
  };
}
