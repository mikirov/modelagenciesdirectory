import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export const BACKUP_PREFIX = "backups/";

export interface BackupStore {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  list(): Promise<string[]>;
  remove(key: string): Promise<void>;
}

/** BACKUP_S3_* points at a bucket of its own, ideally with another provider. Without it the file bucket is used. */
const setting = (name: string) => process.env[process.env.BACKUP_S3_BUCKET ? `BACKUP_${name}` : name];

function bucket(): BackupStore {
  const Bucket = setting("S3_BUCKET")!;
  const client = new S3Client({
    endpoint: setting("S3_ENDPOINT")!,
    region: setting("S3_REGION") || "auto",
    credentials: { accessKeyId: setting("S3_ACCESS_KEY_ID")!, secretAccessKey: setting("S3_SECRET_ACCESS_KEY")! },
  });
  return {
    put: async (Key, Body) => void (await client.send(new PutObjectCommand({ Bucket, Key, Body, ContentType: "application/octet-stream" }))),
    get: async (Key) => Buffer.from(await (await client.send(new GetObjectCommand({ Bucket, Key }))).Body!.transformToByteArray()),
    list: async () => ((await client.send(new ListObjectsV2Command({ Bucket, Prefix: BACKUP_PREFIX }))).Contents ?? []).map((item) => item.Key!),
    remove: async (Key) => void (await client.send(new DeleteObjectCommand({ Bucket, Key }))),
  };
}

export function diskStore(root = path.resolve(".storage")): BackupStore {
  const full = (key: string) => path.join(root, BACKUP_PREFIX, path.basename(key));
  return {
    put: async (key, data) => {
      await mkdir(path.dirname(full(key)), { recursive: true });
      await writeFile(full(key), data);
    },
    get: (key) => readFile(full(key)),
    list: async () => (await readdir(path.join(root, BACKUP_PREFIX)).catch(() => [])).map((name) => `${BACKUP_PREFIX}${name}`),
    remove: (key) => rm(full(key), { force: true }),
  };
}

export function backupStore(): BackupStore {
  if (setting("S3_BUCKET")) return bucket();
  if (process.env.VERCEL) throw new Error("Backup storage is not configured.");
  return diskStore();
}
