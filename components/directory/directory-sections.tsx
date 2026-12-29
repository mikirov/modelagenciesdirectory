import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { can, type Actor } from "@/lib/permissions/check";
import type { Settings } from "@/lib/domain/settings";

const SECTIONS = [
  { key: "agencies", href: "/app/agencies", capability: "browse_directory" },
  { key: "models", href: "/app/models", capability: "browse_models" },
  { key: "photographers", href: "/app/photographers", capability: "browse_photographers" },
  { key: "brands", href: "/app/brands", capability: "browse_brands" },
] as const;

export async function DirectorySections({ active, actor, settings }: { active: (typeof SECTIONS)[number]["key"]; actor: Actor; settings: Settings }) {
  const [t, site] = await Promise.all([getTranslations("directory.public.shared"), getTranslations("site.nav")]);
  return (
    <nav aria-label={site("directory")} className="sticky top-0 z-20 -mx-5 mb-6 bg-ground px-5 py-2 md:-mx-10 md:px-10">
      <ul className="flex max-w-xl gap-1 rounded-full bg-sunken p-1">
        {SECTIONS.filter((section) => can(actor, section.capability, settings)).map((section) => (
          <li key={section.key} className="flex-auto">
            <Link href={section.href} aria-current={section.key === active ? "page" : undefined} className="flex min-h-11 items-center justify-center whitespace-nowrap rounded-full px-2 text-[0.8125rem] font-medium text-soft hover:text-ink aria-[current=page]:bg-ink aria-[current=page]:text-on-ink sm:text-[0.9375rem]">
              {t(`tabs.${section.key}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
