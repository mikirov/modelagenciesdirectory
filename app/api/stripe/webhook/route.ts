import { getDb } from "@/lib/db";
import { handleWebhook } from "@/lib/domain/billing";
import { DomainError } from "@/lib/domain/errors";

/** The only place where a payment opens or closes membership access. */
export async function POST(request: Request) {
  try {
    const outcome = await handleWebhook(getDb(), await request.text(), request.headers.get("stripe-signature"));
    return Response.json({ received: true, outcome });
  } catch (error) {
    if (error instanceof DomainError && error.code === "bad_signature") return Response.json({ error: "bad signature" }, { status: 400 });
    console.error("[stripe] webhook failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "try again" }, { status: 500 });
  }
}
