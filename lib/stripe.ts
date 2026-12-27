import "server-only";
import Stripe from "stripe";
import { lookupKey, PRODUCTS, type Product } from "@/lib/domain/constants";
import { DomainError } from "@/lib/domain/errors";
import { saleOf, type Settings } from "@/lib/domain/settings";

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

/** For tests only. Also forgets the prices it had read. */
export const setStripe = (next: Stripe | null) => {
  client = next;
  cache.clear();
};

const OVERRIDES: Record<Product, string> = {
  freelance_model: "STRIPE_PRICE_FREELANCE_MODEL",
  represented_model: "STRIPE_PRICE_REPRESENTED_MODEL",
  mother_agency: "STRIPE_PRICE_MOTHER_AGENCY",
  photographer: "STRIPE_PRICE_PHOTOGRAPHER",
  brand_client: "STRIPE_PRICE_BRAND_CLIENT",
};

const cache = new Map<Product, { price: Stripe.Price | null; until: number }>();
const FRESH_FOR = 5 * 60_000;

async function findPrice(product: Product): Promise<Stripe.Price | null> {
  const stripe = getStripe();
  const override = process.env[OVERRIDES[product]]?.trim() || undefined;
  if (override?.startsWith("price_")) return stripe.prices.retrieve(override);
  if (override?.startsWith("prod_")) {
    const found = await stripe.products.retrieve(override, { expand: ["default_price"] });
    return typeof found.default_price === "object" ? found.default_price : null;
  }
  return (await stripe.prices.list({ lookup_keys: [override ?? lookupKey(product)], active: true, limit: 1 })).data[0] ?? null;
}

/** Stripe is asked at most once every five minutes per product, so pages stay fast. */
async function currentPrice(product: Product): Promise<Stripe.Price | null> {
  const cached = cache.get(product);
  if (cached && cached.until > Date.now()) return cached.price;
  const price = await findPrice(product);
  cache.set(product, { price, until: Date.now() + FRESH_FOR });
  return price;
}

/**
 * Only an active monthly price in euros, with any VAT included, can be sold: that is what the pages and the terms promise.
 * Consumer law (EU Directive 98/6/EC, Bulgarian Consumer Protection Act) needs the total price, VAT included.
 * With tax at checkout on, a price marked "exclusive" would add VAT on top of the amount the pages show, so it is refused.
 * Without tax at checkout, Stripe charges the amount as it is, which is then the total.
 */
const sellable = (price: Stripe.Price | null, settings: Settings): price is Stripe.Price & { unit_amount: number } =>
  Boolean(price?.active && price.unit_amount && price.unit_amount > 0 && price.currency === "eur" && price.recurring?.interval === "month" && price.recurring.interval_count === 1)
  && (!settings["billing.automatic_tax"] || price?.tax_behavior === "inclusive");

/**
 * What a membership costs, in euro cents, read from Stripe. 0 means free after approval.
 * null means not for sale: closed in the settings, no price in Stripe, or Stripe not reachable.
 * Pages show the same amount that checkout then charges, VAT included, because both read this one price.
 */
export async function livePrice(settings: Settings, product: Product): Promise<number | null> {
  const mode = saleOf(settings, product);
  if (mode === "free") return 0;
  if (mode === "closed" || !process.env.STRIPE_SECRET_KEY) return null;
  try {
    const price = await currentPrice(product);
    return sellable(price, settings) ? price.unit_amount : null;
  } catch {
    return null; // Shown as "price not confirmed". The rest of the page still works.
  }
}

/** Every product's price at once, for pages that list them all. */
export async function livePrices(settings: Settings): Promise<Record<Product, number | null>> {
  const amounts = await Promise.all(PRODUCTS.map((product) => livePrice(settings, product)));
  return Object.fromEntries(PRODUCTS.map((product, index) => [product, amounts[index]!])) as Record<Product, number | null>;
}

/** The Stripe price to charge. Closed and free memberships have no checkout. */
export async function checkedPrice(product: Product, settings: Settings): Promise<Stripe.Price> {
  if (saleOf(settings, product) !== "stripe") throw new DomainError("price_unconfirmed");
  const price = await currentPrice(product);
  if (!price) throw new DomainError("billing_unavailable");
  if (!sellable(price, settings)) throw new DomainError("price_mismatch");
  return price;
}

export const isProduct = (value: unknown): value is Product => PRODUCTS.includes(value as Product);
