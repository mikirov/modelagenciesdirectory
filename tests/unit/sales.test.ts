import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import jsQR from "jsqr";
import { encode } from "uqr";
import { validateXML } from "xmllint-wasm";
import { DEFAULT_PRICES, PRODUCTS } from "@/lib/domain/constants";
import { euros, splitVat } from "@/lib/sales/amounts";
import { auditXml, type AuditMonth } from "@/lib/sales/audit-file";
import { documentContent, documentNumber, itemName, qrText, type Sale } from "@/lib/sales/document";
import { salePdf } from "@/lib/sales/pdf";
import { currentSeller, vatRateOf } from "@/lib/sales/seller";
import { isMonth, monthBounds, shiftMonth, sofia } from "@/lib/sales/sofia-time";
import { windows1251 } from "@/lib/sales/windows-1251";

const sale = (overrides: Partial<Sale> = {}): Sale => ({
  id: "00000000-0000-4000-8000-000000000001", documentNumber: 1, orderNumber: "MAD-00000001", shopNumber: "RF0000001", stripeInvoiceId: "in_1", chargeId: "ch_3SyntheticCharge1", userId: "user_1",
  product: "represented_model", livemode: true, buyerName: "Мария Синтетична", seller: currentSeller(), listAmount: 1200, amount: 1200, vatRate: 20,
  periodStart: new Date("2026-12-29T07:21:50Z"), periodEnd: new Date("2027-01-29T07:21:50Z"), paidAt: new Date("2026-12-29T07:21:50Z"), issuedAt: new Date("2026-12-29T07:21:51Z"), ...overrides,
});
const month = (overrides: Partial<AuditMonth> = {}): AuditMonth => ({ month: "2026-12", uic: "208665737", shopNumber: "RF0000001", domain: "modelagenciesdirectory.com", createdOn: "2027-01-01", sales: [sale()], refunds: [], ...overrides });

const decode = (data: Uint8Array) => new TextDecoder("windows-1251").decode(data);
/** The official schema and sample come as windows-1251, which this validator reads only as UTF-8 text. */
const asUtf8 = (data: Uint8Array) => decode(data).replace(/encoding="windows-1251"/i, 'encoding="UTF-8"');
const official = (name: string) => asUtf8(readFileSync(`tests/fixtures/nra/${name}`));
const check = (xml: string) => validateXML({ xml: [{ fileName: "audit.xml", contents: xml }], schema: [{ fileName: "dec_audit.xsd", contents: official("dec_audit.xsd") }] });
const field = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, "g"))].map((match) => match[1]);

describe("amounts", () => {
  test("VAT is taken out of the price each membership is sold at", () => {
    expect(PRODUCTS.map((product) => splitVat(DEFAULT_PRICES[product]!, 20))).toEqual(PRODUCTS.map((product) => (DEFAULT_PRICES[product] === 1200 ? { net: 1000, vat: 200, gross: 1200 } : { net: 1200, vat: 240, gross: 1440 })));
  });
  test("net and VAT always add up to the price, for every amount", () => {
    for (let gross = 1; gross <= 20_000; gross += 1) {
      const { net, vat } = splitVat(gross, 20);
      if (net + vat !== gross || Math.abs(vat - gross / 6) > 0.5) throw new Error(`Wrong at ${gross}`);
    }
    expect(splitVat(1200, 0)).toEqual({ net: 1200, vat: 0, gross: 1200 });
  });
  test("amounts have two decimals and a point", () => {
    expect([0, 5, 120, 1200, 123456, -240].map(euros)).toEqual(["0.00", "0.05", "1.20", "12.00", "1234.56", "-2.40"]);
  });
  test("without a VAT number no VAT is charged", () => {
    expect(vatRateOf({ vatNumber: "" })).toBe(0);
    expect(vatRateOf({ vatNumber: "BG208665737" })).toBe(20);
  });
});

describe("Sofia time", () => {
  test("a payment just after midnight in Sofia belongs to the new month", () => {
    expect(sofia(new Date("2026-12-31T21:59:59Z"))).toEqual({ date: "2026-12-31", time: "23:59:59", month: "2026-12" });
    expect(sofia(new Date("2026-12-31T22:00:00Z"))).toEqual({ date: "2027-01-01", time: "00:00:00", month: "2027-01" });
  });
  test("months follow summer time", () => {
    expect(monthBounds("2026-10")).toEqual({ from: new Date("2026-09-30T21:00:00Z"), to: new Date("2026-10-31T22:00:00Z") });
    expect(monthBounds("2027-03")).toEqual({ from: new Date("2027-02-28T22:00:00Z"), to: new Date("2027-03-31T21:00:00Z") });
    expect([shiftMonth("2027-01", -1), shiftMonth("2026-12", 1)]).toEqual(["2026-12", "2027-01"]);
    expect(["2026-12", "2026-13", "../x", "2026-1"].map(isMonth)).toEqual([true, false, false, false]);
  });
});

describe("the sale document, Article 52о(1)", () => {
  test("has every required detail", () => {
    const content = documentContent(sale());
    const value = (label: string) => [...content.document, ...content.totals].find((line) => line.label === label)?.value;
    expect(content.title).toBe("Документ за регистриране на продажба");
    expect(value("Номер")).toBe("0000000001");
    expect(value("Дата и час")).toBe("2026-12-29 09:21:51");
    expect(content.seller.join("\n")).toContain("ЕИК 208665737");
    expect(content.seller).toEqual(expect.arrayContaining(["Велиш Модел Мениджмънт ЕООД", "support@modelagenciesdirectory.com", "+359 88 5835499"]));
    expect(content.seller.join("\n")).toContain("1330 София");
    expect(value("Поръчка")).toBe("MAD-00000001");
    expect(value("Финансова трансакция")).toBe("ch_3SyntheticCharge1");
    expect(content.item).toMatchObject({ name: "Месечен абонамент MAD. за представляван модел", group: "Б", quantity: "1", unitPrice: "10.00", value: "12.00" });
    expect([value("Данъчна основа"), value("ДДС 20%"), value("Обща сума за плащане")]).toEqual(["10.00 EUR", "2.00 EUR", "12.00 EUR"]);
    expect(value("Начин на плащане")).toContain("карта");
  });
  test("numbers have ten digits", () => {
    expect([1, 42, 9_999_999_999].map(documentNumber)).toEqual(["0000000001", "0000000042", "9999999999"]);
  });
  test("every membership has its own Bulgarian name that fits the file", () => {
    const names = PRODUCTS.map(itemName);
    expect(new Set(names).size).toBe(5);
    expect(names.every((name) => name.length <= 200 && windows1251(name).length === name.length)).toBe(true);
  });
  test("a seller without VAT uses group А and says why", () => {
    const content = documentContent(sale({ vatRate: 0, seller: { ...currentSeller(), vatNumber: "" } }));
    expect(content.item).toMatchObject({ group: "А", unitPrice: "12.00" });
    expect(content.note).toContain("чл. 113, ал. 9");
    expect(content.seller.join()).not.toContain("ЗДДС");
  });
  test("a test payment is marked", () => {
    expect([documentContent(sale()).test, documentContent(sale({ livemode: false })).test]).toEqual([false, true]);
  });
});

describe("the QR code, Annex 18а", () => {
  test("has the seven fields in their order, in plain ASCII", () => {
    expect(qrText(sale())).toBe("RF0000001* *MAD-00000001*ch_3SyntheticCharge1*2026-12-29*09:21:51*12.00");
    expect(qrText(sale())).toMatch(/^[\x20-\x7e]+$/);
  });
  test("a scanner reads the same text back", () => {
    const { data, size } = encode(qrText(sale()), { ecc: "M", border: 4 });
    const scale = 4, width = size * scale;
    const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
    for (let y = 0; y < width; y += 1) for (let x = 0; x < width; x += 1) if (data[Math.floor(y / scale)]![Math.floor(x / scale)]) pixels.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    expect(jsQR(pixels, width, width)?.data).toBe(qrText(sale()));
  });
});

test("the PDF is one page with the document's fonts inside", async () => {
  const pdf = (await salePdf(sale())).toString("latin1");
  expect(pdf.startsWith("%PDF-")).toBe(true);
  expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);
  expect(pdf).toContain("Inter-Regular");
  expect(pdf).not.toContain("Helvetica");
});

describe("the monthly file, Annex 38", () => {
  test("the official sample passes the official schema, so the check itself works", async () => {
    expect((await check(official("sample.xml"))).valid).toBe(true);
    expect((await check(official("sample.xml").replace("<mon>04</mon>", "<mon>4</mon>"))).valid).toBe(false);
  });
  test("a month with all five memberships, a discount and refunds is valid", async () => {
    const sold = PRODUCTS.map((product, index) => sale({ product, documentNumber: index + 1, orderNumber: `MAD-0000000${index + 1}`, chargeId: `ch_${index + 1}`, listAmount: DEFAULT_PRICES[product]!, amount: DEFAULT_PRICES[product]! }));
    sold.push(sale({ documentNumber: 6, orderNumber: "MAD-00000006", chargeId: "ch_6", listAmount: 1200, amount: 600 }));
    const xml = auditXml(month({ sales: sold, refunds: [
      { orderNumber: "MAD-00000001", amount: 300, refundedAt: new Date("2026-12-30T10:00:00Z") }, { orderNumber: "MAD-00000001", amount: 900, refundedAt: new Date("2026-12-31T21:30:00Z") },
      { orderNumber: "MAD-00000005", amount: 1440, refundedAt: new Date("2026-12-30T10:00:00Z") },
    ] }));
    const result = await check(asUtf8(xml));
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    const text = decode(xml);
    expect(text.startsWith('<?xml version="1.0" encoding="windows-1251"?>')).toBe(true);
    expect(field(text, "doc_n")).toEqual(["0000000001", "0000000002", "0000000003", "0000000004", "0000000005", "0000000006"]);
    expect(field(text, "ord_total2").slice(0, 5)).toEqual(PRODUCTS.map((product) => euros(DEFAULT_PRICES[product]!)));
    expect([field(text, "ord_total1")[5], field(text, "ord_disc")[5], field(text, "ord_vat")[5], field(text, "ord_total2")[5]]).toEqual(["10.00", "5.00", "1.00", "6.00"]);
    expect(field(text, "r_ord")).toEqual(["2"]);
    expect(field(text, "r_ord_n")).toEqual(["MAD-00000001", "MAD-00000005"]);
    expect(field(text, "r_amount")).toEqual(["12.00", "14.40"]);
    expect(field(text, "r_date")).toEqual(["2026-12-31", "2026-12-30"]);
    expect(field(text, "r_total")).toEqual(["26.40"]);
  });
  test("each order adds up: net without the discount, plus VAT, is the total", () => {
    const text = decode(auditXml(month({ sales: [[1200, 1200], [1440, 1440], [1200, 599], [1440, 1]].map(([listAmount, amount], index) => sale({ documentNumber: index + 1, listAmount, amount })) })));
    const cents = (name: string) => field(text, name).map((value) => Math.round(Number(value) * 100));
    cents("ord_total2").forEach((total, index) => expect(cents("ord_total1")[index]! - cents("ord_disc")[index]! + cents("ord_vat")[index]!).toBe(total));
    cents("art_sum").forEach((total, index) => expect(cents("art_price")[index]! + cents("art_vat")[index]!).toBe(total));
  });
  test("a month without refunds is valid too", async () => {
    const xml = auditXml(month());
    expect((await check(asUtf8(xml))).valid).toBe(true);
    expect(field(decode(xml), "r_total")).toEqual(["0.00"]);
    expect(decode(xml)).not.toContain("<rorder>");
  });
  test("a month without a sale has no file, because the schema has no form for it", () => {
    expect(() => auditXml(month({ sales: [] }))).toThrow("at least one sale");
  });
});
