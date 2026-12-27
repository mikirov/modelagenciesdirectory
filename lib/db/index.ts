import "server-only";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { requireEnv } from "@/lib/env";
import * as schema from "./schema";
import { databaseSsl } from "./ssl";

export type Database = PostgresJsDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** Accepted by every domain function, so callers can group work in one transaction. */
export type Db = Database | Transaction;

const globalStore = globalThis as { madSql?: ReturnType<typeof postgres>; madDb?: Database };

/** Connects on first use. Unlike a brochure site, MAD. must fail loudly without its database. */
export function getDb(): Database {
  if (!globalStore.madDb) {
    const url = requireEnv("DATABASE_URL");
    globalStore.madSql = postgres(url, {
      ...databaseSsl(url),
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      max_lifetime: 60 * 30,
    });
    globalStore.madDb = drizzle(globalStore.madSql, { schema });
  }
  return globalStore.madDb;
}

export async function closeDb(): Promise<void> {
  await globalStore.madSql?.end({ timeout: 5 });
  globalStore.madSql = undefined;
  globalStore.madDb = undefined;
}

export { schema };
