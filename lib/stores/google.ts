import "server-only";
import { signJwt } from "./jwt";
import type { StoreStatus, StoreSubscription } from "./types";

const API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SETTINGS = ["GOOGLE_PLAY_PACKAGE_NAME", "GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL", "GOOGLE_PLAY_PRIVATE_KEY"] as const;

export const playStoreConfigured = () => SETTINGS.every((name) => process.env[name]);

interface Purchase {
  subscriptionState: string;
  acknowledgementState?: string;
  testPurchase?: object;
  linkedPurchaseToken?: string;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  lineItems?: Array<{ productId: string; expiryTime?: string; autoRenewingPlan?: { autoRenewEnabled?: boolean } }>;
}

const STATES: Record<string, StoreStatus> = {
  SUBSCRIPTION_STATE_ACTIVE: "active",
  SUBSCRIPTION_STATE_CANCELED: "active",
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: "past_due",
  SUBSCRIPTION_STATE_ON_HOLD: "past_due",
  SUBSCRIPTION_STATE_PAUSED: "past_due",
  SUBSCRIPTION_STATE_PENDING: "pending",
  SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED: "cancelled",
  SUBSCRIPTION_STATE_EXPIRED: "expired",
};

async function accessToken(fetcher: typeof fetch): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt(
    { alg: "RS256" },
    { iss: process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL, scope: "https://www.googleapis.com/auth/androidpublisher", aud: TOKEN_URL, iat: now, exp: now + 300 },
    process.env.GOOGLE_PLAY_PRIVATE_KEY!,
  );
  const response = await fetcher(TOKEN_URL, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }), signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Google sign-in answered ${response.status}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

/** Test purchases cost nothing, so they count only where GOOGLE_PLAY_ALLOW_TEST says so. */
export async function playStoreSubscription(purchaseToken: string, fetcher: typeof fetch = fetch): Promise<StoreSubscription | null> {
  const app = `${API}/${encodeURIComponent(process.env.GOOGLE_PLAY_PACKAGE_NAME!)}`;
  const headers = { authorization: `Bearer ${await accessToken(fetcher)}` };
  const token = encodeURIComponent(purchaseToken);
  const response = await fetcher(`${app}/purchases/subscriptionsv2/tokens/${token}`, { headers, signal: AbortSignal.timeout(10_000) });
  if (response.status === 400 || response.status === 404 || response.status === 410) return null;
  if (!response.ok) throw new Error(`Google Play answered ${response.status}`);
  const purchase = (await response.json()) as Purchase;
  const item = purchase.lineItems?.[0];
  if (!item || (purchase.testPurchase && process.env.GOOGLE_PLAY_ALLOW_TEST !== "true")) return null;
  const expiresAt = item.expiryTime ? new Date(item.expiryTime) : null;
  const willRenew = purchase.subscriptionState !== "SUBSCRIPTION_STATE_CANCELED" && item.autoRenewingPlan?.autoRenewEnabled !== false;
  let status = STATES[purchase.subscriptionState] ?? "expired";
  if (purchase.subscriptionState === "SUBSCRIPTION_STATE_CANCELED" && expiresAt && expiresAt < new Date()) status = "cancelled";
  // Google refunds a purchase that is not acknowledged within three days.
  if (status === "active" && purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING") {
    const done = await fetcher(`${app}/purchases/subscriptions/${encodeURIComponent(item.productId)}/tokens/${token}:acknowledge`, { method: "POST", headers, signal: AbortSignal.timeout(10_000) });
    if (!done.ok) throw new Error(`Google Play did not take the acknowledgement: ${done.status}`);
  }
  return { externalId: purchaseToken, productId: item.productId, accountToken: purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId?.toLowerCase() ?? null, status, expiresAt, willRenew };
}
