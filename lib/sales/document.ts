import type { sales } from "@/lib/db/schema/sales";
import type { Product } from "@/lib/domain/constants";
import { euros, splitVat, taxGroup } from "./amounts";
import { sofia } from "./sofia-time";

export type Sale = typeof sales.$inferSelect;

const ITEM: Record<Product, [string, string]> = {
  freelance_model: ["Месечен абонамент MAD. за модел на свободна практика", "MAD. Freelance Model membership, monthly"],
  represented_model: ["Месечен абонамент MAD. за представляван модел", "MAD. Represented Model membership, monthly"],
  mother_agency: ["Месечен абонамент MAD. за агенция майка", "MAD. Mother Agency membership, monthly"],
  photographer: ["Месечен абонамент MAD. за фотограф", "MAD. Photographer membership, monthly"],
  brand_client: ["Месечен абонамент MAD. за бранд или клиент", "MAD. Brand and Client membership, monthly"],
};
export const itemName = (product: Product) => ITEM[product][0];
export const itemNameLatin = (product: Product) => ITEM[product][1];

export const documentNumber = (value: number) => String(value).padStart(10, "0");

/** Annex 18а of Ordinance Н-18, the format for software under Article 52т. The second field is a single space. */
export function qrText(sale: Sale): string {
  const issued = sofia(sale.issuedAt);
  return [sale.shopNumber, " ", sale.orderNumber, sale.chargeId, issued.date, issued.time, euros(sale.amount)].join("*");
}

export interface Line {
  label: string;
  latin: string;
  value: string;
}

/** Everything Article 52о(1) asks for, in the order of its points. */
export function documentContent(sale: Sale) {
  const { seller } = sale;
  const issued = sofia(sale.issuedAt);
  const paid = sofia(sale.paidAt);
  const list = splitVat(sale.listAmount, sale.vatRate);
  const total = splitVat(sale.amount, sale.vatRate);
  const line = (label: string, latin: string, value: string): Line => ({ label, latin, value });
  return {
    title: "Документ за регистриране на продажба",
    titleLatin: "Sale registration document",
    basis: "чл. 52о, ал. 1 от Наредба № Н-18 от 13.12.2006 г.",
    test: !sale.livemode,
    document: [
      line("Номер", "Number", documentNumber(sale.documentNumber)),
      line("Дата и час", "Date and time", `${issued.date} ${issued.time}`),
      line("Поръчка", "Order", sale.orderNumber),
      line("Дата на продажбата", "Date of sale", `${paid.date} ${paid.time}`),
      line("Финансова трансакция", "Payment reference", sale.chargeId),
      line("Електронен магазин", "E-shop number", sale.shopNumber),
    ],
    seller: [
      seller.name, seller.nameLatin, `ЕИК ${seller.uic}`, ...(seller.vatNumber ? [`ИН по ЗДДС ${seller.vatNumber}`] : []), seller.address, seller.email, seller.phone,
    ],
    buyer: sale.buyerName,
    item: {
      name: itemName(sale.product), latin: itemNameLatin(sale.product),
      period: `${sofia(sale.periodStart).date} – ${sofia(sale.periodEnd).date}`,
      group: taxGroup(sale.vatRate), quantity: "1", unitPrice: euros(list.net), value: euros(list.gross),
    },
    totals: [
      ...(sale.listAmount === sale.amount ? [] : [line("Отстъпка с ДДС", "Discount, VAT included", `${euros(sale.amount - sale.listAmount)} EUR`)]),
      line("Данъчна основа", "Net amount", `${euros(total.net)} EUR`),
      line(`ДДС ${sale.vatRate}%`, `VAT ${sale.vatRate}%`, `${euros(total.vat)} EUR`),
      line("Обща сума за плащане", "Total", `${euros(total.gross)} EUR`),
      line("Начин на плащане", "Paid by", "Банкова карта през Stripe / Card through Stripe"),
    ],
    note: sale.vatRate === 0 ? "Не се начислява ДДС на основание чл. 113, ал. 9 от ЗДДС. / No VAT is charged." : "",
    qr: qrText(sale),
  };
}
