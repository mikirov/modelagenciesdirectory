import { createHash, timingSafeEqual } from "node:crypto";
import { getDb } from "@/lib/db";
import { syncStorePurchase } from "@/lib/domain/store-billing";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** The address given to Google Cloud Pub/Sub ends in ?token= with GOOGLE_PLAY_NOTIFY_TOKEN. */
function isGoogle(request: Request): boolean {
  const expected = process.env.GOOGLE_PLAY_NOTIFY_TOKEN;
  if (!expected || expected.length < 16) return false;
  return timingSafeEqual(digest(new URL(request.url).searchParams.get("token") ?? ""), digest(expected));
}

export async function POST(request: Request) {
  if (!isGoogle(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  let purchaseToken: string | undefined;
  try {
    const { message } = (await request.json()) as { message: { data: string } };
    purchaseToken = (JSON.parse(Buffer.from(message.data, "base64").toString("utf8")) as { subscriptionNotification?: { purchaseToken?: string } }).subscriptionNotification?.purchaseToken;
  } catch {
    return Response.json({ received: "ignored" });
  }
  if (!purchaseToken) return Response.json({ received: "ignored" });
  try {
    await syncStorePurchase(getDb(), "play_store", purchaseToken);
  } catch {
    return Response.json({ error: "try_again" }, { status: 503 });
  }
  return Response.json({ received: "done" });
}
