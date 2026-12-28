import { mkdirSync, writeFileSync } from "node:fs";
import postgres from "postgres";
import { databaseSsl } from "../../lib/db/ssl";
import { BYPASS_STATE, SETTINGS_BACKUP, STAGING_URL, stagingDatabaseUrl } from "./target";

const AUTH_PATHS = ["/sign-up/email", "/passkey/check", "/passkey/generate-authenticate-options", "/passkey/verify-authentication", "/get-session", "/sign-in/email", "/request-password-reset", "/two-factor/verify-totp", "/two-factor/verify-backup-code", "/two-factor/enable"];

/** Vercel trades the bypass secret for a cookie that only the staging host receives, so Stripe and Google never see it. */
export default async function globalSetup() {
  if (!process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_")) throw new Error("STRIPE_SECRET_KEY must be the sandbox key.");
  const bypass = process.env.VERCEL_BYPASS;
  if (!bypass) throw new Error("VERCEL_BYPASS must be set to the staging deployment-protection bypass secret.");
  const response = await fetch(`${STAGING_URL}/api/health`, { redirect: "manual", headers: { "x-vercel-protection-bypass": bypass, "x-vercel-set-bypass-cookie": "true" } });
  const cookie = response.headers.getSetCookie().find((line) => line.startsWith("_vercel_jwt="));
  if (!cookie) throw new Error(`Staging gave no bypass cookie (status ${response.status}). Check VERCEL_BYPASS.`);
  const value = cookie.slice("_vercel_jwt=".length).split(";")[0]!;
  mkdirSync("test-results", { recursive: true });
  writeFileSync(BYPASS_STATE, JSON.stringify({
    cookies: [{ name: "_vercel_jwt", value, domain: new URL(STAGING_URL).hostname, path: "/", expires: Math.floor(Date.now() / 1000) + 86_400, httpOnly: true, secure: true, sameSite: "Lax" }],
    origins: [],
  }));
  writeFileSync(SETTINGS_BACKUP, "{}");

  // Behind Vercel every test shares this machine's address, so the sign-up limit (10 an hour) would stop the run.
  // Only the sign-in and anonymous withdrawal counters are cleared, and only while the tests run.
  const sql = postgres(stagingDatabaseUrl(), { ...databaseSsl(stagingDatabaseUrl()), max: 1 });
  const relax = () => Promise.all([
    sql`delete from auth_rate_limits where split_part(key, '|', 2) = any(${AUTH_PATHS})`,
    sql`delete from rate_limits where key like 'POST /withdrawals %'`,
  ]).catch(() => undefined);
  await relax();
  const timer = setInterval(relax, 3_000);
  return async () => {
    clearInterval(timer);
    await sql.end();
  };
}
