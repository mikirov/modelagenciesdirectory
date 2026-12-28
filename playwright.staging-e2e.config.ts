import "./tests/staging/run-env";
import { defineConfig } from "@playwright/test";
import { BYPASS_STATE, STAGING_URL } from "./tests/staging/target";

/**
 * The shared browser tests, run against the deployed staging site and its database.
 * bun run test:staging   (VERCEL_BYPASS, DATABASE_URL, BETTER_AUTH_SECRET and STRIPE_SECRET_KEY come from .env.local or the environment)
 * Accounts a run creates start with "staging-e2e-<run>-" and are removed when it ends. CI logs are public, so they name tests only.
 */
export default defineConfig({
  testDir: "./tests",
  testMatch: ["e2e/**/*.spec.ts", "staging/**/*.spec.ts", "live/**/*.spec.ts"],
  testIgnore: ["e2e/billing.spec.ts", "e2e/exposure.spec.ts"],
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 2,
  reporter: process.env.CI ? [["./tests/staging/public-reporter.ts"]] : [["list"]],
  retries: process.env.CI ? 1 : 0,
  outputDir: "test-results/staging-e2e",
  globalSetup: "./tests/staging/global-setup.ts",
  globalTeardown: "./tests/staging/global-teardown.ts",
  use: {
    baseURL: STAGING_URL,
    storageState: BYPASS_STATE,
    headless: true,
    trace: "off",
    screenshot: process.env.CI ? "off" : "only-on-failure",
  },
});
