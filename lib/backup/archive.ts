import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

export interface Archive {
  createdAt: string;
  tables: Array<{ name: string; columns: string[]; rows: string }>;
}

const MAGIC = Buffer.from("MADB1");
const NONCE = 12;
const TAG = 16;

export function backupKey(value = process.env.BACKUP_ENCRYPTION_KEY): Buffer {
  const key = Buffer.from(value ?? "", "base64");
  if (key.length !== 32) throw new Error("BACKUP_ENCRYPTION_KEY must be 32 bytes, written in base64.");
  return key;
}

export function seal(archive: Archive, key: Buffer): Buffer {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(archive))), cipher.final()]);
  return Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), body]);
}

export function unseal(data: Buffer, key: Buffer): Archive {
  if (!data.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("This is not a MAD. backup.");
  const nonce = data.subarray(MAGIC.length, MAGIC.length + NONCE);
  const tag = data.subarray(MAGIC.length + NONCE, MAGIC.length + NONCE + TAG);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(tag);
  return JSON.parse(gunzipSync(Buffer.concat([decipher.update(data.subarray(MAGIC.length + NONCE + TAG)), decipher.final()])).toString("utf8")) as Archive;
}
