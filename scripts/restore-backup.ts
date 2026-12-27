/** Lists backups, or puts one back: bun run scripts/restore-backup.ts [key] --into <database url> */
import postgres from "postgres";
import { backupKey, unseal } from "../lib/backup/archive";
import { writeDatabase } from "../lib/backup/database";
import { backupStore } from "../lib/backup/store";
import { databaseSsl } from "../lib/db/ssl";
import { describeTarget } from "./load-env";

const args = process.argv.slice(2);
const into = args.includes("--into") ? args[args.indexOf("--into") + 1] : undefined;
const key = args.find((arg) => arg.startsWith("backups/"));
const store = backupStore();

if (!key || !into) {
  console.log((await store.list()).sort().join("\n") || "No backups yet.");
  console.log("To restore: bun run scripts/restore-backup.ts <key> --into <database url>");
  process.exit(0);
}

console.log(`restore: replacing everything in ${describeTarget(into)} with ${key}`);
const sql = postgres(into, { ...databaseSsl(into), max: 1 });
try {
  await writeDatabase(sql, unseal(await store.get(key), backupKey()));
  console.log("restore: done");
} finally {
  await sql.end({ timeout: 5 });
}
