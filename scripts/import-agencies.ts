/**
 * Adds the agencies in agency-listings.json, hidden until staff approve them at /admin/agencies.
 * Agencies already in the directory are skipped, so it can be run again.
 *
 * bun run scripts/import-agencies.ts                             local database
 * bun run scripts/import-agencies.ts --allow-remote --dry-run    staging, only says what would change
 * bun run scripts/import-agencies.ts --allow-remote              staging
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";
import { databaseSsl } from "../lib/db/ssl";
import * as schema from "../lib/db/schema";
import { uniqueSlug } from "../lib/domain/slug";
import listings from "./agency-listings.json";
import { describeTarget } from "./load-env";

const CHECKED_ON = "2026-12-29";
const stop = (message: string): never => { console.error(message); process.exit(1); };
if (!process.env.DATABASE_URL) stop("DATABASE_URL is not set.");
console.log(`import-agencies: targeting ${describeTarget()}`);
const local = ["localhost", "127.0.0.1", "::1"].includes(new URL(process.env.DATABASE_URL!).hostname);
if (!local && !(process.argv.includes("--allow-remote") && process.env.SITE_URL?.includes("//staging."))) {
  stop("Only for a local database, or staging with --allow-remote and the staging SITE_URL.");
}

const https = z.url({ protocol: /^https$/ }).max(500);
const agencies = z.array(z.strictObject({
  name: z.string().min(1).max(120), country: z.string().regex(/^[A-Z]{2}$/), city: z.string().min(1).max(80),
  website: https.nullable(), instagram: https.nullable(), sourceName: z.string().min(1), sourceUrl: https,
})).parse(listings);

const plain = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const byName = (row: { name: string; country: string; city: string }) => `${row.country}|${plain(row.city)}|${plain(row.name)}`;
const bySite = (row: { website: string | null; country: string; city: string }) => {
  if (!row.website) return null;
  const { hostname, pathname } = new URL(row.website);
  return `${row.country}|${plain(row.city)}|${hostname.replace(/^www\./, "")}${pathname.replace(/\/$/, "")}`;
};

const sql = postgres(process.env.DATABASE_URL!, { ...databaseSsl(process.env.DATABASE_URL!), max: 1 });
const db = drizzle(sql, { schema });
const { agencyProfiles, auditLogs } = schema;

const result = await db.transaction(async (tx) => {
  const present = await tx.select({ name: agencyProfiles.name, country: agencyProfiles.country, city: agencyProfiles.city, website: agencyProfiles.website }).from(agencyProfiles);
  const seen = new Set(present.flatMap((row) => [byName(row), bySite(row)]));
  const missing = agencies.filter((agency) => {
    const site = bySite(agency);
    if (seen.has(byName(agency)) || (site && seen.has(site))) return false;
    seen.add(byName(agency)).add(site);
    return true;
  });
  if (missing.length > 0 && !process.argv.includes("--dry-run")) {
    const added = await tx.insert(agencyProfiles).values(missing.map(({ name, country, city, website, instagram }) => ({
      slug: uniqueSlug(name), name, kind: "mother" as const, country, city, website, instagram, description: "", listed: false,
    }))).returning({ id: agencyProfiles.id });
    await tx.insert(auditLogs).values(added.map(({ id }, index) => ({
      actorId: null, action: "agency.import", entityType: "agency", entityId: id, reason: `Added from: ${missing[index]!.sourceName}`,
      details: { sourceName: missing[index]!.sourceName, sourceUrl: missing[index]!.sourceUrl, checkedOn: CHECKED_ON },
    })));
  }
  return { before: present.length, missing };
});
const skipped = agencies.length - result.missing.length;
console.log(`${process.argv.includes("--dry-run") ? "Would add" : "Added"} ${result.missing.length} agencies, skipped ${skipped} already present, ${result.before} were in the directory before.`);
await sql.end();
