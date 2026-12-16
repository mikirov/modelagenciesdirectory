import { defineConfig } from "@playwright/test";
import { config } from "dotenv";
import { BYPASS_STATE, STAGING_URL } from "./tests/staging/target";

config({ path: ".env.local", quiet: true });
process.env.STAGING_E2E = "1";

/**
 * The shared browser tests, run against the deployed staging site and its database.
 * bunx playwright test -c playwright.staging-e2e.config.ts   (VERCEL_BYPASS comes from .env.local or the environment)
 * Accounts it creates start with "staging-e2e-": list them with bun run scripts/staging-cleanup.ts.
 */
export default defineConfig({
  testDir: "./tests",
  testMatch: ["e2e/**/*.spec.ts", "staging/**/*.spec.ts"],
  testIgnore: ["e2e/billing.spec.ts", "e2e/exposure.spec.ts"],
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 2,
  reporter: [["list"]],
  outputDir: "test-results/staging-e2e",
  globalSetup: "./tests/staging/global-setup.ts",
  globalTeardown: "./tests/staging/global-teardown.ts",
  use: {
    baseURL: STAGING_URL,
    storageState: BYPASS_STATE,
    headless: true,
    trace: "off",
    screenshot: "only-on-failure",
  },
});
