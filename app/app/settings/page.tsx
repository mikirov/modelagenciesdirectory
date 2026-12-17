import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import { OpForm } from "@/components/form/op-form";
import { SettingsTabs } from "@/components/site/settings-tabs";
import { ThemeSwitch, type Theme } from "@/components/site/theme-switch";
import { ButtonLink } from "@/components/ui/button";
import { Notice, PageHeader, Panel } from "@/components/ui/primitives";
import { requireActor } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { myPhoto, timeZones } from "@/lib/domain/account";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("app.settings"))("title") };
}

export default async function SettingsPage() {
  const actor = await requireActor();
  const [s, t, site, jar] = await Promise.all([getTranslations("app.settings"), getTranslations("member.settings"), getTranslations("site.footer"), cookies()]);
  const photo = await myPhoto(getDb(), actor.userId);
  const theme = jar.get("mad-theme")?.value;
  return (
    <>
      <PageHeader title={s("title")} />
      <SettingsTabs current="profile" />
      <div className="max-w-4xl space-y-6">
        {photo ? (
          <Panel title={t("photoTitle")} intro={photo.archived ? undefined : t("photoBody")}>
            {photo.fileId ? <img src={`/api/media/${photo.fileId}`} alt={t("photoLabel")} width={96} height={120} className="mb-5 aspect-[4/5] w-24 bg-sunken object-cover ring-1 ring-line" /> : null}
            {photo.archived ? <Notice title={t("photoArchivedTitle")}>{t("photoArchivedBody")}</Notice> : (
              <OpForm
                action="/api/v1/account/photo" method="PATCH" submitLabel={t("photoSave")} success={t("photoSaved")}
                fields={[{ name: "image", label: t("photoLabel"), help: t("photoHelp"), type: "files", purpose: "profile_image", maxFiles: 1, accept: ".jpg,.jpeg,.png,.webp", defaultValue: photo.fileId ? [{ id: photo.fileId, name: t("photoLabel"), size: 0 }] : [] }]}
              />
            )}
          </Panel>
        ) : null}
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
