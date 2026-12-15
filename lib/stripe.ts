import "server-only";
import Stripe from "stripe";
import { lookupKey, PRODUCTS, type Product } from "@/lib/domain/constants";
import { DomainError } from "@/lib/domain/errors";
import { priceOf, type Settings } from "@/lib/domain/settings";

let client: Stripe | null = null;

export function getStripe(): Stripe {
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new DomainError("billing_unavailable");
  // Tests point this at a local stand-in. Ignored on Vercel.
  const stub = process.env.VERCEL ? undefined : process.env.STRIPE_STUB_PORT;
  client = new Stripe(key, {
    maxNetworkRetries: 2,
    timeout: 15_000,
    appInfo: { name: "MAD. Model Agencies Directory" },
    ...(stub ? { host: "localhost", port: Number(stub), protocol: "http" as const } : {}),
  });
  return client;
}

/** For integration tests only. */
export const setStripe = (next: Stripe | null) => {
  client = next;
  cache.clear();
};

const OVERRIDES: Partial<Record<Product, string>> = {
  freelance_model: "STRIPE_PRICE_FREELANCE_MODEL",
  represented_model: "STRIPE_PRICE_REPRESENTED_MODEL",
  mother_agency: "STRIPE_PRICE_MOTHER_AGENCY",
  verified_agency: "STRIPE_PRICE_VERIFIED_AGENCY",
};

const cache = new Map<string, { price: Stripe.Price; until: number }>();

async function findPrice(product: Product): Promise<Stripe.Price | null> {
  const stripe = getStripe();
  const override = OVERRIDES[product] ? process.env[OVERRIDES[product]] : undefined;
  if (override?.startsWith("price_")) return stripe.prices.retrieve(override);
  if (override?.startsWith("prod_")) {
    const found = await stripe.products.retrieve(override, { expand: ["default_price"] });
    return typeof found.default_price === "object" ? found.default_price : null;
  }
  return (await stripe.prices.list({ lookup_keys: [lookupKey(product)], active: true, limit: 1 })).data[0] ?? null;
}

/**
 * The Stripe price for a product, only if it charges exactly what the website
 * says. A difference in amount, currency or interval closes checkout.
 */
export async function checkedPrice(product: Product, settings: Settings): Promise<Stripe.Price> {
  const published = priceOf(settings, product);
  if (published === null || published === 0) throw new DomainError("price_unconfirmed");
  const cached = cache.get(product);
  const price = cached && cached.until > Date.now() ? cached.price : await findPrice(product);
  if (!price) throw new DomainError("billing_unavailable");
  const matches = price.active && price.unit_amount === published && price.currency === "eur" && price.recurring?.interval === "month" && price.recurring.interval_count === 1;
  if (!matches) throw new DomainError("price_mismatch");
  cache.set(product, { price, until: Date.now() + 5 * 60_000 });
  return price;
}

export const isProduct = (value: unknown): value is Product => PRODUCTS.includes(value as Product);
