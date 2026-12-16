import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/stripe-sandbox",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results/stripe-sandbox/artifacts",
  use: {
    baseURL: "http://localhost:3000",
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
