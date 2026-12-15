import { beforeEach, expect, test } from "bun:test";
import { schema } from "@/lib/db";
import { indexedAgencies, listedPlaces, placePath } from "@/lib/domain/places";
import { agencyFilterSchema, searchAgencies } from "@/lib/domain/agencies";
import { defaultSettings } from "@/lib/domain/settings";
import { db, reset } from "./setup";

beforeEach(reset);

test("place pages group spellings, skip hidden listings and keep examples out of search engines", async () => {
  const add = (slug: string, city: string, values: object = {}) => db.insert(schema.agencyProfiles).values({ slug, name: slug, kind: "local", country: "BR", city, listed: true, ...values });
  await add("one", "São Paulo");
  await add("two", "Sao Paulo");
  await add("three", "Rio de Janeiro", { synthetic: true });
  await add("four", "Recife", { listed: false });
  const [brazil, ...rest] = await listedPlaces(db);
  expect(rest).toHaveLength(0);
  expect(brazil).toMatchObject({ slug: "brazil", name: "Brazil", count: 3, indexed: 2 });
  expect(brazil!.cities.map((city) => [city.slug, city.count, city.indexed])).toEqual([["rio-de-janeiro", 1, 0], ["sao-paulo", 2, 2]]);
  expect(placePath(brazil!, brazil!.cities[1])).toBe("/agencies/in/brazil/sao-paulo");
  const found = await searchAgencies(db, agencyFilterSchema.parse({ country: "BR" }), defaultSettings(), { cityNames: brazil!.cities[1]!.spellings });
  expect(found.rows.map((row) => row.slug)).toEqual(["one", "two"]);
  expect((await indexedAgencies(db)).map((row) => row.slug)).toEqual(["one", "two"]);
});
