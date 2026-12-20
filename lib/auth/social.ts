import "server-only";
import { createPrivateKey, sign } from "node:crypto";

export const SOCIAL_PROVIDERS = ["google", "apple"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

const set = (...names: string[]) => names.every((name) => Boolean(process.env[name]));
const on = (name: string) => ["true", "1"].includes(process.env[name]?.trim().toLowerCase() ?? "");

/** The buttons to show. A provider without credentials is hidden, never shown as broken. */
export function enabledProviders(): SocialProvider[] {
  return SOCIAL_PROVIDERS.filter((provider) =>
    provider === "google"
      ? on("GOOGLE_SIGN_IN_ENABLED") && set("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET")
      : set("APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"));
}

/**
 * Apple accepts a signed token instead of a fixed secret, valid for at most six
 * months. Signing it here means nobody has to remember to replace it.
 */
export function appleClientSecret(now = Date.now()): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const issued = Math.floor(now / 1000);
  const body = `${part({ alg: "ES256", kid: process.env.APPLE_KEY_ID })}.${part({
    iss: process.env.APPLE_TEAM_ID, iat: issued, exp: issued + 150 * 86_400, aud: "https://appleid.apple.com", sub: process.env.APPLE_CLIENT_ID,
  })}`;
  // Hosting dashboards store the key on one line, with \n written out.
  const key = createPrivateKey(process.env.APPLE_PRIVATE_KEY!.replace(/\\n/g, "\n"));
  return `${body}.${sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

export function socialConfig() {
  const enabled = enabledProviders();
  // Without this, "Sign in" would quietly create an account before the terms were shown.
  const shared = { disableImplicitSignUp: true };
  return {
    ...(enabled.includes("google") ? {
      google: { ...shared, clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET!, prompt: "select_account" as const, mapProfileToUser: () => ({ image: undefined }) },
    } : {}),
    ...(enabled.includes("apple") ? {
      apple: { ...shared, clientId: process.env.APPLE_CLIENT_ID!, clientSecret: appleClientSecret() },
    } : {}),
  };
}

/** Routes that may start a session when two-factor sign-in is on. Ordinary members may also use social sign-in; staff may not. */
const TWO_FACTOR_SAFE = ["/sign-in/email", "/two-factor/", "/change-password", "/passkey/verify-authentication"];
const isSocial = (path: string | undefined): boolean => path === "/sign-in/social" || path?.startsWith("/callback/") === true;

export const sessionAllowed = (path: string | undefined, twoFactorEnabled: boolean, isStaff = false, hasPasskey = false): boolean => {
  if (!twoFactorEnabled) return true;
  if (TWO_FACTOR_SAFE.some((safe) => (safe.endsWith("/") ? path?.startsWith(safe) : path === safe))) return true;
  if (!isSocial(path)) return false;
  return !isStaff || hasPasskey;
};

const STRONG_SESSION_PATHS = ["/two-factor/verify-totp", "/two-factor/verify-backup-code", "/passkey/verify-authentication"];

export const createsStrongSession = (path: string | undefined): boolean => STRONG_SESSION_PATHS.includes(path ?? "");
