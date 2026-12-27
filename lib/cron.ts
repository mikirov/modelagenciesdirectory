import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/** Hashing first gives both sides the same length, so the comparison reveals nothing about the secret. */
export function isScheduler(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  // Also refuses the placeholder from .env.example.
  if (!secret || secret.length < 16) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}
