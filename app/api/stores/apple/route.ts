import { getDb } from "@/lib/db";
import { limitRate } from "@/lib/domain/rate-limit";
import { syncStorePurchase } from "@/lib/domain/store-billing";
import { claimsOf } from "@/lib/stores/jwt";

/**
 * App Store Server Notifications, version 2. Nothing in the notice is believed:
 * it only says which subscription to read again from Apple.
 */
export async function POST(request: Request) {
  let transactionId: string;
  try {
    const { signedPayload } = (await request.json()) as { signedPayload: string };
    const notice = claimsOf<{ data?: { signedTransactionInfo?: string } }>(signedPayload);
    transactionId = claimsOf<{ originalTransactionId: string }>(notice.data!.signedTransactionInfo!).originalTransactionId;
  } catch {
    return Response.json({ received: "ignored" });
  }
  try {
    // Anyone can call this address, and each call asks Apple a question, so the number is capped.
    await limitRate(getDb(), "app store notices", 300, 600);
    await syncStorePurchase(getDb(), "app_store", String(transactionId));
  } catch {
    return Response.json({ error: "try_again" }, { status: 503 });
  }
  return Response.json({ received: "done" });
}
