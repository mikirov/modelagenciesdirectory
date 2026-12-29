import { readFileSync } from "node:fs";
import { config } from "dotenv";

/** Set by playwright.staging-e2e.config.ts: the shared browser tests then run against the deployed staging site. */
export const onStaging = process.env.STAGING_E2E === "1";
export const STAGING_URL = process.env.STAGING_URL ?? "https://staging.modelagenciesdirectory.com";
/** Every account these tests create on staging starts with this, so scripts/staging-cleanup.ts can find them. */
export const STAGING_PREFIX = "staging-e2e-";
export const runPrefix = () => (process.env.STAGING_RUN ? `${STAGING_PREFIX}${process.env.STAGING_RUN}-` : STAGING_PREFIX);
export const BYPASS_STATE = `test-results/.staging-bypass-${process.env.STAGING_RUN ?? "local"}.json`;
export const SETTINGS_BACKUP = "test-results/.staging-settings.json";

export function stagingDatabaseUrl(): string {
  config({ path: ".env.local", quiet: true });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL (the staging database) is not set in .env.local.");
  return url;
}

export const readJson = <T>(path: string, fallback: T): T => {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
};
