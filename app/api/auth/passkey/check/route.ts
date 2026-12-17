import { createHash } from "node:crypto";
import { emailHasPasskey } from "@/lib/auth/passkey";
import { getDb } from "@/lib/db";
import { DomainError } from "@/lib/domain/errors";
import { limitRate } from "@/lib/domain/rate-limit";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const headers = { "cache-control": "no-store" };

async function allow(db: ReturnType<typeof getDb>, key: string, max: number) {
  try {
    await limitRate(db, key, max, 300);
    return true;
  } catch (error) {
    if (error instanceof DomainError && error.code === "rate_limited") return false;
    throw error;
  }
}

export async function POST(request: Request) {
  const db = getDb();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  if (!(await allow(db, `passkey-check:${ip}`, 60))) return Response.json({ code: "rate_limited" }, { status: 429, headers });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ hasPasskey: false }, { headers });
  }
  const raw = body && typeof body === "object" && "email" in body ? (body as { email?: unknown }).email : undefined;
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!EMAIL.test(email) || email.length > 254) return Response.json({ hasPasskey: false }, { headers });
  const emailKey = createHash("sha256").update(email).digest("hex");
  if (!(await allow(db, `passkey-check-email:${emailKey}`, 30))) return Response.json({ code: "rate_limited" }, { status: 429, headers });
  return Response.json({ hasPasskey: await emailHasPasskey(db, email) }, { headers });
}
