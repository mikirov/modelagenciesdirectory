import { afterEach, expect, test } from "bun:test";
import robots from "../../app/robots";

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

test("the public apply pages are allowed while the member app stays disallowed", () => {
  process.env.SITE_URL = "https://modelagenciesdirectory.com";
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  const result = robots();
  const rules = result.rules as { allow: string[]; disallow: string[] };
  const blocks = (path: string) => rules.disallow.some((prefix) => path.startsWith(prefix));
  expect(blocks("/apply")).toBe(false);
  expect(blocks("/apply/freelance_model")).toBe(false);
  expect(blocks("/app/apply")).toBe(true);
  expect(rules.allow).toContain("/apply");
  expect(result.sitemap).toBe("https://modelagenciesdirectory.com/sitemap.xml");
});
