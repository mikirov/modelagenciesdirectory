import { entity } from "@/lib/entity";

export interface Seller {
  name: string;
  nameLatin: string;
  uic: string;
  vatNumber: string;
  address: string;
  email: string;
  phone: string;
}

/** Copied into every sale, so an old document keeps the details that were true on its day. */
export const currentSeller = (): Seller => ({
  name: `${entity.registeredName} ЕООД`,
  nameLatin: entity.legalName,
  uic: entity.uic,
  vatNumber: entity.vatNumber,
  address: "ул. „Никола Мушанов“ 7, бл. 7, вх. Б, ет. 4, ап. 24, 1330 София, България",
  email: entity.email,
  phone: entity.phone,
});

export const STANDARD_VAT = 20;
export const vatRateOf = (seller: Pick<Seller, "vatNumber">) => (seller.vatNumber ? STANDARD_VAT : 0);

/** Codes of Annex 38 of Ordinance Н-18. Stripe collects the money and pays it out, so it is the payment service provider. */
export const PAYMENT_METHOD = 4;
export const PAYMENT_PROVIDER = "IE3206488LH Stripe Payments Europe, Limited";
export const REFUND_METHOD = 2;
export const SHOP_TYPE = 1;
