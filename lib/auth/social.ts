import "server-only";
import { createPrivateKey, sign } from "node:crypto";

export const SOCIAL_PROVIDERS = ["google", "apple"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

const set = (...names: string[]) => names.every((name) => Boolean(process.env[name]));

/** The buttons to show. A provider without credentials is hidden, never shown as broken. */
export function enabledProviders(): SocialProvider[] {
  return SOCIAL_PROVIDERS.filter((provider) =>
    provider === "google" ? set("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET") : set("APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"));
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

/** The routes that may start a session for someone with two-factor sign-in on. */
const TWO_FACTOR_SAFE = ["/sign-in/email", "/two-factor/", "/change-password"];

/**
 * The sign-in library asks for the second step only after a password. Every other
 * way in (Google, Apple, a confirmation link) would skip it, so it is refused.
 */
export const sessionAllowed = (path: string | undefined, twoFactorEnabled: boolean): boolean =>
  !twoFactorEnabled || TWO_FACTOR_SAFE.some((safe) => (safe.endsWith("/") ? path?.startsWith(safe) : path === safe));
