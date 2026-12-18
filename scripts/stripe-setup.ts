/**
 * Verifies the MAD. products and prices in Stripe. Read-only: never creates or changes anything.
 *
 *   bun run stripe:setup
 *
 * Needs STRIPE_SECRET_KEY in .env.local. The key is never printed.
 */
import Stripe from "stripe";
import { DEFAULT_PRICES, lookupKey, PRODUCTS, type Product } from "../lib/domain/constants";
import "./load-env";

const NAMES: Record<Product, string> = {
  freelance_model: "MAD. Freelance Model membership",
  represented_model: "MAD. Represented Model membership",
  mother_agency: "MAD. Mother Agency membership",
  photographer: "MAD. Photographer membership",
  brand_client: "MAD. Brand and Client membership",
};

const OVERRIDES: Record<Product, string> = {
  freelance_model: "STRIPE_PRICE_FREELANCE_MODEL",
  represented_model: "STRIPE_PRICE_REPRESENTED_MODEL",
  mother_agency: "STRIPE_PRICE_MOTHER_AGENCY",
  photographer: "STRIPE_PRICE_PHOTOGRAPHER",
  brand_client: "STRIPE_PRICE_BRAND_CLIENT",
};

const key = process.env.STRIPE_SECRET_KEY ?? "";
if (!/^(sk|rk)_(test|live)_/.test(key)) {
  console.error("Put your Stripe secret key in .env.local as STRIPE_SECRET_KEY first.");
  process.exit(1);
}
const stub = process.env.STRIPE_STUB_PORT;
const stripe = new Stripe(key, stub ? { host: "localhost", port: Number(stub), protocol: "http" } : {});
console.log(`Stripe mode: ${key.includes("_live_") ? "LIVE" : "sandbox"} (verification only)\n`);

async function resolvePrice(product: Product): Promise<Stripe.Price | null> {
  const override = process.env[OVERRIDES[product]]?.trim() || undefined;
  if (override?.startsWith("price_")) return stripe.prices.retrieve(override);
  if (override?.startsWith("prod_")) {
    const productRow = await stripe.products.retrieve(override, { expand: ["default_price"] });
    return typeof productRow.default_price === "object" ? productRow.default_price : null;
  }
  return (await stripe.prices.list({ lookup_keys: [override ?? lookupKey(product)], active: true, limit: 1 })).data[0] ?? null;
}

let failed = 0;
for (const product of PRODUCTS) {
  const expected = DEFAULT_PRICES[product];
  const label = `${NAMES[product]}, EUR ${((expected ?? 0) / 100).toFixed(2)} a month`;
  if (expected === null) {
    console.log(`skipped   ${label}: price not confirmed`);
    continue;
  }
  try {
    const price = await resolvePrice(product);
    const reasons: string[] = [];
    if (!price) reasons.push("price not found");
    else {
      if (!price.active) reasons.push("price is not active");
      if (price.unit_amount !== expected) reasons.push(`amount is ${price.unit_amount}, expected ${expected}`);
      if (price.currency !== "eur") reasons.push(`currency is ${price.currency}, expected eur`);
      if (price.recurring?.interval !== "month") reasons.push(`interval is ${price.recurring?.interval ?? "none"}, expected month`);
      if (price.recurring?.interval_count !== 1) reasons.push(`interval_count is ${price.recurring?.interval_count ?? "none"}, expected 1`);
    }
    if (reasons.length > 0) {
      failed += 1;
      console.log(`FAIL      ${label}: ${reasons.join("; ")}`);
    } else {
      console.log(`ok        ${label}  ${price!.id}`);
    }
  } catch (error) {
    failed += 1;
    console.log(`ERROR     ${label}: ${error instanceof Error ? error.message : "unknown error"}`);
  }
}

if (failed > 0) {
  console.error(`\nStripe verification failed for ${failed} product(s). Nothing was changed.`);
  process.exit(1);
}
console.log("\nStripe verification passed. All active membership prices match the configured amounts.");
