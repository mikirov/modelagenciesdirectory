import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

/**
 * Runs the transactional flow against a disposable clone of staging.
 * It refuses any database whose name does not contain "test" or "e2e", so a
 * shared staging database can never be written to by these tests.
 *
 * STAGING_FLOW_DATABASE_URL=postgres://.../staging_clone_e2e bun run build
 * bun run test:staging-flow
 */
const PORT = Number(process.env.STAGING_FLOW_PORT ?? 3201);
const databaseUrl = process.env.STAGING_FLOW_DATABASE_URL;
if (!databaseUrl) throw new Error("STAGING_FLOW_DATABASE_URL is not set. Point it at a disposable clone of staging, never the shared database.");
const database = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ""));
if (!/(test|e2e)/i.test(database)) {
  throw new Error(`Refusing to run: the database "${database}" is not marked as a test database. Restore the clone into a database whose name contains "test" or "e2e".`);
}
const executablePath = process.env.PLAYWRIGHT_CHROMIUM;

export default defineConfig({
  testDir: "./tests/staging-flow",
  timeout: 240_000,
  expect: { timeout: 15_000 },
  workers: 1,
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
      DATABASE_URL: databaseUrl,
      BETTER_AUTH_SECRET: "staging-flow-tests-only-secret-value-000",
      FILE_ENCRYPTION_KEY: Buffer.alloc(32, 11).toString("base64"),
      CRON_SECRET: "staging-flow-tests-only-cron",
      STRIPE_SECRET_KEY: "sk_test_synthetic",
      STRIPE_WEBHOOK_SECRET: "whsec_synthetic",
      SITE_URL: `http://localhost:${PORT}`,
      SMTP_HOST: "",
    },
  },
});
