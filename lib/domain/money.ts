import Decimal from "decimal.js";
import type { ErrorCode } from "./errors";
import { DomainError, invalidField } from "./errors";

/**
 * Exact money. Amounts travel as strings ("1250.50") and are calculated with
 * decimal.js, never as floating-point numbers. Pure, so the report form and the
 * server use the very same rules.
 */

/**
 * ISO 4217 codes for money people are paid in, grouped by how many decimals the
 * standard gives them. Fund codes, metals and test codes are left out. BGN and
 * HRK were replaced by the euro but stay, because older bookings were paid in them.
 */
const DECIMALS: Record<0 | 2 | 3, string> = {
  0: "BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF",
  2:
    "AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BGN BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CNY COP CRC CUP CVE CZK DKK DOP DZD " +
    "EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD " +
    "MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD " +
    "SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD UYU UZS VES WST XCD XCG YER ZAR ZMW ZWG",
  3: "BHD IQD JOD KWD LYD OMR TND",
};
const decimalsOf = new Map<string, number>(Object.entries(DECIMALS).flatMap(([digits, codes]) => codes.split(" ").map((code) => [code, Number(digits)] as const)));

export const CURRENCY_CODES: readonly string[] = [...decimalsOf.keys()].sort();
export const isCurrency = (code: string): boolean => decimalsOf.has(code);

export function currencyDecimals(code: string): number {
  const digits = decimalsOf.get(code);
  if (digits === undefined) throw new DomainError("bad_currency");
  return digits;
}

export function currencyOptions(locale = "en") {
  const names = new Intl.DisplayNames([locale], { type: "currency" });
  return CURRENCY_CODES.map((value) => ({ value, label: `${value}, ${names.of(value) ?? value}` }));
}

/** The database keeps 12 digits before the decimal point. */
const AMOUNT = /^\d{1,12}(?:\.(\d+))?$/;

/** What is wrong with a typed amount, or null. Signs, spaces, symbols and thousands separators are refused, not guessed. */
export function amountProblem(value: string, currency: string): ErrorCode | null {
  if (!isCurrency(currency)) return "bad_currency";
  const match = AMOUNT.exec(value);
  if (!match) return "bad_amount";
  return (match[1]?.length ?? 0) > currencyDecimals(currency) ? "bad_precision" : null;
}

/** Give the field name to report the problem next to that field. */
export function parseAmount(value: string, currency: string, field?: string): Decimal {
  const problem = amountProblem(value, currency);
  if (problem) throw field ? invalidField(field, problem) : new DomainError(problem);
  return new Decimal(value);
}

/**
 * For typing only. Many phone keyboards offer a comma instead of a point, so
 * "1250,5" is read as "1250.5". "1,250" stays as it is and is refused: it could
 * mean either one thousand two hundred and fifty or one and a quarter.
 */
export function readTyped(value: string): string {
  const text = value.trim();
  return /^\d+,\d{1,2}$/.test(text) ? text.replace(",", ".") : text;
}

export const sumAmounts = (values: Array<Decimal | string>): Decimal => values.reduce<Decimal>((sum, value) => sum.plus(value), new Decimal(0));

/** Plain text with exactly the decimals of the currency, as stored in report versions. */
export const plainAmount = (value: Decimal | string, currency: string): string => new Decimal(value).toFixed(currencyDecimals(currency));

/** "EUR 1,250.50". Always the code, because several currencies share a symbol. The amount is never converted. */
export function formatMoney(value: Decimal | string, currency: string, locale = "en"): string {
  const digits = currencyDecimals(currency);
  const format = new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "code", minimumFractionDigits: digits, maximumFractionDigits: digits });
  // Passed as text: Intl reads decimal text exactly, without going through a float.
  return format.format(new Decimal(value).toFixed(digits) as `${number}`);
}

export interface Totals {
  deductions: Decimal;
  outstanding: Decimal;
  net: Decimal;
}

/**
 * The two sums every report has to satisfy. Outstanding compares the invoice
 * with the money received. Net compares the booking with what was taken off.
 * Neither replaces the other.
 */
export function reportTotals(amounts: { gross: Decimal | string; invoiced: Decimal | string; received: Decimal | string; deductions: Array<Decimal | string> }): Totals {
  const deductions = sumAmounts(amounts.deductions);
  return { deductions, outstanding: new Decimal(amounts.invoiced).minus(amounts.received), net: new Decimal(amounts.gross).minus(deductions) };
}
