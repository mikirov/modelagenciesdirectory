/** Applies pending migrations. Runs locally and at the start of every Vercel build. */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { databaseSsl } from "../lib/db/ssl";
import { describeTarget } from "./load-env";

const url = process.env.DATABASE_URL;
console.log(`migrate: targeting ${describeTarget(url)}`);
if (!url) {
  // A first deployment without a database still shows the public pages.
  // Once DATABASE_URL is set, a failed migration stops the release.
  if (process.env.VERCEL) console.warn("migrate: skipped, because DATABASE_URL is not set. Accounts and the directory stay closed.");
  process.exit(process.env.VERCEL ? 0 : 1);
}

const sql = postgres(url, { ...databaseSsl(url), max: 1, connect_timeout: 20, onnotice: () => {} });
try {
  // One deployment at a time: two parallel builds must not race.
  await sql`select pg_advisory_lock(727301)`;
  await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
  console.log("migrate: up to date");
} catch (error) {
  console.error("migrate: failed.", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
