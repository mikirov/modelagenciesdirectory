export interface Amounts {
  net: number;
  vat: number;
  gross: number;
}

/** VAT contained in a price that includes it, in cents (ЗДДС, Article 67(2)). */
export function splitVat(gross: number, rate: number): Amounts {
  const vat = Math.round((gross * rate) / (100 + rate));
  return { net: gross - vat, vat, gross };
}

export const euros = (cents: number): string => {
  const digits = String(Math.abs(cents)).padStart(3, "0");
  return `${cents < 0 ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
};

/** Tax groups of Article 27(1): А for no VAT, Б for the standard rate. */
export const taxGroup = (rate: number): "А" | "Б" => (rate === 0 ? "А" : "Б");
