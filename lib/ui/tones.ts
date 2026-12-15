import type { Tone } from "@/components/ui/primitives";

const positive = new Set(["approved", "verified", "published", "active", "closed", "decided", "confirmed"]);
const caution = new Set(["info_requested", "awaiting_guardian", "right_of_reply", "past_due", "disputed", "restricted", "consented", "invited", "none", "amended"]);
const negative = new Set(["rejected", "removed", "cancelled", "expired", "refunded", "withdrawn", "declined", "overturned"]);

/** One colour meaning per status, everywhere. The words always carry the meaning too. */
export const toneOf = (status: string): Tone =>
  positive.has(status) ? "positive" : caution.has(status) ? "caution" : negative.has(status) ? "negative" : "neutral";
