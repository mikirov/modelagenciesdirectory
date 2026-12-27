import "server-only";
import { claimsOf, signJwt } from "./jwt";
import type { StoreStatus, StoreSubscription } from "./types";

const HOSTS = { live: "https://api.storekit.apple.com", sandbox: "https://api.storekit-sandbox.apple.com" };
const SETTINGS = ["APPLE_IAP_ISSUER_ID", "APPLE_IAP_KEY_ID", "APPLE_IAP_PRIVATE_KEY", "APPLE_IAP_BUNDLE_ID"] as const;

export const appStoreConfigured = () => SETTINGS.every((name) => process.env[name]);

interface Transaction { originalTransactionId: string; bundleId: string; productId: string; expiresDate?: number; appAccountToken?: string; revocationDate?: number }
interface Statuses { data?: Array<{ lastTransactions: Array<{ originalTransactionId: string; status: number; signedTransactionInfo: string; signedRenewalInfo: string }> }> }

const STATUSES: Record<number, StoreStatus> = { 1: "active", 2: "expired", 3: "past_due", 4: "past_due", 5: "refunded" };

function token(): string {
  const now = Math.floor(Date.now() / 1000);
  return signJwt(
    { alg: "ES256", kid: process.env.APPLE_IAP_KEY_ID! },
    { iss: process.env.APPLE_IAP_ISSUER_ID, iat: now, exp: now + 300, aud: "appstoreconnect-v1", bid: process.env.APPLE_IAP_BUNDLE_ID },
    process.env.APPLE_IAP_PRIVATE_KEY!,
  );
}

/** Test purchases cost nothing, so they count only where APPLE_IAP_ALLOW_SANDBOX says so. */
export async function appStoreSubscription(transactionId: string, fetcher: typeof fetch = fetch): Promise<StoreSubscription | null> {
  if (!/^\d{6,32}$/.test(transactionId)) return null;
  const hosts = process.env.APPLE_IAP_ALLOW_SANDBOX === "true" ? [HOSTS.live, HOSTS.sandbox] : [HOSTS.live];
  for (const host of hosts) {
    const response = await fetcher(`${host}/inApps/v1/subscriptions/${transactionId}`, { headers: { authorization: `Bearer ${token()}` }, signal: AbortSignal.timeout(10_000) });
    if (response.status === 404 || (response.status === 401 && host === HOSTS.live && hosts.length > 1)) continue;
    if (!response.ok) throw new Error(`App Store answered ${response.status}`);
    const answer = (await response.json()) as Statuses;
    for (const item of answer.data?.flatMap((group) => group.lastTransactions) ?? []) {
      const transaction = claimsOf<Transaction>(item.signedTransactionInfo);
      if (transaction.bundleId !== process.env.APPLE_IAP_BUNDLE_ID) continue;
      const renewal = claimsOf<{ autoRenewStatus?: number }>(item.signedRenewalInfo);
      return {
        externalId: transaction.originalTransactionId,
        productId: transaction.productId,
        accountToken: transaction.appAccountToken?.toLowerCase() ?? null,
        status: transaction.revocationDate ? "refunded" : (STATUSES[item.status] ?? "expired"),
        expiresAt: transaction.expiresDate ? new Date(transaction.expiresDate) : null,
        willRenew: renewal.autoRenewStatus === 1,
      };
    }
  }
  return null;
}
