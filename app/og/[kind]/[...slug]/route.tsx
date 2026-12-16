import { getTranslations } from "next-intl/server";
import { guideBySlug } from "@/content/guides";
import { getDb } from "@/lib/db";
import { agencyBySlug } from "@/lib/domain/agencies";
import { MEMBER_ROLES, POLICY_SLUGS, type MemberRole, type PolicySlug } from "@/lib/domain/constants";
import { countryName } from "@/lib/domain/countries";
import { findPlace } from "@/lib/domain/places";
import { defaultSettings } from "@/lib/domain/settings";
import { isConfigured } from "@/lib/env";
import { shareImage } from "@/lib/og";
import type { ShareCard } from "@/lib/seo";

const PAGES = { agencies: "directory.public.agencies", models: "directory.public.models", photographers: "directory.public.photographers", brands: "directory.public.brands", "how-it-works": "public.how", membership: "public.membership", trust: "public.trust", about: "public.about", guides: "public.guides", withdraw: "public.withdraw", apply: "apply" } as const;
const SITE = "MAD. Model Agencies Directory";

/** Title and line for a card, or null when there is no such page. Shows no score: a shared picture is copied, and would go out of date. */
async function words(kind: ShareCard["kind"], slug: string[]): Promise<[title: string, line: string] | null> {
  const [first, second] = slug;
  const limit = kind === "place" ? 2 : kind === "page" && first === "apply" ? 2 : 1;
  if (!first || slug.length > limit) return null;
  switch (kind) {
    case "page": {
      if (!Object.hasOwn(PAGES, first)) return null;
      if (first !== "apply") return [(await getTranslations(PAGES[first as keyof typeof PAGES]))("title"), SITE];
      if (slug.length === 1) return [(await getTranslations("apply"))("title"), SITE];
      return typeof second === "string" && (MEMBER_ROLES as readonly string[]).includes(second)
        ? [(await getTranslations("public.apply"))(`roles.${second as MemberRole}.title`), SITE]
        : null;
    }
    case "guide": { const guide = guideBySlug(first); return guide ? [guide.title, SITE] : null; }
    case "policy": return POLICY_SLUGS.includes(first as PolicySlug) ? [(await getTranslations("legal.titles"))(first as PolicySlug), SITE] : null;
    case "agency": {
      const agency = isConfigured() ? await agencyBySlug(getDb(), first, defaultSettings()) : null;
      return agency ? [agency.name, `${(await getTranslations("labels.agencyKind"))(agency.kind)}, ${agency.city}, ${countryName(agency.country)}`] : null;
    }
    case "place": {
      const place = isConfigured() ? await findPlace(getDb(), first, second) : null;
      return place ? [(await getTranslations("public.places"))("title", { place: place.name }), SITE] : null;
    }
    default: return null;
  }
}

/** The picture shown when a page is shared. */
export async function GET(_request: Request, { params }: { params: Promise<{ kind: string; slug: string[] }> }) {
  const { kind, slug } = await params;
  const found = await words(kind as ShareCard["kind"], slug);
  if (!found) return new Response(null, { status: 404 });
  return shareImage(...found, { "cache-control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800" });
}
