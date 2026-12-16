import type { operations } from "./registry";

/**
 * Every request and response by address, taken from the operations themselves:
 *
 *   ApiResponse<"GET /agencies">
 *   ApiRequest<"POST /support">
 *
 * Types only, so nothing from the server reaches the browser through this file.
 */
type Known = (typeof operations)[number];
type Key<T> = T extends { method: infer M extends string; path: infer P extends string } ? `${M} ${P}` : never;
type Find<K, T = Known> = T extends unknown ? (Key<T> extends K ? T : never) : never;
type Types<K> = Find<K> extends { types?: infer T } ? NonNullable<T> : never;

export type ApiRoute = Key<Known>;
export type ApiRequest<K extends ApiRoute> = Types<K> extends { request: infer R } ? R : never;
export type ApiResponse<K extends ApiRoute> = Types<K> extends { response: infer R } ? R : never;
