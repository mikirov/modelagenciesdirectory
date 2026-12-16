import type { WebhookDto } from "@/lib/api/dto";
import { getDb } from "@/lib/db";
import { handleWebhook } from "@/lib/domain/billing";
import { DomainError } from "@/lib/domain/errors";

/** The only place where a payment opens or closes membership access. */
export async function POST(request: Request) {
  try {
    const outcome = await handleWebhook(getDb(), await request.text(), request.headers.get("stripe-signature"));
    return Response.json({ received: true, outcome } satisfies WebhookDto);
  } catch (error) {
    if (error instanceof DomainError && error.code === "bad_signature") return Response.json({ received: false, outcome: "bad signature" } satisfies WebhookDto, { status: 400 });
    console.error("[stripe] webhook failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ received: false, outcome: "try again" } satisfies WebhookDto, { status: 500 });
  }
}
