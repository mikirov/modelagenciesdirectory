import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { requireEnv } from "@/lib/env";

export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

function bucketStorage(): Storage {
  const client = new S3Client({
    endpoint: requireEnv("S3_ENDPOINT"),
    region: process.env.S3_REGION || "auto",
    credentials: { accessKeyId: requireEnv("S3_ACCESS_KEY_ID"), secretAccessKey: requireEnv("S3_SECRET_ACCESS_KEY") },
  });
  const Bucket = requireEnv("S3_BUCKET");
  return {
    put: async (Key, Body) => void (await client.send(new PutObjectCommand({ Bucket, Key, Body, ContentType: "application/octet-stream" }))),
    get: async (Key) => (await client.send(new GetObjectCommand({ Bucket, Key }))).Body!.transformToByteArray(),
    remove: async (Key) => void (await client.send(new DeleteObjectCommand({ Bucket, Key }))),
  };
}

/** Local development and tests only. Files are encrypted here too. */
function diskStorage(): Storage {
  const root = path.resolve(process.env.NODE_ENV === "test" ? ".storage/test" : ".storage");
  const full = (key: string) => {
    const target = path.resolve(root, key);
    if (!target.startsWith(root + path.sep)) throw new Error("Invalid storage key");
    return target;
  };
  return {
    put: async (key, data) => {
      await mkdir(path.dirname(full(key)), { recursive: true });
      await writeFile(full(key), data);
    },
    get: (key) => readFile(full(key)),
    remove: (key) => rm(full(key), { force: true }),
  };
}

let storage: Storage | null = null;
export function getStorage(): Storage {
  if (!storage) {
    if (!process.env.S3_BUCKET && process.env.VERCEL) throw new Error("Private file storage is not configured.");
    storage = process.env.S3_BUCKET ? bucketStorage() : diskStorage();
  }
  return storage;
}
