import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, freshSessionMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { bearer, twoFactor } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";
import { and, eq, isNull, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { audit } from "@/lib/domain/audit";
import { acceptPolicies } from "@/lib/domain/consents";
import { requireEnv, siteUrl } from "@/lib/env";
import { mailText as t } from "@/lib/i18n/translate";
import { sendMail } from "@/lib/mail";
import { isBreachedPassword } from "./breached";
import { readReplacedSignUp, removeMistypedSignUp } from "./mistyped";
import { LAST_PASSKEY_ERROR, removingLastPasskeyNeedsTotp } from "./passkey";
import { createsStrongSession, sessionAllowed, socialConfig } from "./social";
import { withVercelShare } from "./vercel-share";

/** We only need to know who someone is, so nothing that opens their Google or Apple account is kept. */
const withoutTokens = async () => ({ data: { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null } });

const NEW_PASSWORD_PATHS = ["/reset-password", "/change-password"];

function passkeyPlugin() {
  const plugin = passkey({ rpName: "MAD.", rpID: new URL(siteUrl()).hostname, registration: { requireSession: true } });
  // Passkeys can be managed from any signed-in session, so registration does not require a fresh session.
  for (const endpoint of [plugin.endpoints.generatePasskeyRegistrationOptions, plugin.endpoints.verifyPasskeyRegistration]) {
    const options = endpoint.options as unknown as { use?: unknown[] };
    options.use = options.use?.filter((middleware) => middleware !== freshSessionMiddleware);
  }
  return plugin;
}

export function createAuth() {
  const db = getDb();
  return betterAuth({
    appName: "MAD.",
    baseURL: siteUrl(),
    secret: requireEnv("BETTER_AUTH_SECRET"),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.users, session: schema.sessions, account: schema.accounts,
        verification: schema.verifications, twoFactor: schema.twoFactors, rateLimit: schema.authRateLimits, passkey: schema.passkeys,
      },
    }),
    socialProviders: socialConfig(),
    // Apple returns people with a form sent from its own site.
    trustedOrigins: ["https://appleid.apple.com"],
    onAPIError: { errorURL: `${siteUrl()}/sign-in` },
    session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24, freshAge: 60 * 15 },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }, request) => {
        await sendMail({ to: user.email, name: user.name, subject: t("reset.subject"), body: t("reset.body"), action: { label: t("reset.action"), url: withVercelShare(url, request) } });
      },
      onPasswordReset: async ({ user }) => {
        await audit(db, { actorId: user.id, action: "account.password_reset", entityType: "user", entityId: user.id });
        await sendMail({ to: user.email, name: user.name, subject: t("passwordChanged.subject"), body: t("passwordChanged.body"), action: { label: t("passwordChanged.action"), url: `${siteUrl()}/app/settings/security` } });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 3600,
      sendVerificationEmail: async ({ user, url }, request) => {
        await sendMail({ to: user.email, name: user.name, subject: t("verify.subject"), body: t("verify.body"), action: { label: t("verify.action"), url: withVercelShare(url, request) } });
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 300, max: 10 },
        "/sign-in/social": { window: 300, max: 20 },
        "/sign-up/email": { window: 3600, max: 10 },
        "/request-password-reset": { window: 3600, max: 5 },
        "/send-verification-email": { window: 3600, max: 5 },
        "/two-factor/verify-totp": { window: 300, max: 8 },
        "/two-factor/verify-backup-code": { window: 3600, max: 8 },
        "/passkey/verify-authentication": { window: 300, max: 20 },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const creates = ctx.path === "/sign-up/email" || (ctx.path === "/sign-in/social" && ctx.body?.requestSignUp === true);
        if (creates && ctx.body?.acceptTerms !== true) {
          throw new APIError("BAD_REQUEST", { code: "TERMS_REQUIRED", message: "Terms must be accepted" });
        }
        if (ctx.path === "/sign-up/email" && ctx.body?.website) {
          throw new APIError("BAD_REQUEST", { code: "SIGN_UP_REFUSED", message: "Sign-up refused" });
        }
        const chosen = ctx.path === "/sign-up/email" ? ctx.body?.password : NEW_PASSWORD_PATHS.includes(ctx.path) ? ctx.body?.newPassword : undefined;
        if (typeof chosen === "string" && await isBreachedPassword(chosen)) {
          throw new APIError("BAD_REQUEST", { code: "PASSWORD_COMPROMISED", message: "This password has appeared in a data breach" });
        }
        const replaced = ctx.path === "/sign-up/email" ? readReplacedSignUp(ctx.body?.replaces) : null;
        if (replaced) await removeMistypedSignUp(db, replaced, ctx.context.password);
        if (ctx.path === "/passkey/delete-passkey") {
          const session = await getSessionFromCtx(ctx);
          const id = ctx.body?.id;
          if (session?.user && typeof id === "string" && await removingLastPasskeyNeedsTotp(db, session.user.id, id)) {
            throw new APIError("BAD_REQUEST", { code: LAST_PASSKEY_ERROR, message: "Turn on two-factor sign-in before removing your last passkey" });
          }
        }
      }),
      // Entering the code again on a running session does not start a new one, so the time of the second step is renewed here.
      after: createAuthMiddleware(async (ctx) => {
        if (!ctx.path.startsWith("/two-factor/verify-") || ctx.context.returned instanceof APIError) return;
        const current = await getSessionFromCtx(ctx);
        if (current) await db.update(schema.sessions).set({ secondFactorVerifiedAt: new Date() }).where(eq(schema.sessions.id, current.session.id));
      }),
    },
    databaseHooks: {
      account: { create: { before: withoutTokens }, update: { before: withoutTokens } },
      user: {
        create: {
          after: async (user) => {
            await acceptPolicies(db, user.id);
            await audit(db, { actorId: user.id, action: "account.create", entityType: "user", entityId: user.id });
          },
        },
        update: {
          after: async (user, ctx) => {
            // Better Auth also calls this for name changes, so check what was stored.
            const [row] = await db.select({ on: schema.users.twoFactorEnabled }).from(schema.users).where(eq(schema.users.id, user.id));
            // This route changes the account only when the second step is first turned on.
            // Devices that signed in without it are signed out; this one gets a new session next.
            if (row?.on && ctx?.path === "/two-factor/verify-totp") await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
            await audit(db, { actorId: user.id, action: "account.update", entityType: "user", entityId: user.id, details: { twoFactor: row?.on === true } });
          },
        },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            const [[user], [staff], [passkey]] = await Promise.all([
              db.select({ suspendedAt: schema.users.suspendedAt, twoFactor: schema.users.twoFactorEnabled }).from(schema.users).where(eq(schema.users.id, session.userId)),
              db.select({ role: schema.staffRoles.role }).from(schema.staffRoles).where(eq(schema.staffRoles.userId, session.userId)).limit(1),
              db.select({ id: schema.passkeys.id }).from(schema.passkeys).where(eq(schema.passkeys.userId, session.userId)).limit(1),
            ]);
            if (user?.suspendedAt) throw new APIError("FORBIDDEN", { code: "SUSPENDED", message: "Account suspended" });
            if (!sessionAllowed(ctx?.path, user?.twoFactor === true, Boolean(staff), Boolean(passkey))) {
              throw new APIError("FORBIDDEN", { code: "TWO_FACTOR_REQUIRED", message: "Use your password and code, or sign in with a passkey" });
            }
          },
          after: async (session, ctx) => {
            if (!createsStrongSession(ctx?.path)) return;
            await db.update(schema.sessions).set({ secondFactorVerifiedAt: new Date() }).where(eq(schema.sessions.id, session.id));
            const [staff] = await db.select({ role: schema.staffRoles.role }).from(schema.staffRoles).where(eq(schema.staffRoles.userId, session.userId)).limit(1);
            if (staff) await db.delete(schema.sessions).where(and(eq(schema.sessions.userId, session.userId), ne(schema.sessions.id, session.id), isNull(schema.sessions.secondFactorVerifiedAt)));
          },
        },
      },
    },
    advanced: {
      cookiePrefix: "mad",
      useSecureCookies: siteUrl().startsWith("https://"),
    },
    // Remembering a device would let staff skip the second step, so it lasts one second.
    plugins: [twoFactor({ issuer: "MAD.", trustDeviceMaxAge: 1 }), passkeyPlugin(), bearer({ requireSignature: true }), nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
let instance: Auth | null = null;
/** Created on first use so that building the site does not need secrets. */
export const getAuth = (): Auth => (instance ??= createAuth());
