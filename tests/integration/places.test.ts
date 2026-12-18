import { afterEach, beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import sitemap from "../../app/sitemap";
import { schema } from "@/lib/db";
import { countryIndexable, findPlace, listedPlaces, placePath } from "@/lib/domain/places";
import { db, makeAgency, makeModel, makeUser, reset } from "./setup";

beforeEach(reset);

const saved = {
  SITE_URL: process.env.SITE_URL,
  VERCEL: process.env.VERCEL,
  VERCEL_ENV: process.env.VERCEL_ENV,
};
afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("places count listings and examples separately, and country indexability ignores cities", async () => {
  const add = (slug: string, city: string, values: object = {}) => db.insert(schema.agencyProfiles).values({ slug, name: slug, kind: "mother", country: "BR", city, listed: true, ...values });
  await add("one", "São Paulo");
  await add("two", "São Paulo");
  await add("three", "São Paulo");
  await add("example", "Rio de Janeiro", { synthetic: true });
  await add("hidden", "Recife", { listed: false });
  await add("four", "Madrid");
  await add("five", "Madrid");
  await add("six", "Barcelona", { synthetic: true });
  await db.update(schema.agencyProfiles).set({ country: "ES" }).where(eq(schema.agencyProfiles.slug, "four"));
  await db.update(schema.agencyProfiles).set({ country: "ES" }).where(eq(schema.agencyProfiles.slug, "five"));
  await db.update(schema.agencyProfiles).set({ country: "ES" }).where(eq(schema.agencyProfiles.slug, "six"));

  const places = await listedPlaces(db);
  expect(places.map((place) => place.slug)).toEqual(["brazil", "spain"]);
  const [brazil, spain] = places;
  expect(brazil).toMatchObject({ code: "BR", slug: "brazil", name: "Brazil", count: 4, indexed: 3 });
  expect(spain).toMatchObject({ code: "ES", slug: "spain", name: "Spain", count: 3, indexed: 2 });
  expect(placePath(brazil!)).toBe("/agencies/in/brazil");
  expect(countryIndexable(brazil!)).toBe(true);
  expect(countryIndexable(spain!)).toBe(false);

  const found = await findPlace(db, "brazil");
  expect(found).toEqual({ country: brazil!, name: "Brazil", path: "/agencies/in/brazil" });
  expect(await findPlace(db, "brazil", "sao-paulo")).toBeNull();
  expect(await findPlace(db, "nowhere")).toBeNull();
});

test("sitemap lists visible directory tabs and indexable country pages, not city or profile pages", async () => {
  process.env.SITE_URL = "https://modelagenciesdirectory.com";
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;

  for (const [index, city] of ["São Paulo", "São Paulo", "São Paulo"].entries()) {
    const agency = await makeAgency("mother");
    await db.update(schema.agencyProfiles).set({ slug: `sample-br-${index}`, name: `Sample BR ${index}`, country: "BR", city, synthetic: false }).where(eq(schema.agencyProfiles.id, agency.id));
  }
  const smallCountry = await makeAgency("mother");
  await db.update(schema.agencyProfiles).set({ slug: "sample-es", name: "Sample ES", country: "ES", city: "Madrid", synthetic: false }).where(eq(schema.agencyProfiles.id, smallCountry.id));

  const modelOwner = await makeUser({ roles: ["represented_model"] });
  await makeModel(modelOwner, "1990-01-01");
  const photographerOwner = await makeUser({ roles: ["photographer"] });
  await db.insert(schema.photographerProfiles).values({ userId: photographerOwner, professionalName: "Sample Photographer", country: "PT", city: "Lisbon", portfolioUrl: "https://example.test", visibility: "members" });
  const brandOwner = await makeUser({ roles: ["brand_client"] });
  await db.insert(schema.brandClientProfiles).values({ userId: brandOwner, companyName: "Sample Brand", country: "DE", website: "https://example.test", representativeName: "Sample Representative", position: "Director" });

  const urls = (await sitemap()).map((entry) => entry.url);
  for (const path of ["/", "/agencies", "/models", "/photographers", "/brands", "/agencies/in/brazil", "/guides/how-to-check-a-modelling-agency"]) {
    expect(urls).toContain(`https://modelagenciesdirectory.com${path}`);
  }
  expect(urls).not.toContain("https://modelagenciesdirectory.com/agencies/in/spain");
  expect(urls.some((url) => url.includes("/sao-paulo"))).toBe(false);
  expect(urls.some((url) => url.includes("/sample-br-") || url.includes("/sample-es") || url.includes("/sample-agency-"))).toBe(false);
});
