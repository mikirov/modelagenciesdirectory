/**
 * Finds what the staging browser tests left behind: synthetic @example.test accounts
 * (staging-e2e-*, and the earlier stripe-e2e-* / stripe-staging-* runs), their Stripe
 * sandbox subscriptions, and synthetic agency listings. Lists only, unless --apply.
 *
 * bun run scripts/staging-cleanup.ts            list
 * bun run scripts/staging-cleanup.ts --apply    cancel subscriptions, delete accounts and listings
 */
import postgres from "postgres";
import { databaseSsl } from "../lib/db/ssl";
import Stripe from "stripe";
import { describeTarget } from "./load-env";

const apply = process.argv.includes("--apply");
const key = process.env.STRIPE_SECRET_KEY ?? "";
if (apply && !key.startsWith("sk_test_")) {
  console.error("Refusing --apply: STRIPE_SECRET_KEY is not a sandbox key, so this is not a staging setup.");
  process.exit(1);
}
console.log(`staging-cleanup: ${apply ? "APPLYING to" : "listing"} ${describeTarget()}`);
const sql = postgres(process.env.DATABASE_URL!, { ...databaseSsl(process.env.DATABASE_URL!), max: 1 });
const stripe = key ? new Stripe(key) : null;

const users = await sql<{ id: string; email: string; created_at: Date; customer_id: string | null }[]>`
  select u.id, u.email, u.created_at, c.customer_id from users u left join stripe_customers c on c.user_id = u.id
  where (u.email like '%@example.test' and (u.email like 'staging-e2e-%' or u.email like 'stripe-e2e-%' or u.email like 'stripe-staging-%'))
     or u.email like '%+e2e-%@modelagenciesdirectory.com'
  order by u.created_at`;
const agencies = await sql<{ id: string; slug: string }[]>`select id, slug from agency_profiles where synthetic and name like 'Staging E2E Agency %'`;

let subscriptionCount = 0;
for (const user of users) {
  const subscriptions = stripe && user.customer_id ? (await stripe.subscriptions.list({ customer: user.customer_id, status: "all" })).data.filter((s) => !["canceled", "incomplete_expired"].includes(s.status)) : [];
  subscriptionCount += subscriptions.length;
  console.log(`${user.email}  created ${user.created_at.toISOString()}  ${subscriptions.length ? `subscriptions: ${subscriptions.map((s) => `${s.id} ${s.status}`).join(", ")}` : "no open subscription"}`);
  if (!apply) continue;
  for (const subscription of subscriptions) await stripe!.subscriptions.cancel(subscription.id);
  try {
    await sql.begin((tx) => tx`delete from users where id = ${user.id}`);
  } catch (error) {
    console.log(`  could not delete ${user.email}: ${(error as Error).message}`);
  }
}
console.log(`\n${users.length} synthetic accounts, ${subscriptionCount} open sandbox subscriptions, ${agencies.length} synthetic agency listings.`);
if (apply) {
  for (const agency of agencies) {
    try {
      await sql`delete from agency_profiles where id = ${agency.id}`;
    } catch (error) {
      console.log(`could not delete listing ${agency.slug}: ${(error as Error).message}`);
    }
  }
} else {
  console.log("Nothing was changed. Run with --apply to cancel the subscriptions and delete these accounts and listings.");
}
await sql.end();
