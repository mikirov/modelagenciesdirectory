import { getTranslations } from "next-intl/server";
import { Tabs } from "@/components/ui/primitives";
import { PUBLIC_MEMBER_TYPES, publicDirectoryPath, type PublicMemberType } from "@/lib/domain/public-directory";

const TAB_KEYS = { agency: "agencies", model: "models", photographer: "photographers", brand: "brands" } as const;

export async function DirectoryTabs({ active }: { active: PublicMemberType }) {
  const [t, site] = await Promise.all([getTranslations("directory.public.shared"), getTranslations("site.nav")]);
  return (
    <Tabs
      label={site("directory")}
      current={active}
      items={PUBLIC_MEMBER_TYPES.map((type) => ({
        key: type,
        href: publicDirectoryPath(type),
        label: t(`tabs.${TAB_KEYS[type]}`),
      }))}
    />
  );
}
