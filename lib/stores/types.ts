export const STORES = ["app_store", "play_store"] as const;
export type Store = (typeof STORES)[number];

export type StoreStatus = "active" | "past_due" | "pending" | "cancelled" | "expired" | "refunded";

/** What a store says about one subscription right now. */
export interface StoreSubscription {
  externalId: string;
  productId: string;
  accountToken: string | null;
  status: StoreStatus;
  expiresAt: Date | null;
  willRenew: boolean;
}

export const storeProductId = (product: string) => `mad.${product}.monthly`;
