import { MODEL_ROLES, type MemberRole } from "@/lib/domain/constants";

export type FacetKey =
  | "search"
  | "country"
  | "city"
  | "kind"
  | "market"
  | "booking"
  | "state"
  | "reviewed"
  | "verifiedWork"
  | "workedWithMe"
  | "relationship"
  | "visibility"
  | "sort";

export interface FacetOption {
  value: string;
  label: string;
}

export interface FacetSpec {
  key: FacetKey;
  label: string;
  kind: "select" | "text" | "toggle";
  options?: FacetOption[];
  any?: boolean;
  value?: string;
  maxLength?: number;
  toggleValue?: string;
}

const AGENCY_FACET_KEYS: readonly FacetKey[] = ["search", "country", "city", "kind", "market", "booking", "state", "reviewed", "sort"];
const AGENCY_FACET_KEYS_FOR_MODEL: readonly FacetKey[] = ["search", "market", "booking", "country", "city", "kind", "state", "reviewed", "sort"];
const MODEL_FACET_KEYS: readonly FacetKey[] = ["search", "country", "city", "verifiedWork", "reviewed", "sort"];
const MODEL_FACET_KEYS_FOR_PHOTOGRAPHER: readonly FacetKey[] = ["search", "country", "city", "workedWithMe", "verifiedWork", "reviewed", "sort"];
const PHOTOGRAPHER_FACET_KEYS: readonly FacetKey[] = ["search", "country", "city", "relationship", "sort"];

const isModelRole = (role: MemberRole): boolean => MODEL_ROLES.includes(role);

const unionKeys = (roles: readonly MemberRole[], keysFor: (role: MemberRole) => readonly FacetKey[]): FacetKey[] =>
  [...new Set(roles.flatMap(keysFor))];

export const agencyFacetKeys = (roles: readonly MemberRole[]): FacetKey[] =>
  unionKeys(roles, (role) => (isModelRole(role) ? AGENCY_FACET_KEYS_FOR_MODEL : AGENCY_FACET_KEYS));

export const modelFacetKeys = (roles: readonly MemberRole[]): FacetKey[] =>
  unionKeys(roles, (role) => {
    if (isModelRole(role)) return [];
    return role === "photographer" ? MODEL_FACET_KEYS_FOR_PHOTOGRAPHER : MODEL_FACET_KEYS;
  });

export const photographerFacetKeys = (roles: readonly MemberRole[]): FacetKey[] =>
  unionKeys(roles, (role) => (isModelRole(role) ? [] : PHOTOGRAPHER_FACET_KEYS));

export function facetValue(values: object, key: FacetKey): string | undefined {
  const value = (values as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

export function activeFacets(values: object, keys: readonly FacetKey[], defaultSort?: string): boolean {
  return keys.some((key) => {
    if (key === "search") return false;
    const value = facetValue(values, key);
    if (value === undefined || value === "") return false;
    return key !== "sort" || value !== defaultSort;
  });
}

export function facetSpec(key: FacetKey, label: string, options?: FacetOption[], value?: string): FacetSpec {
  if (key === "search" || key === "city") {
    return { key, label, kind: "text", maxLength: key === "search" ? 100 : 80, value };
  }
  if (key === "reviewed" || key === "verifiedWork" || key === "workedWithMe") {
    return { key, label, kind: "toggle", toggleValue: "1", value };
  }
  if (key === "relationship") {
    return { key, label, kind: "toggle", toggleValue: "verified", value };
  }
  return { key, label, kind: "select", options, any: key !== "sort", value };
}
