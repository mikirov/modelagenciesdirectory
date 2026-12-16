/**
 * Creates the MAD. products, prices and (optionally) the webhook in Stripe.
 * Safe to run again: existing items are found by their lookup key.
 *
 *   bun run stripe:setup                                     products and prices
 *   bun run stripe:setup --webhook https://your-site.com     also the webhook
 *   bun run stripe:setup --live                              allow a live key
 *
 * Needs STRIPE_SECRET_KEY in .env.local. The key is never printed.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import Stripe from "stripe";
import { DEFAULT_PRICES, lookupKey, PRODUCTS, type Product } from "../lib/domain/constants";
import "./load-env";

const NAMES: Record<Product, { name: string; description: string }> = {
  freelance_model: { name: "MAD. Freelance Model membership", description: "Read-only research access to the Model Agencies Directory." },
  represented_model: { name: "MAD. Represented Model membership", description: "Research, agency reviews and financial reports." },
  mother_agency: { name: "MAD. Mother Agency membership", description: "Research, local agency reviews and model conduct reviews." },
  verified_agency: { name: "MAD. Verified Agency membership", description: "Verified profile, insights and model conduct reviews for local agencies." },
  photographer: { name: "MAD. Photographer membership", description: "Model conduct reviews." },
  brand_client: { name: "MAD. Brand and Client membership", description: "Model conduct reviews." },
};
const EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  "checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed",
  "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "customer.subscription.paused", "customer.subscription.resumed",
  "invoice.paid", "invoice.payment_failed", "charge.refunded",
];

const args = process.argv.slice(2);
const webhookSite = args.includes("--webhook") ? args[args.indexOf("--webhook") + 1] : undefined;
const key = process.env.STRIPE_SECRET_KEY ?? "";
if (!/^(sk|rk)_(test|live)_/.test(key)) {
  console.error("Put your Stripe secret key in .env.local as STRIPE_SECRET_KEY first.");
  process.exit(1);
}
if (key.includes("_live_") && !args.includes("--live")) {
  console.error("This is a live key. Run with --live if you really want to create live products.");
  process.exit(1);
}
const stub = process.env.STRIPE_STUB_PORT;
const stripe = new Stripe(key, stub ? { host: "localhost", port: Number(stub), protocol: "http" } : {});
console.log(`Stripe mode: ${key.includes("_live_") ? "LIVE" : "sandbox"}\n`);

for (const product of PRODUCTS) {
  const amount = DEFAULT_PRICES[product];
  if (amount === null) {
    console.log(`skipped   ${NAMES[product].name}: price not confirmed`);
    continue;
  }
  const label = `${NAMES[product].name}, EUR ${(amount / 100).toFixed(2)} a month`;
  const [found] = (await stripe.prices.list({ lookup_keys: [lookupKey(product)], limit: 1 })).data;
  if (found && found.unit_amount === amount && found.currency === "eur" && found.active) {
    console.log(`exists    ${label}  ${found.id}`);
    continue;
  }
  const productId = found ? (typeof found.product === "string" ? found.product : found.product.id)
    : (await stripe.products.create({ ...NAMES[product], metadata: { mad_product: product } }, { idempotencyKey: `mad-product-${product}` })).id;
  const price = await stripe.prices.create({ product: productId, currency: "eur", unit_amount: amount, recurring: { interval: "month" }, lookup_key: lookupKey(product), transfer_lookup_key: true, metadata: { mad_product: product } });
  console.log(`created   ${label}  ${price.id}`);
}

if (webhookSite) {
  const url = `${webhookSite.replace(/\/$/, "")}/api/stripe/webhook`;
  if (!url.startsWith("https://")) {
    console.error("\nThe webhook address has to start with https://. For local testing use: stripe listen --forward-to localhost:3000/api/stripe/webhook");
    process.exit(1);
  }
  const existing = (await stripe.webhookEndpoints.list({ limit: 100 })).data.find((endpoint) => endpoint.url === url);
  if (existing) {
    await stripe.webhookEndpoints.update(existing.id, { enabled_events: EVENTS });
    console.log(`\nwebhook exists for ${url}. Its signing secret is in the Stripe dashboard.`);
    if (existing.api_version !== Stripe.API_VERSION) {
      // Stripe cannot change an endpoint's API version after creation. Payloads must match the SDK's types.
      console.log(`Its API version is ${existing.api_version ?? "the account default"}, but this SDK expects ${Stripe.API_VERSION}. Create a new endpoint if the event shapes differ.`);
    }
  } else {
    const endpoint = await stripe.webhookEndpoints.create({ url, enabled_events: EVENTS, api_version: Stripe.API_VERSION, description: "MAD. membership access" });
    const line = `STRIPE_WEBHOOK_SECRET=${endpoint.secret}`;
    const file = ".env.local";
    if (existsSync(file) && /^STRIPE_WEBHOOK_SECRET=.+/m.test(readFileSync(file, "utf8"))) {
      console.log(`\nwebhook created for ${url}. ${file} already has a signing secret, so it was not changed. Copy the new one from the Stripe dashboard.`);
    } else {
      appendFileSync(file, `\n${line}\n`);
      console.log(`\nwebhook created for ${url}. Its signing secret was added to ${file}. Copy it to Vercel as STRIPE_WEBHOOK_SECRET.`);
    }
  }
}
console.log("\nDone. The website finds these prices by itself; there are no IDs to copy.");
