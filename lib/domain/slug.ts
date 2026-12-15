import { randomBytes } from "node:crypto";

export function slugify(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "profile";
}

/** A short random ending avoids clashes and stops profile addresses being guessed. */
export const uniqueSlug = (value: string) => `${slugify(value)}-${randomBytes(3).toString("hex")}`;
