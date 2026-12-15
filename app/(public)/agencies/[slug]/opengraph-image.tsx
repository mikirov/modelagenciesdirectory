import { getTranslations } from "next-intl/server";
import { getDb } from "@/lib/db";
import { agencyBySlug } from "@/lib/domain/agencies";
import { countryName } from "@/lib/domain/countries";
import { defaultSettings } from "@/lib/domain/settings";
import { isConfigured } from "@/lib/env";
import { ogSize, shareImage } from "@/lib/og";

export const size = ogSize;
export const contentType = "image/png";
export const alt = "MAD. Model Agencies Directory";

/** Shows no score: a shared picture is copied and kept, and would go out of date. */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const agency = isConfigured() ? await agencyBySlug(getDb(), (await params).slug, defaultSettings()) : null;
  if (!agency) return shareImage("MAD.", "Model Agencies Directory");
  const labels = await getTranslations("labels.agencyKind");
  return shareImage(agency.name, `${labels(agency.kind)}, ${agency.city}, ${countryName(agency.country)}`);
}
