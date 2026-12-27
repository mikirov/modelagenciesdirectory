import { entity } from "@/lib/entity";
import { siteUrl } from "@/lib/env";

const VALID_FOR_MS = 180 * 86_400_000;

export const dynamic = "force-dynamic";

export function GET(): Response {
  const lines = [
    `Contact: mailto:${entity.email}`,
    `Expires: ${new Date(Date.now() + VALID_FOR_MS).toISOString()}`,
    "Preferred-Languages: en, bg",
    `Canonical: ${siteUrl()}/.well-known/security.txt`,
  ];
  return new Response(`${lines.join("\n")}\n`, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" } });
}
