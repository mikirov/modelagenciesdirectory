import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { audit } from "@/lib/domain/audit";
import { requireEnv, siteUrl } from "@/lib/env";
import { mailText as t } from "@/lib/i18n/translate";
import { sendMail } from "@/lib/mail";

function createAuth() {
  const db = getDb();
  return betterAuth({
    appName: "MAD.",
    baseURL: siteUrl(),
    secret: requireEnv("BETTER_AUTH_SECRET"),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.users, session: schema.sessions, account: schema.accounts,
        verification: schema.verifications, twoFactor: schema.twoFactors, rateLimit: schema.authRateLimits,
      },
    }),
    session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24, freshAge: 60 * 15 },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendMail({ to: user.email, name: user.name, subject: t("reset.subject"), body: t("reset.body"), action: { label: t("reset.action"), url } });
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
      sendVerificationEmail: async ({ user, url }) => {
        await sendMail({ to: user.email, name: user.name, subject: t("verify.subject"), body: t("verify.body"), action: { label: t("verify.action"), url } });
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": { window: 300, max: 10 },
        "/sign-up/email": { window: 3600, max: 10 },
        "/request-password-reset": { window: 3600, max: 5 },
        "/send-verification-email": { window: 3600, max: 5 },
        "/two-factor/verify-totp": { window: 300, max: 8 },
        "/two-factor/verify-backup-code": { window: 3600, max: 8 },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-up/email" && ctx.body?.acceptTerms !== true) {
          throw new APIError("BAD_REQUEST", { code: "TERMS_REQUIRED", message: "Terms must be accepted" });
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            for (const slug of ["terms", "privacy"]) {
              const [policy] = await db.select({ version: schema.policyVersions.version }).from(schema.policyVersions)
                .where(and(eq(schema.policyVersions.slug, slug), eq(schema.policyVersions.status, "published")))
                .orderBy(desc(schema.policyVersions.version)).limit(1);
              await db.insert(schema.consentRecords).values({ userId: user.id, policySlug: slug, policyVersion: policy?.version ?? 0, granted: true });
            }
            await audit(db, { actorId: user.id, action: "account.create", entityType: "user", entityId: user.id });
          },
        },
        update: {
          after: async (user) => {
            // Better Auth also calls this for name changes, so check what was stored.
            const [row] = await db.select({ on: schema.users.twoFactorEnabled }).from(schema.users).where(eq(schema.users.id, user.id));
            await audit(db, { actorId: user.id, action: "account.update", entityType: "user", entityId: user.id, details: { twoFactor: row?.on === true } });
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [user] = await db.select({ suspendedAt: schema.users.suspendedAt }).from(schema.users).where(eq(schema.users.id, session.userId));
            if (user?.suspendedAt) throw new APIError("FORBIDDEN", { code: "SUSPENDED", message: "Account suspended" });
          },
        },
      },
    },
    advanced: {
      cookiePrefix: "mad",
      useSecureCookies: siteUrl().startsWith("https://"),
    },
    // Remembering a device would let staff skip the second step, so it lasts one second.
    plugins: [twoFactor({ issuer: "MAD.", trustDeviceMaxAge: 1 }), nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
let instance: Auth | null = null;
/** Created on first use so that building the site does not need secrets. */
export const getAuth = (): Auth => (instance ??= createAuth());
