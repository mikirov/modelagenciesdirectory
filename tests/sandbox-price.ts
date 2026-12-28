import { config } from "dotenv";
import Stripe from "stripe";
import { lookupKey, type Product } from "../lib/domain/constants";
import { formatPrice } from "../lib/i18n/money";

export async function sandboxPrice(product: Product): Promise<string> {
  config({ path: ".env.local", quiet: true });
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key?.startsWith("sk_test_")) throw new Error("STRIPE_SECRET_KEY must be a Stripe sandbox key.");
  const [price] = (await new Stripe(key).prices.list({ lookup_keys: [lookupKey(product)], active: true, limit: 1 })).data;
  if (price?.unit_amount == null) throw new Error(`Stripe has no active price with the lookup key ${lookupKey(product)}.`);
  return formatPrice(price.unit_amount);
}
