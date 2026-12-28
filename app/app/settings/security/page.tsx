import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { AuthForm } from "@/components/auth/auth-form";
import { PasskeyPanel } from "@/components/auth/passkey-panel";
import { SessionActions, TwoFactorPanel } from "@/components/auth/security-panels";
import { SettingsTabs } from "@/components/site/settings-tabs";
import { ButtonLink } from "@/components/ui/button";
import { Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { safeNext } from "@/lib/auth/next-path";
import { getAuth } from "@/lib/auth/server";
import { requireActor } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { dateFormat } from "@/lib/i18n/format";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("app.settings"))("securityTitle") };
}

/** "Chrome on macOS" is enough to recognise a device. */
function describeDevice(agent: string | null): string | null {
  if (!agent) return null;
  const browser = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : null;
  const system = /iPhone|iPad/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" : /Mac OS/.test(agent) ? "macOS" : /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : null;
  return [browser, system].filter(Boolean).join(", ") || null;
}

export default async function SecurityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requireActor();
  const query = await searchParams;
  const required = Boolean(query.required) && actor.staffRoles.length > 0 && !actor.secondFactorVerified;
  const next = required ? safeNext(query.next, "/admin") : undefined;
  const [t, s, format, current] = await Promise.all([
    getTranslations("auth"), getTranslations("app.settings"), dateFormat(actor),
    getAuth().api.getSession({ headers: await headers() }),
  ]);
  const sessions = await getDb().select().from(schema.sessions).where(eq(schema.sessions.userId, actor.userId)).orderBy(desc(schema.sessions.createdAt)).limit(20);
  const methods = (await getDb().select({ id: schema.accounts.providerId }).from(schema.accounts).where(eq(schema.accounts.userId, actor.userId))).map((row) => row.id);
  const hasPassword = methods.includes("credential");
  const providers = methods.filter((id) => id !== "credential").map((id) => (id === "google" ? "Google" : "Apple")).join(" / ");
  return (
    <>
      <PageHeader title={s("title")} />
      <SettingsTabs current="security" />
      <div className="space-y-6">
        {required ? <Notice tone="caution" title={s("required")} /> : null}
        <Panel
          title={<span className="flex flex-wrap items-center gap-3">{t("security.passkeysTitle")}<span className="rounded-full bg-ink px-2.5 py-0.5 text-[0.6875rem] font-semibold tracking-[0.12em] text-on-ink">{t("security.recommended")}</span></span>}
          intro={t("security.passkeysIntro")}
          className="ring-2 ring-gold"
        >
          <PasskeyPanel isStaff={actor.staffRoles.length > 0} twoFactorEnabled={actor.twoFactorEnabled} next={next} />
        </Panel>
        <Panel title={t("security.twoFactorTitle")} intro={t("security.twoFactorIntro")}>{hasPassword ? <TwoFactorPanel enabled={actor.twoFactorEnabled} next={next} /> : <p className="text-soft">{t("social.needsPassword")}</p>}</Panel>
        <Panel title={t("security.passwordTitle")}>
          {hasPassword ? <div className="max-w-md">
            <AuthForm
              endpoint="/change-password" submitLabel={t("security.changePassword")} extra={{ revokeOtherSessions: true }}
              done={{ title: t("security.passwordChanged"), body: "" }}
              fields={[
                { name: "currentPassword", label: t("currentPassword"), type: "password", autoComplete: "current-password", required: true },
                { name: "newPassword", label: t("newPassword"), help: t("passwordHelp"), type: "password", autoComplete: "new-password", required: true },
              ]}
            />
          </div> : (
            <Notice title={t("social.noPasswordTitle", { providers })} actions={<ButtonLink variant="secondary" href="/forgot-password">{t("social.addPassword")}</ButtonLink>}>{t("social.noPasswordBody")}</Notice>
          )}
        </Panel>
        <Panel title={t("security.sessionsTitle")} intro={t("security.sessionsBody")}>
          <ul className="mb-6 divide-y divide-line border-y border-line">
            {sessions.map((session) => (
              <li key={session.id} className="flex flex-wrap justify-between gap-3 py-3">
                <span>{s("device", { device: describeDevice(session.userAgent) ?? t("security.unknownDevice"), date: format.dateTime(session.createdAt) })}</span>
                {session.id === current?.session.id ? <span className="font-medium">{s("current")}</span> : null}
              </li>
            ))}
          </ul>
          <SessionActions />
        </Panel>
      </div>
    </>
  );
}
