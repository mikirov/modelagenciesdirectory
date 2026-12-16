import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import { OpForm } from "@/components/form/op-form";
import { SettingsTabs } from "@/components/site/settings-tabs";
import { ThemeSwitch, type Theme } from "@/components/site/theme-switch";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { timeZones } from "@/lib/domain/account";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("app.settings"))("title") };
}

export default async function SettingsPage() {
  const actor = await requireActor();
  const [s, t, site, jar] = await Promise.all([getTranslations("app.settings"), getTranslations("member.settings"), getTranslations("site.footer"), cookies()]);
  const theme = jar.get("mad-theme")?.value;
  return (
    <>
      <PageHeader title={s("title")} />
      <SettingsTabs current="profile" />
      <div className="max-w-4xl space-y-6">
        <Panel title={t("accountTitle")}>
          <OpForm
            action="/api/v1/account" method="PATCH" submitLabel={t("save")} success={t("saved")}
            fields={[
              { name: "name", label: t("name"), help: t("nameHelp"), required: true, maxLength: 120, autoComplete: "name", defaultValue: actor.name },
              { name: "timeZone", label: t("timeZone"), help: t("timeZoneHelp"), type: "select", required: true, defaultValue: actor.timeZone, options: timeZones(actor.timeZone).map((value) => ({ value, label: value.replaceAll("_", " ") })) },
            ]}
          />
        </Panel>
        <Panel title={t("emailTitle")}>
          <p className="break-all font-medium">{actor.email}</p>
          <p className="mt-2 max-w-[60ch] text-soft">{t("emailBody")}</p>
          <ButtonLink variant="secondary" className="mt-5" href="/app/support?topic=account&about=email">{t("emailAction")}</ButtonLink>
        </Panel>
        <Panel title={t("appearanceTitle")} intro={t("appearanceBody")}>
          <ThemeSwitch initial={theme === "dark" || theme === "system" ? (theme as Theme) : "light"} labels={{ note: site("themeNote"), legend: site("theme"), light: site("light"), dark: site("dark"), system: site("system") }} />
        </Panel>
      </div>
    </>
  );
}
