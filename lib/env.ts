import "server-only";

/** The only addresses that may appear in search results. Staging and previews are never among them. */
const INDEXABLE_HOSTS = ["modelagenciesdirectory.com", "www.modelagenciesdirectory.com"];

/** Public address of the site, without a trailing slash. */
export function siteUrl(): string {
  const explicit = process.env.SITE_URL?.replace(/\/$/, "");
  if (explicit) return explicit;
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

/**
 * Search engines are invited only on the real domain. The staging address,
 * previews and the *.vercel.app address stay out of results, so they cannot
 * compete with it.
 */
export function isIndexable(): boolean {
  if (process.env.VERCEL && process.env.VERCEL_ENV !== "production") return false;
  return INDEXABLE_HOSTS.includes(new URL(siteUrl()).hostname);
}

/**
 * Before the database and sign-in secret are set, the public pages still work
 * and everything that needs an account says that it is not open yet.
 */
export const isConfigured = (): boolean => Boolean(process.env.DATABASE_URL && process.env.BETTER_AUTH_SECRET);

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}
