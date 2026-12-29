/**
 * A small stand-in for the parts of Stripe MAD. uses, for automated tests.
 * It keeps products, prices, customers and subscriptions in memory, shows a
 * hosted "payment page", and sends signed webhooks like Stripe does.
 */
import { createHmac, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";

type Json = Record<string, unknown>;
const id = (prefix: string) => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;

/** Stripe sends nested form fields, such as line_items[0][price]. */
function decode(body: string): Json {
  const root: Json = {};
  for (const [key, value] of new URLSearchParams(body)) {
    const path = key.replaceAll("]", "").split("[");
    let node = root as Record<string, unknown>;
    path.forEach((part, index) => {
      if (index === path.length - 1) node[part] = value;
      else node = (node[part] ??= {}) as Record<string, unknown>;
    });
  }
  return root;
}
const read = (request: IncomingMessage) => new Promise<string>((resolve) => {
  let data = "";
  request.on("data", (chunk) => (data += chunk)).on("end", () => resolve(data));
});

export class FakeStripe {
  prices: Json[] = [];
  customers = new Map<string, Json>();
  customersByKey = new Map<string, Json>();
  subscriptions = new Map<string, Json>();
  sessions = new Map<string, Json>();
  invoices: Json[] = [];
  refunds: Json[] = [];
  charges = new Map<string, Json>();
  events: Json[] = [];
  coupons = new Map<string, Json>();
  promotionCodes: Json[] = [];
  server: Server;

  constructor(private readonly options: { port: number; secret: string; webhookUrl?: string }) {
    this.server = createServer(async (request, response) => {
      const url = new URL(request.url ?? "/", `http://localhost:${options.port}`);
      const body = decode(await read(request));
      if (url.pathname.startsWith("/pay/")) return this.paymentPage(url, request.method ?? "GET", response);
      const repeatKey = request.headers["idempotency-key"] as string | undefined;
      const earlier = repeatKey?.startsWith("customer-") ? this.customersByKey.get(repeatKey) : undefined;
      const refusal = this.refusal(request.method ?? "GET", url, body);
      if (refusal) {
        response.writeHead(400, { "content-type": "application/json" });
        return response.end(JSON.stringify({ error: { type: "invalid_request_error", ...refusal } }));
      }
      const result = earlier ?? this.api(request.method ?? "GET", url, body);
      if (repeatKey?.startsWith("customer-") && result) this.customersByKey.set(repeatKey, result as Json);
      response.writeHead(result ? 200 : 404, { "content-type": "application/json" });
      response.end(JSON.stringify(result ?? { error: { type: "invalid_request_error", message: `No such resource: ${url.pathname}` } }));
    });
  }
  listen = () => new Promise<void>((resolve) => this.server.listen(this.options.port, resolve));
  close = () => new Promise<void>((resolve) => this.server.close(() => resolve()));

  addPrice(lookup_key: string, unit_amount: number, overrides: Json = {}) {
    const price = { id: id("price"), object: "price", active: true, currency: "eur", unit_amount, lookup_key, product: id("prod"), recurring: { interval: "month", interval_count: 1 }, ...overrides };
    this.prices.push(price);
    return price;
  }

  addPromotionCode(code: string, percent_off: number, months: number | null, overrides: Json = {}): Json {
    const coupon: Json = { id: id("coupon"), object: "coupon", percent_off, duration: months ? "repeating" : "forever", duration_in_months: months };
    const promotion: Json = { id: id("promo"), object: "promotion_code", code, active: true, times_redeemed: 0, max_redemptions: null, expires_at: null, metadata: {}, promotion: { type: "coupon", coupon }, ...overrides };
    this.promotionCodes.unshift(promotion);
    return promotion;
  }

  private redeem(promotionId: unknown): Json[] {
    const promotion = this.promotionCodes.find((item) => item.id === promotionId);
    if (!promotion) return [];
    promotion.times_redeemed = Number(promotion.times_redeemed) + 1;
    if (promotion.max_redemptions !== null && Number(promotion.times_redeemed) >= Number(promotion.max_redemptions)) promotion.active = false;
    const { coupon } = promotion.promotion as { coupon: Json };
    const end = coupon.duration === "repeating" ? Math.floor(Date.now() / 1000) + Number(coupon.duration_in_months) * 30 * 86_400 : null;
    return [{ id: id("di"), object: "discount", end, promotion_code: promotion.id, source: { type: "coupon", coupon } }];
  }

  private refusal(method: string, url: URL, body: Json): Json | null {
    if (method !== "POST") return null;
    if (url.pathname === "/v1/coupons" && this.coupons.has(String(body.id))) return { code: "resource_already_exists", message: "Coupon already exists." };
    const wanted = (body.discounts as Record<string, Json> | undefined)?.["0"]?.promotion_code;
    return wanted && !this.promotionCodes.some((item) => item.id === wanted && item.active) ? { message: "This promotion code has been used up." } : null;
  }

  addSubscription(customer: string, metadata: Json, status = "active", price: Json = this.prices[0] ?? {}, discounts: Json[] = []): Json {
    const subscription: Json = {
      id: id("sub"), object: "subscription", customer, status, metadata, cancel_at_period_end: false, cancel_at: null, cancellation_details: { reason: null }, discounts, created: Math.floor(Date.now() / 1000),
      items: { object: "list", data: [{ id: id("si"), object: "subscription_item", current_period_end: Math.floor(Date.now() / 1000) + 30 * 86_400, price }] },
    };
    this.subscriptions.set(subscription.id as string, subscription);
    const full = Number(price.unit_amount);
    const percent = Number((discounts[0]?.source as { coupon: Json } | undefined)?.coupon.percent_off ?? 0);
    const amount = full - Math.round((full * percent) / 100);
    this.addInvoice(subscription, { amount, subtotal: full, ...(amount === 0 ? { payments: { object: "list", data: [] }, payment_intent: null } : {}) });
    return subscription;
  }

  /** A paid invoice: the first one of a subscription, or a renewal. */
  addInvoice(subscription: Json, { amount, paidAt = new Date(), method = "card", ...overrides }: Json & { amount: number; paidAt?: Date; method?: string }): Json {
    const paid = Math.floor(paidAt.getTime() / 1000);
    const payment_intent = id("pi");
    const charge: Json = { id: id("ch"), object: "charge", amount, currency: "eur", created: paid, payment_intent, refunded: false, payment_method_details: { type: method } };
    this.charges.set(charge.id as string, charge);
    const invoice: Json = {
      id: id("in"), object: "invoice", customer: subscription.customer, customer_name: null, livemode: false, status: "paid", currency: "eur", created: paid, hosted_invoice_url: null,
      subtotal: amount, total: amount, amount_paid: amount, automatic_tax: { enabled: false }, total_taxes: [], period_start: paid, period_end: paid, status_transitions: { paid_at: paid },
      lines: { object: "list", data: [{ period: { start: paid, end: paid + 30 * 86_400 } }] },
      parent: { type: "subscription_details", subscription_details: { subscription: subscription.id } },
      payments: { object: "list", data: [{ status: "paid", payment: { type: "payment_intent", payment_intent } }] }, payment_intent, ...overrides,
    };
    this.invoices.unshift(invoice);
    subscription.latest_invoice = invoice.id;
    this.events.unshift({ id: id("evt"), object: "event", type: "invoice.paid", created: paid, data: { object: invoice } });
    return invoice;
  }

  chargeOf = (invoice: Json): Json => [...this.charges.values()].find((charge) => charge.payment_intent === invoice.payment_intent)!;

  addRefund(charge: Json, amount: number, refundedAt = new Date(), status = "succeeded"): Json {
    const refund: Json = { id: id("re"), object: "refund", status, amount, charge: charge.id, payment_intent: charge.payment_intent, created: Math.floor(refundedAt.getTime() / 1000) };
    this.refunds.push(refund);
    charge.refunded = this.refunds.filter((item) => item.charge === charge.id).reduce((sum, item) => sum + Number(item.amount), 0) >= Number(charge.amount);
    return refund;
  }

  private api(method: string, url: URL, body: Json): Json | null {
    const path = url.pathname.replace("/v1/", "");
    const list = (data: unknown[]) => ({ object: "list", data, has_more: false, url: url.pathname });
    if (method === "GET" && path === "prices") {
      const key = url.searchParams.get("lookup_keys[0]");
      return list(this.prices.filter((price) => price.lookup_key === key && price.active));
    }
    if (method === "POST" && path === "products") return { id: id("prod"), object: "product", ...body };
    if (method === "POST" && path === "prices") return this.addPrice(String(body.lookup_key), Number(body.unit_amount));
    if (method === "POST" && path === "customers") {
      const customer = { id: id("cus"), object: "customer", ...body };
      this.customers.set(customer.id, customer);
      return customer;
    }
    if (method === "POST" && path === "coupons") {
      const coupon = { object: "coupon", ...body, percent_off: Number(body.percent_off), duration_in_months: body.duration_in_months ? Number(body.duration_in_months) : null };
      this.coupons.set(String(body.id), coupon);
      return coupon;
    }
    if (method === "POST" && path === "promotion_codes") {
      const coupon = this.coupons.get(String((body.promotion as Json).coupon))!;
      return this.addPromotionCode(String(body.code), 0, null, {
        metadata: body.metadata ?? {}, promotion: { type: "coupon", coupon }, max_redemptions: body.max_redemptions ? Number(body.max_redemptions) : null, expires_at: body.expires_at ? Number(body.expires_at) : null,
      });
    }
    if (method === "GET" && path === "promotion_codes") {
      const code = url.searchParams.get("code");
      const found = this.promotionCodes.filter((item) => (!code || String(item.code).toLowerCase() === code.toLowerCase()) && (!url.searchParams.has("active") || item.active));
      return list(found.slice(0, Number(url.searchParams.get("limit") ?? 10)));
    }
    const [, promotionId] = path.match(/^promotion_codes\/(\w+)$/) ?? [];
    if (method === "POST" && promotionId) {
      const promotion = this.promotionCodes.find((item) => item.id === promotionId);
      return promotion ? Object.assign(promotion, { active: body.active === "true" }) : null;
    }
    if (method === "POST" && path === "subscriptions") {
      const price = this.prices.find((item) => item.id === (body.items as Record<string, Json>)["0"]!.price);
      return this.addSubscription(String(body.customer), body.metadata as Json, "active", price, this.redeem((body.discounts as Record<string, Json> | undefined)?.["0"]?.promotion_code));
    }
    if (method === "POST" && path === "checkout/sessions") {
      const session: Json = { id: id("cs"), object: "checkout.session", created: Math.floor(Date.now() / 1000), status: "open", payment_status: "paid", ...body, subscription: null };
      session.url = `http://localhost:${this.options.port}/pay/${session.id as string}`;
      this.sessions.set(session.id as string, session);
      return session;
    }
    if (method === "GET" && path === "checkout/sessions") {
      const { customer, status } = Object.fromEntries(url.searchParams);
      return list([...this.sessions.values()].filter((session) => session.customer === customer && (!status || session.status === status)));
    }
    const [, expiringId] = path.match(/^checkout\/sessions\/(\w+)\/expire$/) ?? [];
    if (method === "POST" && expiringId) {
      const session = this.sessions.get(expiringId);
      return session?.status === "open" ? Object.assign(session, { status: "expired" }) : null;
    }
    if (method === "GET" && path === "subscriptions") {
      return list([...this.subscriptions.values()].filter((subscription) => subscription.customer === url.searchParams.get("customer") && (url.searchParams.get("status") === "all" || subscription.status !== "canceled")));
    }
    if (method === "POST" && path === "billing_portal/sessions") return { id: id("bps"), object: "billing_portal.session", url: `http://localhost:${this.options.port}/pay/portal` };
    if (method === "GET" && path === "invoices") {
      const sub = url.searchParams.get("subscription");
      const customer = url.searchParams.get("customer");
      return list(this.invoices.filter((invoice) => (!customer || invoice.customer === customer) && (!sub || (invoice.parent as { subscription_details: { subscription: string } }).subscription_details.subscription === sub)));
    }
    const [, invoiceId] = path.match(/^invoices\/(\w+)$/) ?? [];
    if (method === "GET" && invoiceId) return this.invoices.find((invoice) => invoice.id === invoiceId) ?? null;
    const [, intentId] = path.match(/^payment_intents\/(\w+)$/) ?? [];
    if (method === "GET" && intentId) return { id: intentId, object: "payment_intent", latest_charge: this.chargeOf({ payment_intent: intentId }) ?? null };
    const since = Number(url.searchParams.get("created[gte]") ?? 0);
    if (method === "GET" && path === "events") return list(this.events.filter((event) => event.type === url.searchParams.get("type") && Number(event.created) >= since));
    if (method === "GET" && path === "refunds") {
      const charge = url.searchParams.get("charge");
      return list(this.refunds.filter((refund) => (!charge || refund.charge === charge) && Number(refund.created ?? 0) >= since));
    }
    if (method === "GET" && path === "invoice_payments" && url.searchParams.has("invoice")) {
      const invoice = this.invoices.find((item) => item.id === url.searchParams.get("invoice"));
      return list(((invoice?.payments as { data: Json[] } | undefined)?.data ?? []).map((payment) => ({ id: id("inpay"), object: "invoice_payment", ...payment })));
    }
    if (method === "GET" && path === "invoice_payments") {
      const payment = url.searchParams.get("payment[payment_intent]");
      return list(this.invoices.filter((invoice) => invoice.payment_intent === payment).map((invoice) => ({ id: id("inpay"), object: "invoice_payment", invoice })));
    }
    if (method === "POST" && path === "refunds") {
      const charge = this.chargeOf(body);
      return Object.assign(this.addRefund(charge, Number(body.amount ?? charge.amount)), body);
    }
    const [, subscriptionId] = path.match(/^subscriptions\/(\w+)$/) ?? [];
    const subscription = subscriptionId ? this.subscriptions.get(subscriptionId) : undefined;
    if (subscription) {
      if (method === "DELETE") Object.assign(subscription, { status: "canceled", cancellation_details: { reason: "cancellation_requested" } });
      if (method === "POST" && body.cancel_at_period_end !== undefined) subscription.cancel_at_period_end = body.cancel_at_period_end === "true";
      if (method === "POST" && body.cancel_at !== undefined) subscription.cancel_at = Number(body.cancel_at);
      if (method === "POST" && body.metadata) {
        const merged = { ...(subscription.metadata as Json), ...(body.metadata as Json) };
        subscription.metadata = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== ""));
      }
      return subscription;
    }
    return null;
  }

  private async paymentPage(url: URL, method: string, response: import("node:http").ServerResponse) {
    const session = this.sessions.get(url.pathname.split("/")[2] ?? "");
    if (!session) {
      response.writeHead(200, { "content-type": "text/html" });
      return response.end("<h1>Test payment provider</h1>");
    }
    if (session.status !== "open") {
      response.writeHead(200, { "content-type": "text/html" });
      return response.end("<h1>This payment page has expired</h1>");
    }
    if (method === "POST") {
      const price = this.prices.find((item) => item.id === (session.line_items as Record<string, Json>)["0"]!.price);
      const subscription = this.addSubscription(session.customer as string, (session.subscription_data as { metadata: Json }).metadata, "active", price, this.redeem((session.discounts as Record<string, Json> | undefined)?.["0"]?.promotion_code));
      Object.assign(session, { status: "complete", subscription: subscription.id });
      await this.send("checkout.session.completed", session);
      response.writeHead(303, { location: session.success_url as string });
      return response.end();
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<h1>Test payment provider</h1><form method="post"><button>Pay</button></form><a href="${String(session.cancel_url)}">Back</a>`);
  }

  /** The exact body and signature header Stripe would send. */
  sign(type: string, object: Json, eventId = id("evt"), secret = this.options.secret) {
    const body = JSON.stringify({ id: eventId, object: "event", type, data: { object }, created: Math.floor(Date.now() / 1000), livemode: false });
    const time = Math.floor(Date.now() / 1000);
    return { body, signature: `t=${time},v1=${createHmac("sha256", secret).update(`${time}.${body}`).digest("hex")}`, eventId };
  }
  async send(type: string, object: Json) {
    if (!this.options.webhookUrl) return;
    const { body, signature } = this.sign(type, object);
    const response = await fetch(this.options.webhookUrl, { method: "POST", body, headers: { "stripe-signature": signature, "content-type": "application/json" } });
    if (!response.ok) throw new Error(`Webhook answered ${response.status}`);
  }
}
