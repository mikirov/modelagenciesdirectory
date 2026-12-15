import { config } from "dotenv";

// Same precedence as Bun and Next.js: .env.local first, then .env.
config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

export function describeTarget(url = process.env.DATABASE_URL): string {
  if (!url) return "(DATABASE_URL is not set)";
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}:${parsed.port || "5432"}${parsed.pathname}`;
  } catch {
    return "(DATABASE_URL is not a valid address)";
  }
}
