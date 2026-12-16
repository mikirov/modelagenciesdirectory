export type Query = Record<string, string | string[] | undefined>;

export const one = (query: Query, key: string): string | undefined => {
  const value = query[key];
  return typeof value === "string" && value !== "" ? value : undefined;
};
export const pageOf = (query: Query): number => Math.min(10_000, Math.max(1, Number.parseInt(one(query, "page") ?? "1", 10) || 1));
export const oneOf = <T extends string>(query: Query, key: string, allowed: readonly T[]): T | undefined => {
  const value = one(query, key);
  return allowed.includes(value as T) ? (value as T) : undefined;
};

/** The same address with some filters changed. Empty values are dropped. */
export function withQuery(path: string, query: Query, changes: Record<string, string | number | undefined>): string {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...query, ...changes })) {
    for (const item of Array.isArray(value) ? value : [value]) if (item !== undefined && item !== "") next.append(key, String(item));
  }
  const text = next.toString();
  return text ? `${path}?${text}` : path;
}

/** Ids in an address are typed by anyone. A malformed one is a missing page, not a fault. */
export const isUuid = (value: string): boolean => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
