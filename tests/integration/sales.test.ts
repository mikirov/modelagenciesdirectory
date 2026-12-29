import { afterAll, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { readFileSync } from "node:fs";
import Stripe from "stripe";
import { validateXML } from "xmllint-wasm";
import { schema } from "@/lib/db";
import { handleWebhook } from "@/lib/domain/billing";
import { DEFAULT_PRICES, lookupKey, PRODUCTS, ROLE_PRODUCT, type MemberRole, type Product } from "@/lib/domain/constants";
import { runDaily } from "@/lib/domain/daily";
import { documentsOf, openAuditFile, openSaleDocument, prepareAuditFile, recheckRefunds, recoverSales, registerSale, salesOverview } from "@/lib/domain/sales";
import { getStorage } from "@/lib/files/storage";
import { euros } from "@/lib/sales/amounts";
import { shiftMonth, sofia } from "@/lib/sales/sofia-time";
import { setStripe } from "@/lib/stripe";
import { FakeStripe } from "../fake-stripe";
import { actorFor, call, db, makeModel, makeUser, outcome, reset, setSetting } from "./setup";

interface Message { to: string; subject: string; text: string; attachments?: Array<{ filename: string; content: Buffer; contentType: string }> }
const sent: Message[] = [];
let mailWorks = true;
mock.module("nodemailer", () => ({
  createTransport: () => ({
    sendMail: async (message: Message) => {
      if (!mailWorks) throw new Error("synthetic failure");
      sent.push(message);
    },
  }),
}));
const MAIL = { SMTP_HOST: "smtp.invalid", SMTP_USER: "mad@example.org", SMTP_PASSWORD: "synthetic", TEAM_EMAIL: "team@mad-synthetic.eu", SITE_URL: "https://modelagenciesdirectory.com" };
const before = Object.fromEntries(Object.keys(MAIL).map((name) => [name, process.env[name]]));

const PORT = 12996;
const fake = new FakeStripe({ port: PORT, secret: "whsec_synthetic" });
beforeAll(async () => {
  Object.assign(process.env, MAIL);
  await fake.listen();
});
afterAll(async () => {
  for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  setStripe(null);
  await fake.close();
});
beforeEach(async () => {
  await reset();
  Object.assign(fake, { prices: [], refunds: [], invoices: [], events: [] });
  for (const store of [fake.sessions, fake.charges, fake.subscriptions]) store.clear();
  for (const product of PRODUCTS) fake.addPrice(lookupKey(product), DEFAULT_PRICES[product]!);
  setStripe(new Stripe("sk_test_synthetic", { host: "localhost", port: PORT, protocol: "http" }));
  await setSetting("sales.shop_number", "RF0000001");
  sent.length = 0;
  mailWorks = true;
});

const roleOf = (product: Product) => (Object.keys(ROLE_PRODUCT) as MemberRole[]).find((role) => ROLE_PRODUCT[role] === product)!;
const deliver = (type: string, object: Record<string, unknown>, eventId?: string) => {
  const { body, signature } = fake.sign(type, object, eventId);
  return handleWebhook(db, body, signature);
};
const documents = () => sent.filter((message) => message.attachments?.some((file) => file.contentType === "application/pdf"));
const allSales = () => db.select().from(schema.sales).orderBy(schema.sales.documentNumber);

async function subscriber(product: Product = "represented_model") {
  const user = await makeUser({ roles: [roleOf(product)], paid: false });
  const email = `${user}@mad-synthetic.eu`;
  await db.update(schema.users).set({ email }).where(eq(schema.users.id, user));
  await call(user, "POST", "/billing/checkout", { product, startNow: true });
  const [customer] = await db.select().from(schema.stripeCustomers).where(eq(schema.stripeCustomers.userId, user));
  const price = fake.prices.find((item) => item.lookup_key === lookupKey(product))!;
  const subscription = fake.addSubscription(customer!.customerId, { userId: user, product }, "active", price);
  return { user, email, subscription, invoice: fake.invoices[0]! };
}
async function paid(product?: Product) {
  const member = await subscriber(product);
  await deliver("invoice.paid", member.invoice);
  sent.splice(0, sent.length, ...documents());
  return { ...member, sale: (await allSales()).find((sale) => sale.userId === member.user)! };
}
const official = new TextDecoder("windows-1251").decode(readFileSync("tests/fixtures/nra/dec_audit.xsd")).replace(/encoding="windows-1251"/i, 'encoding="UTF-8"');
async function readAudit(data: Buffer) {
  const text = new TextDecoder("windows-1251").decode(data);
  const { valid, errors } = await validateXML({ xml: [{ fileName: "audit.xml", contents: text.replace('encoding="windows-1251"', 'encoding="UTF-8"') }], schema: [{ fileName: "dec_audit.xsd", contents: official }] });
  expect(errors).toEqual([]);
  expect(valid).toBe(true);
  return (name: string) => [...text.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, "g"))].map((match) => match[1]);
}

describe("a card payment", () => {
  test("each of the five memberships gets the next number, a stored document and one email", async () => {
    for (const product of PRODUCTS) await paid(product);
    const sales = await allSales();
    expect(sales.map((sale) => sale.documentNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(sales.map((sale) => [sale.product, sale.amount, sale.vatRate])).toEqual(PRODUCTS.map((product) => [product, DEFAULT_PRICES[product]!, 20]));
    expect(new Set(sales.map((sale) => sale.orderNumber)).size).toBe(5);
    expect(sales.map((sale) => sale.chargeId).sort()).toEqual([...fake.charges.keys()].sort());
    const stored = await db.select().from(schema.saleDocuments);
    expect(stored).toHaveLength(5);
    expect(stored.every((row) => row.emailedAt && row.storageKey.startsWith(`sales/${sofia(new Date()).month}/`))).toBe(true);
  });

  test("the email goes to the member with the same PDF that is stored encrypted", async () => {
    const { user, email, sale } = await paid();
    expect(documents()).toHaveLength(1);
    const [message] = documents();
    expect(message!.to).toBe(email);
    expect(message!.subject).not.toMatch(/invoice|payment|membership/i);
    expect(message!.text).toContain("€12.00");
    expect(message!.attachments![0]!.filename).toBe("MAD-0000000001.pdf");
    const opened = await openSaleDocument(db, await actorFor(user), sale.id);
    expect(opened.data.equals(message!.attachments![0]!.content)).toBe(true);
    expect(opened.data.subarray(0, 5).toString()).toBe("%PDF-");
    const [row] = await db.select().from(schema.saleDocuments);
    expect(Buffer.from(await getStorage().get(row!.storageKey)).includes("%PDF-")).toBe(false);
    expect((await documentsOf(db, user)).get(sale.stripeInvoiceId)).toBe(sale.id);
  });

  test("a renewal is a sale of its own", async () => {
    const { subscription } = await paid();
    await deliver("invoice.paid", fake.addInvoice(subscription, { amount: 1200 }));
    const sales = await allSales();
    expect(sales.map((sale) => sale.documentNumber)).toEqual([1, 2]);
    expect(sales[0]!.orderNumber).not.toBe(sales[1]!.orderNumber);
    expect(documents()).toHaveLength(2);
  });

  test("the same payment reported again changes nothing", async () => {
    const { invoice } = await paid();
    await deliver("invoice.paid", invoice);
    const { body, signature } = fake.sign("invoice.paid", invoice, "evt_same");
    await handleWebhook(db, body, signature);
    await handleWebhook(db, body, signature);
    expect(await allSales()).toHaveLength(1);
    expect(documents()).toHaveLength(1);
  });

  test("payments at the same moment get numbers without gaps or repeats", async () => {
    const members = [];
    for (let index = 0; index < 8; index += 1) members.push(await subscriber());
    await Promise.all([...members, ...members].map(({ invoice }) => registerSale(db, invoice.id as string)));
    expect((await allSales()).map((sale) => sale.documentNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(documents()).toHaveLength(8);
  });

  test("a failed email is tried again with the same document and number", async () => {
    const { invoice } = await subscriber();
    mailWorks = false;
    expect(await outcome(deliver("invoice.paid", invoice, "evt_mail"))).toBe("mail_failed");
    const [first] = await db.select().from(schema.saleDocuments);
    expect(first!.emailedAt).toBeNull();
    mailWorks = true;
    expect(await deliver("invoice.paid", invoice, "evt_mail")).toBe("duplicate");
    const [second] = await db.select().from(schema.saleDocuments);
    expect(second).toMatchObject({ sha256: first!.sha256, emailedAt: expect.any(Date) });
    expect(await allSales()).toHaveLength(1);
    expect(documents()).toHaveLength(1);
  });

  test("a bucket that is down delays the document but not the membership", async () => {
    const { user, invoice } = await subscriber();
    const put = spyOn(getStorage(), "put").mockRejectedValueOnce(new Error("bucket down"));
    await expect(deliver("invoice.paid", invoice, "evt_bucket")).rejects.toThrow("bucket down");
    put.mockRestore();
    expect((await actorFor(user)).activeRoles).toEqual(["represented_model"]);
    expect(documents()).toHaveLength(0);
    await deliver("invoice.paid", invoice, "evt_bucket");
    expect(documents()).toHaveLength(1);
    expect((await allSales()).map((sale) => sale.documentNumber)).toEqual([1]);
  });

  test("the guardian receives the document of a member under 18", async () => {
    const { user, invoice } = await subscriber();
    await makeModel(user, `${new Date().getFullYear() - 16}-01-01`);
    const guardian = await makeUser();
    await db.update(schema.users).set({ email: "guardian@mad-synthetic.eu" }).where(eq(schema.users.id, guardian));
    await db.insert(schema.guardianRelationships).values({ minorUserId: user, guardianUserId: guardian, guardianName: "Synthetic Guardian", guardianEmail: "guardian@mad-synthetic.eu", relationship: "parent", status: "verified" });
    await deliver("invoice.paid", invoice);
    expect(documents().map((message) => message.to)).toEqual(["guardian@mad-synthetic.eu"]);
  });
});

describe("what gets no document", () => {
  test("nothing is issued before the number from НАП is entered, and checkout stays as it was", async () => {
    await db.delete(schema.platformSettings);
    const { invoice } = await subscriber();
    await deliver("invoice.paid", invoice);
    expect(await allSales()).toHaveLength(0);
    expect([...fake.sessions.values()][0]!.allowed_payment_method_types).toBeUndefined();
    expect([await recoverSales(db), await recheckRefunds(db), await prepareAuditFile(db)]).toEqual([0, 0, 0]);
  });
  test("with the number, checkout takes cards only", async () => {
    await subscriber();
    expect(Object.values([...fake.sessions.values()][0]!.allowed_payment_method_types as object)).toEqual(["card"]);
  });
  test("a free invoice is not a sale", async () => {
    const { subscription } = await paid();
    await deliver("invoice.paid", fake.addInvoice(subscription, { amount: 0 }));
    expect(await allSales()).toHaveLength(1);
  });
  test("payments the ordinance does not allow a document for are listed for the team", async () => {
    const { subscription } = await paid();
    const wrong = [
      ["not_card", { amount: 1200, method: "link" }], ["amount", { amount: 1200, amount_paid: 900 }], ["currency", { amount: 1200, currency: "usd" }],
      ["tax", { amount: 1200, automatic_tax: { enabled: true }, total_taxes: [{ amount: 100 }] }],
    ] as const;
    for (const [, options] of wrong) await deliver("invoice.paid", fake.addInvoice(subscription, { ...options }));
    expect(await allSales()).toHaveLength(1);
    expect((await db.select().from(schema.saleExceptions)).map((row) => row.reason).sort()).toEqual(wrong.map(([reason]) => reason).sort());
    expect(sent.some((message) => message.to === MAIL.TEAM_EMAIL)).toBe(true);
    await deliver("invoice.paid", fake.addInvoice(subscription, { amount: 1200 }));
    expect((await allSales()).map((sale) => sale.documentNumber)).toEqual([1, 2]);
  });
});

test("the database refuses to change or delete a sale", async () => {
  await paid();
  for (const statement of [sql`update sales set amount = 1`, sql`delete from sale_documents`, sql`delete from sales`]) {
    const error = await Promise.resolve(db.execute(statement)).then(() => null, (reason: Error & { cause?: Error }) => reason);
    expect(String(error?.cause?.message ?? error?.message)).toContain("append-only");
  }
});

describe("refunds", () => {
  test("partial and full refunds are recorded once each and confirmed by email, without using a number", async () => {
    const { invoice, email } = await paid();
    const charge = fake.chargeOf(invoice);
    sent.length = 0;
    fake.addRefund(charge, 300);
    await deliver("charge.refunded", charge);
    fake.addRefund(charge, 900);
    await deliver("charge.refunded", charge);
    await deliver("charge.refunded", charge);
    expect((await db.select().from(schema.saleRefunds)).map((row) => row.amount).sort()).toEqual([300, 900]);
    expect(sent.filter((message) => message.to === email && message.text.includes("0000000001")).map((message) => /€[\d.]+/.exec(message.text)![0])).toEqual(["€3.00", "€9.00"]);
    await paid();
    expect((await allSales()).map((sale) => sale.documentNumber)).toEqual([1, 2]);
  });
  test("a refund the bank sends back leaves the monthly file", async () => {
    const { invoice } = await paid();
    const refund = fake.addRefund(fake.chargeOf(invoice), 1200);
    await recheckRefunds(db);
    expect((await salesOverview(db, 1)).months[0]).toMatchObject({ refunded: 1200 });
    refund.status = "failed";
    await recheckRefunds(db);
    expect((await salesOverview(db, 1)).months[0]).toMatchObject({ refunded: 0 });
  });
});

describe("the daily job", () => {
  test("finds a payment whose webhook never came", async () => {
    await subscriber();
    await db.update(schema.platformSettings).set({ updatedAt: new Date(Date.now() - 86_400_000) });
    expect(await recoverSales(db)).toBe(1);
    expect(await allSales()).toHaveLength(1);
    expect(documents()).toHaveLength(1);
  });
  test("leaves payments from before the number alone", async () => {
    const { subscription } = await subscriber();
    fake.events = [];
    fake.addInvoice(subscription, { amount: 1200, paidAt: new Date(Date.now() - 2 * 86_400_000) });
    expect(await recoverSales(db)).toBe(0);
    expect(await allSales()).toHaveLength(0);
  });
  test("runs its steps without a failure", async () => {
    await subscriber();
    expect(await runDaily(db)).toMatchObject({ failed: 0, saleRefundsChecked: 0, auditFilesPrepared: 0 });
  });
});

describe("the monthly file", () => {
  const thisMonth = sofia(new Date()).month;
  const next = (day: string, hour = "10:00:00") => new Date(`${shiftMonth(thisMonth, 1)}-${day}T${hour}Z`);

  test("covers last month, is valid for НАП, stored, and emailed once", async () => {
    for (const product of PRODUCTS) await paid(product);
    const first = (await allSales())[0]!;
    fake.addRefund(fake.charges.get(first.chargeId)!, 500);
    await recheckRefunds(db);
    sent.length = 0;
    expect(await prepareAuditFile(db)).toBe(0);
    expect(await prepareAuditFile(db, next("02"))).toBe(1);
    expect(await prepareAuditFile(db, next("03"))).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: MAIL.TEAM_EMAIL, attachments: [{ filename: `dec_audit_${thisMonth}.xml` }] });
    expect(sent[0]!.text).toContain(`${shiftMonth(thisMonth, 1)}-15`);
    expect(sent[0]!.text).toContain("test payments");

    const staff = await actorFor(await makeUser({ staff: ["billing_admin"] }));
    const { data } = await openAuditFile(db, staff, thisMonth);
    expect(data.equals(sent[0]!.attachments![0]!.content)).toBe(true);
    const field = await readAudit(data);
    expect([field("eik"), field("e_shop_n"), field("domain_name"), field("mon"), field("god")].flat()).toEqual(["208665737", "RF0000001", "modelagenciesdirectory.com", thisMonth.slice(5), thisMonth.slice(0, 4)]);
    expect(field("creation_date")).toEqual([`${shiftMonth(thisMonth, 1)}-02`]);
    expect(field("ord_total2")).toEqual(PRODUCTS.map((product) => euros(DEFAULT_PRICES[product]!)));
    expect(field("trans_n")).toEqual((await allSales()).map((sale) => sale.chargeId));
    expect([field("r_ord_n"), field("r_amount"), field("r_total")]).toEqual([[first.orderNumber], ["5.00"], ["5.00"]]);
  });

  test("a later change in that month makes a new version, and the earlier one is kept", async () => {
    const { sale } = await paid();
    await prepareAuditFile(db, next("02"));
    fake.addRefund(fake.charges.get(sale.chargeId)!, 1200);
    await recheckRefunds(db);
    expect(await prepareAuditFile(db, next("04"))).toBe(1);
    const files = await db.select().from(schema.auditFiles).orderBy(schema.auditFiles.version);
    expect(files.map((file) => [file.version, file.saleCount, file.saleTotal, file.refundTotal])).toEqual([[1, 1, 1200, 0], [2, 1, 1200, 1200]]);
  });

  test("a failed email is sent the next day without a new version", async () => {
    await paid();
    mailWorks = false;
    await prepareAuditFile(db, next("02"));
    mailWorks = true;
    sent.length = 0;
    await prepareAuditFile(db, next("03"));
    expect(sent).toHaveLength(1);
    expect(await db.select().from(schema.auditFiles)).toHaveLength(1);
  });

  test("a payment after midnight in Sofia is in the next month's file", async () => {
    const { subscription } = await subscriber();
    const pay = (paidAt: string) => registerSale(db, fake.addInvoice(subscription, { amount: 1200, paidAt: new Date(paidAt) }).id as string);
    await pay("2026-11-30T21:59:59Z");
    await pay("2026-11-30T22:00:00Z");
    await prepareAuditFile(db, new Date("2026-12-02T08:00:00Z"));
    await prepareAuditFile(db, new Date("2027-01-02T08:00:00Z"));
    const staff = await actorFor(await makeUser({ staff: ["billing_admin"] }));
    for (const [month, date] of [["2026-11", "2026-11-30"], ["2026-12", "2026-12-01"]] as const) {
      expect((await readAudit((await openAuditFile(db, staff, month)).data))("ord_d")).toEqual([date]);
    }
  });
});

describe("who may open them", () => {
  test("a member opens only their own document, and only billing staff open the rest", async () => {
    const { user, sale } = await paid();
    const stranger = await makeUser();
    const billing = await makeUser({ staff: ["billing_admin"] });
    const moderator = await makeUser({ staff: ["content_moderator"] });
    const tries = async (id: string, session = {}) => outcome(openSaleDocument(db, await actorFor(id, session), sale.id));
    expect([await tries(user), await tries(stranger), await tries(billing), await tries(moderator)]).toEqual(["ok", "not_found", "ok", "not_found"]);
    expect(await tries(billing, { secondFactorVerified: false })).toBe("not_found");
    await prepareAuditFile(db, new Date(Date.now() + 32 * 86_400_000));
    expect(await outcome(openAuditFile(db, await actorFor(user), sofia(sale.paidAt).month))).toBe("not_found");
  });
});

test("the number from НАП is checked, and can be cleared again", async () => {
  const admin = await makeUser({ staff: ["super_admin"] });
  const save = (value: unknown) => outcome(call(admin, "POST", "/admin/settings/sales.shop_number", { value, reason: "Declared to НАП" }));
  expect([await save("rf0000002 "), await save("RF-000"), await save("RF000000012"), await save("")]).toEqual(["ok", "invalid:value=invalid", "invalid:value=invalid", "ok"]);
});
