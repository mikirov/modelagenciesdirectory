import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/stripe-staging",
  timeout: 240_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results/stripe-staging/artifacts",
  use: {
    baseURL: process.env.STAGING_URL ?? "https://staging.modelagenciesdirectory.com",
    headless: true,
    trace: "off",
    screenshot: "only-on-failure",
  },
});
