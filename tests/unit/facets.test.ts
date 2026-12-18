import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { MODEL_ROLES } from "@/lib/domain/constants";
import { activeFacets, agencyFacetKeys, facetSpec, facetValue, modelFacetKeys, photographerFacetKeys } from "@/lib/ui/facets";
import { readFilter } from "@/lib/ui/filter";

const model = "represented_model" as const;
const agency = "mother_agency" as const;
const photographer = "photographer" as const;
const brand = "brand_client" as const;

describe("facet keys by viewer role", () => {
  test("a model sees market and booking first on the agency list", () => {
    expect(agencyFacetKeys([model])).toEqual(["search", "market", "booking", "country", "city", "kind", "state", "reviewed", "sort"]);
  });
  test("an agency sees the standard agency list", () => {
    expect(agencyFacetKeys([agency])).toEqual(["search", "country", "city", "kind", "market", "booking", "state", "reviewed", "sort"]);
  });
  test("model roles get usable model and photographer facets", () => {
    for (const role of MODEL_ROLES) {
      expect(modelFacetKeys([role])).toContain("country");
      expect(photographerFacetKeys([role])).toContain("country");
    }
    expect(modelFacetKeys(["photographer"])).toContain("workedWithMe");
  });
  test("only a photographer gets worked with me on the models list", () => {
    expect(modelFacetKeys([photographer])).toEqual(["search", "country", "city", "workedWithMe", "verifiedWork", "reviewed", "sort"]);
    expect(modelFacetKeys([agency])).not.toContain("workedWithMe");
    expect(modelFacetKeys([brand])).not.toContain("workedWithMe");
  });
  test("a model role anywhere puts market and booking first on the agency list", () => {
    expect(agencyFacetKeys([agency, model])).toEqual(["search", "market", "booking", "country", "city", "kind", "state", "reviewed", "sort"]);
  });
  test("multi-role panels are a deduped union in first-seen order", () => {
    expect(agencyFacetKeys([model, agency])).toEqual(["search", "market", "booking", "country", "city", "kind", "state", "reviewed", "sort"]);
    expect(modelFacetKeys([photographer, agency])).toEqual(["search", "country", "city", "workedWithMe", "verifiedWork", "reviewed", "sort"]);
  });
});

describe("active facets", () => {
  test("search and the default sort do not count", () => {
    expect(activeFacets({ q: "x" }, ["search", "country"], "name")).toBe(false);
    expect(activeFacets({ sort: "name" }, ["search", "sort"], "name")).toBe(false);
  });
  test("any other value counts", () => {
    expect(activeFacets({ country: "FR" }, ["search", "country"], "name")).toBe(true);
    expect(activeFacets({ sort: "newest" }, ["search", "sort"], "name")).toBe(true);
  });
});

describe("facet specs", () => {
  test("control kinds are chosen by key", () => {
    expect(facetSpec("country", "Country")).toMatchObject({ kind: "select", any: true });
    expect(facetSpec("city", "City")).toMatchObject({ kind: "text", maxLength: 80 });
    expect(facetSpec("verifiedWork", "Verified work")).toMatchObject({ kind: "toggle", toggleValue: "1" });
    expect(facetSpec("relationship", "Has a verified relationship")).toMatchObject({ kind: "toggle", toggleValue: "verified" });
    expect(facetSpec("sort", "Sort by", [{ value: "name", label: "Name" }])).toMatchObject({ kind: "select", any: false });
  });
  test("facetValue reads a filter object without widening its type", () => {
    expect(facetValue({ country: "FR" }, "country")).toBe("FR");
    expect(facetValue({}, "city")).toBeUndefined();
  });
});

const schema = z.object({
  country: z.string().length(2).optional(),
  sort: z.enum(["name", "newest"]).default("name"),
  page: z.coerce.number().int().min(1).default(1),
});

describe("readFilter", () => {
  test("drops unusable values one by one", () => {
    expect(readFilter(schema, { country: "FRA", sort: "nope", page: "2" })).toEqual({ sort: "name", page: 2 });
  });
  test("keeps valid values and applies defaults", () => {
    expect(readFilter(schema, { country: "FR", sort: "newest", page: "3" })).toEqual({ country: "FR", sort: "newest", page: 3 });
  });
});
