import { getTranslations } from "next-intl/server";
import type { Settings } from "@/lib/domain/settings";
import { can, type Actor } from "@/lib/permissions/check";
import type { Capability } from "@/lib/permissions/matrix";
import type { NavItem } from "./nav-drawer";

const LINKS = [
  { href: "/app/agencies", label: "directory", capability: "browse_directory" },
  { href: "/app/saved", label: "saved", capability: "save_and_compare" },
  { href: "/app/models", label: "models", capability: "browse_models" },
  { href: "/app/photographers", label: "photographers", capability: "browse_photographers" },
  { href: "/app/brands", label: "brands", capability: "browse_brands" },
  { href: "/app/insights", label: "insights", capability: "view_insights" },
] as const satisfies ReadonlyArray<{ href: string; label: string; capability: Capability }>;

/** The directory sections this person's active membership opens. Empty without one. */
export async function directoryLinks(actor: Actor | null, settings: Settings): Promise<{ title: string; items: NavItem[] }> {
  const t = await getTranslations("app.nav");
  return { title: t("research"), items: LINKS.filter((link) => can(actor, link.capability, settings)).map(({ href, label }) => ({ href, label: t(label) })) };
}
