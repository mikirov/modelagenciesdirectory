import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { requireEnv } from "@/lib/env";

/**
 * Envelope encryption. Each file gets its own random key; that key is encrypted
 * with the master key and stored beside the file's metadata. The storage
 * provider only ever holds ciphertext.
 */
const ALGORITHM = "aes-256-gcm";

function masterKey(): { key: Buffer; id: string } {
  const key = Buffer.from(requireEnv("FILE_ENCRYPTION_KEY"), "base64");
  if (key.length !== 32) throw new Error("FILE_ENCRYPTION_KEY must be 32 bytes, base64 encoded.");
  return { key, id: createHash("sha256").update(key).digest("hex").slice(0, 12) };
}

function keyById(id: string): Buffer {
  const current = masterKey();
  if (current.id === id) return current.key;
  // After rotation, older files are read with the previous key.
  const previous = process.env.FILE_ENCRYPTION_KEY_PREVIOUS;
  if (previous) {
    const key = Buffer.from(previous, "base64");
    if (createHash("sha256").update(key).digest("hex").slice(0, 12) === id) return key;
  }
  throw new Error("No key is available for this file.");
}

/** Layout: 12-byte nonce, 16-byte tag, ciphertext. `context` ties a blob to its record. */
export function seal(key: Buffer, data: Uint8Array, context: string): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, nonce).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

export function unseal(key: Buffer, sealed: Uint8Array, context: string): Buffer {
  const buffer = Buffer.from(sealed);
  const decipher = createDecipheriv(ALGORITHM, key, buffer.subarray(0, 12)).setAAD(Buffer.from(context)).setAuthTag(buffer.subarray(12, 28));
  return Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()]);
}

export function encryptFile(data: Uint8Array, storageKey: string): { sealed: Buffer; wrappedKey: string; keyId: string } {
  const master = masterKey();
  const fileKey = randomBytes(32);
  return { sealed: seal(fileKey, data, storageKey), wrappedKey: seal(master.key, fileKey, storageKey).toString("base64"), keyId: master.id };
}

export function decryptFile(sealed: Uint8Array, meta: { storageKey: string; wrappedKey: string; keyId: string }): Buffer {
  const fileKey = unseal(keyById(meta.keyId), Buffer.from(meta.wrappedKey, "base64"), meta.storageKey);
  return unseal(fileKey, sealed, meta.storageKey);
}

// --- Short-lived links ------------------------------------------------------
export const LINK_SECONDS = 60;

const sign = (value: string) => createHmac("sha256", requireEnv("BETTER_AUTH_SECRET")).update(`file-link:${value}`).digest("base64url");

/** A link works for one person, one file and one minute. Access is still re-checked on use. */
export function fileLink(fileId: string, userId: string, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + LINK_SECONDS;
  return `/api/files/${fileId}?e=${expires}&s=${sign(`${fileId}.${userId}.${expires}`)}`;
}

export function checkFileLink(fileId: string, userId: string, expires: string | null, signature: string | null, now = Date.now()): boolean {
  if (!expires || !signature || !/^\d+$/.test(expires) || Number(expires) * 1000 < now) return false;
  const expected = Buffer.from(sign(`${fileId}.${userId}.${expires}`));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
