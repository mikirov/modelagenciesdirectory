/** Euro cents to "€5.99". For subscription prices only; reports use lib/domain/money. */
export const formatPrice = (cents: number, locale = "en") =>
  new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(cents / 100);
