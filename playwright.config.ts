import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const PORT = Number(process.env.E2E_PORT ?? 3200);
export const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? "postgres://mad:mad@localhost:5432/mad_e2e";
// Set when browsers are installed outside Playwright's own cache.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM;

/** Values that only the server may know. tests/e2e/exposure.spec.ts looks for them in everything a browser can load. */
export const SERVER_SECRETS = {
  DATABASE_URL: E2E_DATABASE_URL,
  BETTER_AUTH_SECRET: "browser-tests-only-secret-value-000000",
  FILE_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
  CRON_SECRET: "browser-tests-only-cron",
  STRIPE_SECRET_KEY: "sk_test_synthetic",
  STRIPE_WEBHOOK_SECRET: "whsec_synthetic",
};

/** Browser tests run against a production build: `bun run build && bun run test:e2e`. */
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 2,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    launchOptions: executablePath && existsSync(executablePath) ? { executablePath } : {},
  },
  webServer: {
    command: `bunx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    env: {
      ...SERVER_SECRETS,
      SITE_URL: `http://localhost:${PORT}`,
      STRIPE_STUB_PORT: "12998",
      SMTP_HOST: "",
      STRIPE_PRICE_FREELANCE_MODEL: "",
      STRIPE_PRICE_REPRESENTED_MODEL: "",
      STRIPE_PRICE_MOTHER_AGENCY: "",
      STRIPE_PRICE_PHOTOGRAPHER: "",
      STRIPE_PRICE_BRAND_CLIENT: "",
    },
  },
});
