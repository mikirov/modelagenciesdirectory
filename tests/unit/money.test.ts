import { describe, expect, test } from "bun:test";
import { amountProblem, CURRENCY_CODES, currencyDecimals, currencyOptions, formatMoney, isCurrency, parseAmount, plainAmount, readTyped, reportTotals, sumAmounts } from "@/lib/domain/money";

/** Intl separates code and number with a no-break space. */
const plain = (value: string) => value.replace(/ /g, " ");

describe("currencies", () => {
  test("ISO 4217 decimals, not the rounded ones browsers use for display", () => {
    expect(["EUR", "JPY", "KWD", "ISK", "HUF", "TND", "XOF", "CLP"].map(currencyDecimals)).toEqual([2, 0, 3, 0, 2, 3, 0, 0]);
  });
  test("the list has no doubles, only real codes, and a name for each", () => {
    expect(new Set(CURRENCY_CODES).size).toBe(CURRENCY_CODES.length);
    expect(CURRENCY_CODES.every((code) => /^[A-Z]{3}$/.test(code))).toBe(true);
    expect(isCurrency("eur")).toBe(false);
    expect(isCurrency("XXX")).toBe(false);
    expect(() => currencyDecimals("XXX")).toThrow("bad_currency");
    expect(currencyOptions().find((item) => item.value === "EUR")!.label).toBe("EUR, Euro");
  });
});

describe("amounts", () => {
  test("plain numbers only", () => {
    for (const good of ["0", "1250", "1250.5", "1250.50", "999999999999.99"]) expect(amountProblem(good, "EUR")).toBeNull();
    for (const bad of ["", "-1", "+1", "1,250", "1 250", "€5", "1e5", "1.", ".5", "NaN", "Infinity", "0x10", "1.2.3", "1000000000000", "٣"]) expect(amountProblem(bad, "EUR")).toBe("bad_amount");
  });
  test("too many decimals are refused, never rounded", () => {
    expect(amountProblem("10.001", "EUR")).toBe("bad_precision");
    expect(amountProblem("10.5", "JPY")).toBe("bad_precision");
    expect(amountProblem("10.125", "KWD")).toBeNull();
    expect(amountProblem("10.1255", "KWD")).toBe("bad_precision");
    expect(amountProblem("10", "ABC")).toBe("bad_currency");
    expect(() => parseAmount("10.001", "EUR", "grossAmount")).toThrow("invalid");
    expect(() => parseAmount("10.001", "EUR")).toThrow("bad_precision");
  });
  test("a comma from a phone keyboard is a decimal point only when that is certain", () => {
    expect(readTyped(" 1250,5 ")).toBe("1250.5");
    expect(readTyped("1250,50")).toBe("1250.50");
    expect(readTyped("1,250")).toBe("1,250");
    expect(readTyped("1.250,50")).toBe("1.250,50");
  });
  test("sums are exact where floating point is not", () => {
    expect(sumAmounts(["0.1", "0.2"]).toString()).toBe("0.3");
    expect(sumAmounts(Array.from({ length: 1000 }, () => "0.01")).toString()).toBe("10");
    expect(sumAmounts(["999999999999.999", "0.001"]).toString()).toBe("1000000000000");
    expect(sumAmounts([]).toString()).toBe("0");
  });
  test("totals keep outstanding and net apart", () => {
    const totals = reportTotals({ gross: "4200", invoiced: "3000.10", received: "1000.05", deductions: ["840", "420.35"] });
    expect([totals.deductions, totals.outstanding, totals.net].map(String)).toEqual(["1260.35", "2000.05", "2939.65"]);
  });
  test("shown with the code and the currency's own decimals", () => {
    expect(plain(formatMoney("1250.500", "EUR"))).toBe("EUR 1,250.50");
    expect(plain(formatMoney("1250.000", "JPY"))).toBe("JPY 1,250");
    expect(plain(formatMoney("1.5", "KWD"))).toBe("KWD 1.500");
    expect(plain(formatMoney("999999999999.99", "HUF"))).toBe("HUF 999,999,999,999.99");
    expect(plainAmount("1000.100", "EUR")).toBe("1000.10");
  });
});
