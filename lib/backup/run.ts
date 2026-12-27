import type postgres from "postgres";
import { backupKey, seal } from "./archive";
import { readDatabase } from "./database";
import { BACKUP_PREFIX, type BackupStore } from "./store";

export const BACKUPS_KEPT_DAYS = 30;

const dayOf = (key: string) => /(\d{4}-\d{2}-\d{2})/.exec(key)?.[1];

export async function runBackup(sql: postgres.Sql, store: BackupStore, now = new Date()) {
  const archive = await readDatabase(sql);
  const data = seal(archive, backupKey());
  await store.put(`${BACKUP_PREFIX}${now.toISOString().replaceAll(":", "-")}.madb`, data);
  const cutoff = new Date(now.getTime() - BACKUPS_KEPT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const old = (await store.list()).filter((key) => (dayOf(key) ?? cutoff) < cutoff);
  for (const key of old) await store.remove(key);
  return { tables: archive.tables.length, bytes: data.length, deleted: old.length };
}
