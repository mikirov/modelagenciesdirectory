import { euros, splitVat } from "./amounts";
import { documentNumber, itemName, type Sale } from "./document";
import { PAYMENT_METHOD, PAYMENT_PROVIDER, REFUND_METHOD, SHOP_TYPE } from "./seller";
import { sofia } from "./sofia-time";
import { windows1251 } from "./windows-1251";

export interface OrderRefund {
  orderNumber: string;
  amount: number;
  refundedAt: Date;
}
export interface AuditMonth {
  month: string;
  uic: string;
  shopNumber: string;
  domain: string;
  createdOn: string;
  sales: Sale[];
  refunds: OrderRefund[];
}

const escape = (value: string) => value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]!);
const tag = (name: string, value: string | number) => `<${name}>${escape(String(value))}</${name}>`;
const group = (name: string, children: string[]) => `<${name}>\n${children.join("\n")}\n</${name}>`;

function order(sale: Sale): string {
  const list = splitVat(sale.listAmount, sale.vatRate);
  const total = splitVat(sale.amount, sale.vatRate);
  return group("orderenum", [
    tag("ord_n", sale.orderNumber),
    tag("ord_d", sofia(sale.paidAt).date),
    tag("doc_n", documentNumber(sale.documentNumber)),
    tag("doc_date", sofia(sale.issuedAt).date),
    group("art", [group("artenum", [
      tag("art_name", itemName(sale.product)), tag("art_quant", "1.00"), tag("art_price", euros(list.net)),
      tag("art_vat_rate", sale.vatRate), tag("art_vat", euros(list.vat)), tag("art_sum", euros(list.gross)),
    ])]),
    tag("ord_total1", euros(list.net)),
    tag("ord_disc", euros(list.net - total.net)),
    tag("ord_vat", euros(total.vat)),
    tag("ord_total2", euros(total.gross)),
    tag("paym", PAYMENT_METHOD),
    tag("pos_n", ""),
    tag("trans_n", sale.chargeId),
    tag("proc_id", PAYMENT_PROVIDER),
  ]);
}

/** One line for each order: Annex 38 counts returned orders, not separate repayments. */
export function refundsByOrder(refunds: OrderRefund[]): OrderRefund[] {
  const orders = new Map<string, OrderRefund>();
  for (const refund of refunds) {
    const known = orders.get(refund.orderNumber);
    orders.set(refund.orderNumber, known
      ? { ...known, amount: known.amount + refund.amount, refundedAt: refund.refundedAt > known.refundedAt ? refund.refundedAt : known.refundedAt }
      : refund);
  }
  return [...orders.values()];
}

/** The standardised audit file of Annex 38, for Article 52т(2). Its schema has no form for a month without a sale. */
export function auditXml(input: AuditMonth): Buffer {
  if (input.sales.length === 0) throw new Error("The audit file needs at least one sale.");
  const refunds = refundsByOrder(input.refunds);
  const [year, month] = input.month.split("-") as [string, string];
  return windows1251(`<?xml version="1.0" encoding="windows-1251"?>\n${group("audit", [
    tag("eik", input.uic), tag("e_shop_n", input.shopNumber), tag("domain_name", input.domain), tag("e_shop_type", SHOP_TYPE),
    tag("creation_date", input.createdOn), tag("mon", month), tag("god", year),
    group("order", input.sales.map(order)),
    tag("r_ord", refunds.length),
    ...(refunds.length === 0 ? [] : [group("rorder", refunds.map((refund) => group("rorderenum", [
      tag("r_ord_n", refund.orderNumber), tag("r_amount", euros(refund.amount)), tag("r_date", sofia(refund.refundedAt).date), tag("r_paym", REFUND_METHOD),
    ])))]),
    tag("r_total", euros(refunds.reduce((sum, refund) => sum + refund.amount, 0))),
  ])}\n`);
}
