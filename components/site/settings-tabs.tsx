import { getTranslations } from "next-intl/server";
import { Tabs } from "@/components/ui/primitives";

export async function SettingsTabs({ current }: { current: "profile" | "security" | "privacy" }) {
  const t = await getTranslations("app.settings.tabs");
  return (
    <Tabs
      label={t("label")} current={current}
      items={[
        { key: "profile", href: "/app/settings", label: t("profile") },
        { key: "security", href: "/app/settings/security", label: t("security") },
        { key: "privacy", href: "/app/settings/privacy", label: t("privacy") },
      ]}
    />
  );
}
