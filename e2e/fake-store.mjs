// In-memory stand-in for the kernel Store API, using its routes, field names and error codes.
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { isIP } from "node:net";

const port = Number(process.env.FAKE_STORE_PORT || 4010);
const apiKey = process.env.ECOM_PUBLISHABLE_KEY;
const origin = `http://127.0.0.1:${port}`;
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const money = (amount) => (amount == null ? null : { amount, currency: "USD" });
const cents = (amount) => BigInt(amount.replace(".", ""));
const decimal = (value) => `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
const now = () => new Date().toISOString();
const list = (data) => ({ data, meta: { next_cursor: null, has_more: false } });

class Failure extends Error {
  constructor(status, code, details = {}, fields = {}) {
    super(code);
    Object.assign(this, { status, code, details, fields });
  }
}
const fail = (status, code, details, fields) => {
  throw new Failure(status, code, details, fields);
};

const apparel = { id: randomUUID(), name: "Apparel", permalink: "apparel", parent_id: null };
const empty = { id: randomUUID(), name: "Seasonal", permalink: "seasonal", parent_id: null };
const categories = [apparel, empty];
const size = { id: randomUUID(), name: "size", label: "Size", values: ["S", "M"].map((l) => ({ id: randomUUID(), name: l.toLowerCase(), label: l })) };
const products = [];

function product(name, variants, { category = apparel, image = false, options = [] } = {}) {
  const entry = {
    id: randomUUID(),
    name,
    slug: name.toLowerCase().replaceAll(" ", "-"),
    description: `${name} made for everyday use.`,
    category: category?.id,
    options,
    image,
    archived: false,
    variants: variants.map(([amount, stock, values = []]) => ({
      id: randomUUID(),
      sku: `${name.slice(0, 3).toUpperCase()}-${products.length}-${values.length ? size.values.find((v) => v.id === values[0]).label : "STD"}`,
      price: money(amount),
      stock,
      option_value_ids: values,
      options_text: values.map((v) => `Size: ${size.values.find((s) => s.id === v).label}`).join(", "),
    })),
  };
  products.push(entry);
  return entry;
}

product("Linen Shirt", [["25.00", 500, [size.values[0].id]], ["27.00", 500, [size.values[1].id]]], { image: true, options: [size] });
product("Straw Hat", [["12.00", 500]]);
product("Canvas Tote", [["18.00", 0]]);
product("Limited Mug", [["9.00", 2]], { category: null });
product("Sample Scarf", [["15.00", 100, [size.values[0].id]], [null, 100, [size.values[1].id]]], { options: [size] });
product("Pickup Mug", [["6.00", 5]], { category: null }).variants[0].pickupOnly = true;
product("Sewing Guide", [["8.00", 100000]], { category: null }).digital = true;
for (let i = 1; i <= 20; i++) product(`Pantry Item ${i}`, [["3.00", 50]], { category: null });

const method = (name, is_default, min, max) => ({
  id: randomUUID(), name, code: name.toLowerCase(), fulfillment_type: "shipping",
  estimated_transit_business_days_min: min, estimated_transit_business_days_max: max, is_default,
});
const delivery = method("Standard", true, 3, 5);
const express = method("Express", false, 1, 2);
const offers = [
  { method: delivery, cost: "0.00", countries: ["US", "CA"] },
  { method: express, cost: "9.50", countries: ["US"] },
];
const pickup = { ...method("Store pickup", false, null, null), fulfillment_type: "pickup" };
const pickupOffer = { method: pickup, cost: "0.00", countries: [] };
const downloads = { ...method("Digital delivery", false, null, null), fulfillment_type: "digital" };
const spot = (name, city) => ({
  id: randomUUID(), name, address1: "10 Market Street", address2: null, city, state_code: null, postal_code: null, country_code: "US",
  phone: null, pickup_instructions: "Ask at the front desk.", pickup_ready_in_minutes: null,
});
const spots = [spot("Downtown Store", "Portland"), spot("Harbor Store", "Seattle")];
const PICKUP_STOCK = 200;
const GUIDE = "%PDF sewing guide";
const links = new Map();
const payLater = { id: randomUUID(), name: "Pay later", description: null, provider: "ecom.payments:offline", session_required: false, source_required: false, storefront_adapter: "offline" };
const card = { id: randomUUID(), name: "Card", description: null, provider: "ecom.stripe:checkout", session_required: true, source_required: false, storefront_adapter: "redirect" };
const bank = { ...payLater, id: randomUUID(), name: "Bank transfer" };
const sessions = new Map();
const carts = new Map();
const orders = new Map();
const returnReasons = ["Damaged", "No longer needed", "Wrong item"].map((name) => ({ id: randomUUID(), name }));
const returns = new Map();
const returnJson = ({ memo: _memo, ...record }) => record;
const replays = new Map();
const outcomes = new Map();

const variantJson = (v) => ({ id: v.id, sku: v.sku, price: v.price, options_text: v.options_text, option_value_ids: v.option_value_ids, in_stock: v.stock > 0 || Boolean(v.pickupOnly), purchasable: Boolean(v.price) && (v.stock > 0 || Boolean(v.pickupOnly)) });
const imageUrl = (p) => `${origin}/files/public/${p.id}/a.png`;
function productJson(p) {
  const variants = p.variants.map(variantJson);
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    description: p.description,
    purchasable: variants.some((v) => v.purchasable),
    in_stock: variants.some((v) => v.in_stock),
    digital: Boolean(p.digital),
    default_variant_id: variants[0].id,
    price: variants.find((v) => v.price)?.price ?? null,
    thumbnail_url: p.image ? imageUrl(p) : null,
  };
}
const findVariant = (id) => {
  for (const p of products) {
    const v = p.variants.find((v) => v.id === id);
    if (v) return { p, v };
  }
};

const lineJson = (l) => {
  const { p, v } = findVariant(l.variant_id);
  return { id: l.id, variant_id: v.id, product_id: p.id, quantity: l.quantity, price: l.price, amount: decimal(cents(l.price) * BigInt(l.quantity)), name: p.name, sku: v.sku, options_text: v.options_text };
};
const itemsOf = (c) => c.items.reduce((sum, l) => sum + cents(l.price) * BigInt(l.quantity), 0n);
const isDigital = (l) => Boolean(findVariant(l.variant_id).p.digital);
const physical = (c) => c.items.some((l) => !isDigital(l));
const offered = (c) =>
  !physical(c) ? []
  : c.preferred_stock_location_id ? [pickupOffer]
  : c.shipping_address ? offers.filter((o) => o.countries.includes(c.shipping_address.country_code)) : [];
const chosen = (c) => offered(c).find((o) => o.method.id === c.delivery_method_id);
const deliveryOf = (c) => cents(chosen(c)?.cost ?? "0.00");
const settings = { tax_inclusive: false, fee: null, methods: null };
const giftCards = {
  gift10: { code: "gift10", amount: 1000n, remaining: 1000n },
  giftfull: { code: "giftfull", amount: 10000n, remaining: 10000n },
  giftexpired: { code: "giftexpired", amount: 1000n, remaining: 1000n, expired: true },
};
const coupons = {
  save10: { id: randomUUID(), name: "Save ten", percent: 10n },
  free: { id: randomUUID(), name: "Free order", percent: 100n },
  big: { id: randomUUID(), name: "Big order", percent: 50n, min: 10000n },
  old: { id: randomUUID(), name: "Old offer", percent: 10n, expired: true },
  "..": { id: randomUUID(), name: "Dots", percent: 20n },
};
const off = (c, code) => {
  const coupon = coupons[code];
  const items = itemsOf(c);
  return items < (coupon.min ?? 0n) ? 0n : (items * coupon.percent) / 100n;
};

function totalsOf(c) {
  const items = itemsOf(c);
  const delivery = deliveryOf(c);
  const applied = c.codes.filter((code) => off(c, code) > 0n);
  const discount = applied.reduce((n, code) => n + off(c, code), 0n);
  const fee = settings.fee && c.items.length ? cents(settings.fee) : 0n;
  const base = items - discount + delivery;
  const included = settings.tax_inclusive;
  const taxed = c.shipping_address?.country_code === "US" && c.shipping_address.state_code?.toUpperCase() === "TX";
  const tax = !taxed ? 0n : included ? (base + 5n) / 11n : (base + 5n) / 10n;
  const total = base + fee + (included ? 0n : tax);
  const gift = c.gift?.amount ?? 0n;
  const credit = c.credit ?? 0n;
  const paid = c.payments.filter((p) => !p.store_credit && (p.status === "pending" || p.status === "completed")).reduce((n, p) => n + cents(p.amount), 0n);
  const due = total - gift - credit - paid;
  return {
    item_total: decimal(items),
    delivery_total: decimal(delivery),
    discount_total: decimal(discount),
    fee_total: decimal(fee),
    included_tax_total: decimal(included ? tax : 0n),
    additional_tax_total: decimal(included ? 0n : tax),
    total: decimal(total),
    amount_due: decimal(due > 0n ? due : 0n),
    gift_card_total: decimal(gift),
    store_credit_total: decimal(credit),
    discounts: applied.map((code) => ({ id: coupons[code].id, label: `Promotion (${coupons[code].name})`, amount: decimal(off(c, code)) })),
    fees: fee ? [{ id: c.fulfillmentId, label: "Handling", amount: decimal(fee) }] : [],
    tax_lines: tax ? [{ id: c.id, name: "Sales 10%", rate: "0.1", amount: decimal(tax), included }] : [],
  };
}
const totalOf = (c) => totalsOf(c).total;
const inDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

function fulfillments(c) {
  const rates = offered(c).map(({ method: m, cost }) => ({
    id: c.rateIds[m.id], delivery_method_id: m.id, name: m.name, cost, total: cost,
    selected: m.id === c.delivery_method_id,
    estimated_delivery_date: m.estimated_transit_business_days_max ? inDays(m.estimated_transit_business_days_max) : null,
  }));
  const out = [];
  if (rates.length) {
    const selected = rates.find((rate) => rate.selected);
    const cost = selected?.cost ?? "0.00";
    const at = spots.find((l) => l.id === c.preferred_stock_location_id) ?? null;
    out.push({ id: c.fulfillmentId, fulfillment_type: at ? "pickup" : "shipping", currency: "USD", cost, total: cost, selected_delivery_rate_id: selected?.id ?? null, delivery_rates: rates, pickup_location: at });
  }
  if (c.items.some(isDigital)) {
    const rate = { id: c.rateIds[downloads.id], delivery_method_id: downloads.id, name: downloads.name, cost: "0.00", total: "0.00", selected: true, estimated_delivery_date: null };
    out.push({ id: c.downloadId, fulfillment_type: "digital", currency: "USD", cost: "0.00", total: "0.00", selected_delivery_rate_id: rate.id, delivery_rates: [rate], pickup_location: null });
  }
  return out;
}

function requirements(c) {
  const out = [];
  const need = (step, code) => out.push({ code, step });
  if (!c.items.length) need("cart", "line_items_required");
  if (c.items.some((l) => findVariant(l.variant_id).p.archived)) need("cart", "not_orderable");
  if (!c.email) need("address", "email_required");
  const placed = c.shipping_address || c.preferred_stock_location_id;
  if (physical(c) && !placed) need("address", "ship_address_required");
  if (physical(c) && placed && !offered(c).length) need("delivery", "delivery_unavailable");
  else if (physical(c) && !c.delivery_method_id) need("delivery", "delivery_method_required");
  if (cents(totalsOf(c).amount_due) > 0n && !c.payments.some((p) => !p.store_credit)) need("payment", "payment_required");
  return out;
}

function cartJson(c, token = null) {
  return {
    id: c.id,
    token,
    email: c.email,
    currency: "USD",
    ...totalsOf(c),
    total_quantity: c.items.reduce((n, l) => n + l.quantity, 0),
    totals_stale: Boolean(c.totals_stale),
    delivery_method_id: c.delivery_method_id ?? (c.items.length && !physical(c) ? downloads.id : null),
    preferred_stock_location_id: c.preferred_stock_location_id,
    shipping_address: c.shipping_address,
    customer_id: c.customer_id ?? null,
    current_step: "address",
    completed_steps: [],
    completed_at: c.completed_at,
    order_id: c.order_id,
    requirements: requirements(c),
    items: c.items.map(lineJson),
    payments: c.payments,
    fulfillments: fulfillments(c),
    discount_codes: [
      ...c.codes.map((code) => ({ code, status: off(c, code) > 0n ? "applied" : "pending" })),
      ...(c.gift ? [{ code: c.gift.code, status: "applied", kind: "gift_card" }] : []),
    ],
  };
}

function cartFor(id, token) {
  const cart = carts.get(id);
  if (!cart || cart.token !== token) fail(404, "not_found");
  if (cart.down) fail(503, "network_error");
  return cart;
}
const editable = (c) => (c.completed_at ? fail(409, "cart_completed") : c);

function setQuantity(c, variantId, quantity) {
  const found = findVariant(variantId);
  if (!found || found.p.archived || !found.v.price) fail(422, "not_orderable");
  if (quantity > found.v.stock) fail(422, "out_of_stock");
  const line = c.items.find((l) => l.variant_id === variantId);
  if (line) line.quantity = quantity;
  else c.items.push({ id: randomUUID(), variant_id: variantId, quantity, price: found.v.price.amount });
}

// The kernel stores a code change before it recalculates totals.
function afterCode(c) {
  const failure = c.codeFailure;
  c.codeFailure = undefined;
  return failure ? fail(422, failure) : cartJson(c);
}

const linkJson = (l) => {
  const exceeded = l.access_counter >= l.authorized_clicks;
  const paid = orders.get(l.order_id)?.status === "placed";
  return { ...l, access_limit_exceeded: exceeded, authorizable: paid && !exceeded };
};
const linksOf = (test) => [...links.values()].filter(test).map(linkJson);
const orderJson = ({ token: _token, customer_id: _customer, ...order }) => ({ ...order, digital_links: linksOf((l) => l.order_id === order.id) });
const orderSummary = (order) => {
  const { id, number, status, payment_status, fulfillment_status, cart_id, email, currency, item_total, delivery_total, discount_total, additional_tax_total, total, total_quantity, completed_at, canceled_at, created_at } = order;
  return { id, number, status, payment_status, fulfillment_status, cart_id, email, currency, item_total, delivery_total, discount_total, additional_tax_total, total, total_quantity, completed_at, canceled_at, created_at };
};

function dueBefore(c) {
  const totals = totalsOf(c);
  return cents(totals.total) - cents(totals.gift_card_total) - cents(totals.store_credit_total);
}

function checkDue(c, body) {
  if (body.expected_amount_due == null) return;
  if (typeof body.expected_amount_due !== "string") fail(422, "validation_error");
  if (cents(body.expected_amount_due) !== dueBefore(c)) fail(409, "cart_changed");
}

function complete(c, expected, request = {}) {
  if (c.order_id && orders.has(c.order_id)) return { kind: "order", order: orderJson(orders.get(c.order_id)) };
  if (c.payments.some((p) => p.outcome_unknown)) fail(409, "provider_outcome_unknown");
  if (expected !== totalOf(c)) fail(409, "cart_changed");
  checkDue(c, request);
  const missing = requirements(c);
  if (missing.length) fail(422, "checkout_incomplete", { requirements: missing });
  const forced = outcomes.get(c.id);
  if (forced === "provider_outcome_unknown") {
    Object.assign(c.payments[0], { status: "processing", outcome_unknown: true });
    fail(409, "provider_outcome_unknown");
  }
  if (forced === "returned") {
    outcomes.delete(c.id);
    for (const s of sessions.values()) if (s.cart_id === c.id && s.status === "completed") s.status = "canceled";
    c.payments = [];
    fail(422, "out_of_stock");
  }
  if (forced) {
    outcomes.delete(c.id);
    fail(422, forced, { requirements: [{ code: "ship_address_required", step: "address" }] });
  }
  const body = cartJson(c);
  const order = {
    token: c.token,
    customer_id: c.customer_id ?? null,
    id: randomUUID(),
    number: `R${1000 + orders.size}`,
    status: "placed",
    payment_status: c.payments.some((p) => p.status === "completed") ? "paid" : c.payments.length ? "authorized" : "none",
    fulfillment_status: "unfulfilled",
    cart_id: c.id,
    email: c.email,
    currency: "USD",
    ...totalsOf(c),
    amount_due: "0.00",
    total_quantity: body.total_quantity,
    completed_at: now(),
    canceled_at: null,
    created_at: now(),
    items: body.items,
    payments: c.payments.map((p) => ({ ...p, status: p.status === "completed" ? "completed" : "pending" })),
    shipping_address: c.shipping_address,
    returns: [],
    fulfillments: body.fulfillments.map((f) => ({
      id: f.id, number: `F${1000 + orders.size}`, status: "unfulfilled", fulfillment_type: f.fulfillment_type, currency: "USD",
      cost: f.cost, total: f.cost, delivery_method_name: f.delivery_rates.find((rate) => rate.selected)?.name ?? null,
      tracking_number: null, carrier: null, deliveries: [], fulfilled_at: null, delivered_at: null, canceled_at: null,
      pickup_location: f.pickup_location,
      items: body.items.filter((l) => isDigital(l) === (f.fulfillment_type === "digital"))
        .map((l) => ({ id: randomUUID(), line_item_id: l.id, variant_id: l.variant_id, name: l.name, quantity: l.quantity, status: "on_hand" })),
    })),
  };
  // Downloads are issued once the order is paid.
  const download = order.fulfillments.find((f) => f.fulfillment_type === "digital");
  if (download && order.payments.every((p) => p.status === "completed")) {
    Object.assign(download, { status: "fulfilled", fulfilled_at: now() });
    if (order.fulfillments.length === 1) order.fulfillment_status = "fulfilled";
    for (const item of download.items) item.status = "shipped";
    for (const item of download.items) {
      const id = randomUUID();
      const token = `${id.replaceAll("-", "")}${"."}${randomBytes(32).toString("hex")}`;
      links.set(token, {
        id, order_id: order.id, line_item_id: item.line_item_id, digital_asset_id: randomUUID(), filename: "sewing-guide.pdf",
        content_type: "application/pdf", byte_size: GUIDE.length, access_counter: 0, authorized_clicks: 3 * item.quantity,
        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), expired: false, token,
        download_url: `${origin}/api/v1/store/digital_links/${token}`,
      });
    }
  }
  for (const l of c.items) findVariant(l.variant_id).v.stock -= l.quantity;
  orders.set(order.id, order);
  Object.assign(c, { completed_at: order.completed_at, order_id: order.id });
  return { kind: "order", order: orderJson(order) };
}

const sessionJson = ({ return_url: _back, provider: _provider, ...s }) => {
  const c = carts.get(s.cart_id);
  const payment = c.payments.find((p) => p.payment_method_id === card.id && s.status === "completed") ?? null;
  return { ...s, order_id: payment ? c.order_id : null, payment };
};
const sessionFor = (c, id) => {
  const s = sessions.get(id);
  return s && s.cart_id === c.id ? s : fail(404, "not_found");
};
function settle(s) {
  const c = carts.get(s.cart_id);
  if (s.status === "completed") return;
  if (s.provider === "paid") {
    if (decimal(dueBefore(c)) !== s.amount || c.payments.some((p) => !p.store_credit)) return void (s.status = "canceled");
    s.status = "completed";
    c.payments = [...c.payments.filter((p) => p.store_credit), { id: randomUUID(), payment_method_id: card.id, status: "completed", amount: s.amount, currency: "USD", outcome_unknown: false, payment_method: { id: card.id, name: card.name } }];
  } else if (s.provider === "processing") s.status = "processing";
  else if (s.provider === "expired") s.status = "canceled";
}

const customers = new Map();
const logins = new Map();
const refreshTokens = new Map();
const resets = new Map();
const addressFields = ["label", "first_name", "last_name", "company", "address1", "address2", "city", "postal_code", "country_code", "state_code", "state_name", "phone"];
const checkPassword = (password) => {
  const length = [...String(password ?? "")].length;
  if (length < 10 || length > 128) fail(422, "validation_error", {}, { password: ["password must be 10 to 128 characters"] });
};
function issue(login) {
  login.access = randomUUID();
  login.refresh = `rt_${randomUUID()}`;
  refreshTokens.set(login.refresh, { login, used: false });
  return { access_token: login.access, customer_id: login.customer.id, expires_in: 900, refresh_token: login.refresh };
}
function signIn(customer) {
  const login = { id: randomUUID(), customer, revoked: false };
  logins.set(login.id, login);
  return issue(login);
}
const byEmail = (email) => [...customers.values()].find((c) => c.email === String(email ?? "").trim().toLowerCase());
const me = (customer) => {
  if (!customer) fail(401, "authentication_required");
  if (customer.down) fail(503, "network_error");
  return customer;
};
const profile = (c) => ({
  id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name,
  full_name: [c.first_name, c.last_name].filter(Boolean).join(" ") || null, phone: null,
  default_billing_address_id: c.billing, default_shipping_address_id: c.shipping,
});
const addressJson = (c, a) => ({ ...a, is_default_billing: c.billing === a.id, is_default_shipping: c.shipping === a.id });
const savedAddress = (c, id) => c.addresses.find((a) => a.id === id) ?? fail(404, "not_found");
function saveAddress(c, current, body) {
  const next = { ...Object.fromEntries(addressFields.map((f) => [f, null])), ...current };
  for (const field of addressFields) if (body[field] !== undefined) next[field] = body[field]?.trim() || null;
  next.country_code = next.country_code?.toUpperCase();
  for (const field of ["first_name", "last_name", "address1", "city"]) if (!next[field]) fail(422, "validation_error", {}, { [field]: ["is required"] });
  if (next.country_code?.length !== 2) fail(422, "validation_error", {}, { country_code: ["must be a two-letter country code"] });
  if (next.label && c.addresses.some((a) => a.id !== next.id && a.label?.toLowerCase() === next.label.toLowerCase())) fail(422, "label_taken");
  const first = !c.addresses.length;
  Object.assign(next, { id: next.id ?? randomUUID(), created_at: next.created_at ?? now(), updated_at: now() });
  c.addresses = current ? c.addresses.map((a) => (a.id === next.id ? next : a)) : [next, ...c.addresses];
  for (const [slot, flag] of [["billing", body.is_default_billing], ["shipping", body.is_default_shipping]]) {
    if (first || flag) c[slot] = next.id;
    else if (flag === false && c[slot] === next.id) c[slot] = null;
  }
  return addressJson(c, next);
}
const cartAddress = (a) => ({ id: randomUUID(), first_name: a.first_name, last_name: a.last_name, address1: a.address1, address2: a.address2, city: a.city, state_code: a.state_code, postal_code: a.postal_code, country_code: a.country_code });

const routes = [
  ["POST", /^auth\/register$/, ({ body }) => {
    checkPassword(body.password);
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) fail(422, "validation_error", {}, { email: ["email is invalid"] });
    if (byEmail(email)) fail(422, "validation_error", {}, { email: ["email is already used"] });
    const c = { id: randomUUID(), email, password: body.password, first_name: body.first_name || null, last_name: body.last_name || null, addresses: [], billing: null, shipping: null, credit: 0n, gift_cards: [] };
    customers.set(c.id, c);
    return [201, signIn(c)];
  }],
  ["POST", /^auth\/login$/, ({ body }) => {
    const c = byEmail(body.email);
    if (!c || c.password !== body.password) fail(401, "invalid_credentials");
    return signIn(c);
  }],
  ["POST", /^auth\/refresh$/, ({ body }) => {
    const entry = refreshTokens.get(body.refresh_token);
    if (!entry || entry.login.revoked) fail(401, "invalid_refresh_token");
    if (entry.used) {
      entry.login.revoked = true;
      fail(401, "invalid_refresh_token");
    }
    entry.used = true;
    return issue(entry.login);
  }],
  ["POST", /^auth\/logout$/, ({ body }) => {
    const entry = refreshTokens.get(body.refresh_token);
    if (entry) entry.login.revoked = true;
    return [204, null];
  }],
  ["POST", /^auth\/password_resets$/, ({ body }) => {
    const c = byEmail(body.email);
    if (c) resets.set(c.email, randomUUID());
    return [202, { message: "If the account exists, a reset email was sent" }];
  }],
  ["POST", /^auth\/password_resets\/complete$/, ({ body }) => {
    checkPassword(body.password);
    const email = [...resets].find(([, token]) => token === body.token)?.[0] ?? fail(422, "invalid_reset_token");
    resets.delete(email);
    const c = byEmail(email);
    c.password = body.password;
    for (const login of logins.values()) if (login.customer === c) login.revoked = true;
    return signIn(c);
  }],
  ["GET", /^customers\/me$/, ({ customer }) => profile(me(customer))],
  ["GET", /^customers\/me\/addresses$/, ({ customer }) => {
    const c = me(customer);
    if (c.addressesDown) fail(503, "network_error");
    return list(c.addresses.map((a) => addressJson(c, a)));
  }],
  ["POST", /^customers\/me\/addresses$/, ({ customer, body }) => [201, saveAddress(me(customer), undefined, body)]],
  ["PATCH", /^customers\/me\/addresses\/([^/]+)$/, ({ customer, params: [id], body }) => saveAddress(me(customer), savedAddress(customer, id), body)],
  ["DELETE", /^customers\/me\/addresses\/([^/]+)$/, ({ customer, params: [id] }) => {
    const c = me(customer);
    savedAddress(c, id);
    c.addresses = c.addresses.filter((a) => a.id !== id);
    for (const slot of ["billing", "shipping"]) if (c[slot] === id) c[slot] = c.addresses[0]?.id ?? null;
    return [204, null];
  }],
  ["GET", /^customers\/me\/orders$/, ({ customer, query }) => {
    const c = me(customer);
    const all = [...orders.values()].filter((o) => o.customer_id === c.id).reverse();
    const cursor = query.get("cursor");
    const limit = Number(query.get("limit") || 20);
    const start = cursor ? all.findIndex((o) => o.id === cursor) + 1 : 0;
    const page = all.slice(start, start + limit);
    const more = start + limit < all.length;
    return { data: page.map(orderSummary), meta: { next_cursor: more ? page.at(-1).id : null, has_more: more } };
  }],
  ["GET", /^customers\/me\/gift_cards$/, ({ customer }) => {
    const c = me(customer);
    if (c.balancesDown || c.cardsDown) fail(503, "network_error");
    return list(c.gift_cards ?? []);
  }],
  ["GET", /^customers\/me\/store_credits$/, ({ customer }) => {
    const c = me(customer);
    if (c.balancesDown || c.creditsDown) fail(503, "network_error");
    const left = c.credit ?? 0n;
    return list(left > 0n ? [{ id: c.id, currency: "USD", amount: decimal(left), amount_used: "0.00", amount_remaining: decimal(left), created_at: now() }] : []);
  }],
  ["GET", /^customers\/me\/digital_links$/, ({ customer }) => {
    const c = me(customer);
    if (c.downloadsDown) fail(503, "network_error");
    return list(linksOf((l) => orders.get(l.order_id)?.customer_id === c.id && orders.get(l.order_id).status === "placed"));
  }],
  ["GET", /^customers\/me\/orders\/([^/]+)$/, ({ customer, params: [id] }) => {
    const order = orders.get(id);
    if (!order || order.customer_id !== me(customer).id) fail(404, "not_found");
    return orderJson(order);
  }],
  ["GET", /^orders\/([^/]+)\/returns$/, ({ customer, params: [id] }) => {
    const c = me(customer);
    if (c.returnsDown) fail(503, "network_error");
    const order = orders.get(id);
    if (!order || order.customer_id !== c.id) fail(404, "not_found");
    return list((order.returns ?? []).map(returnJson));
  }],
  ["GET", /^return_reasons$/, () => list(returnReasons)],
  ["POST", /^orders\/([^/]+)\/returns$/, ({ customer, params: [id], body }) => {
    const c = me(customer);
    const order = orders.get(id);
    if (!order || order.customer_id !== c.id) fail(404, "not_found");
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) fail(422, "no_items_to_return");
    const taken = new Map();
    for (const record of order.returns ?? []) {
      if (record.status === "canceled") continue;
      for (const line of record.lines) taken.set(line.fulfillment_item_id, (taken.get(line.fulfillment_item_id) ?? 0) + line.quantity);
    }
    const lines = items.map((item) => {
      const found = order.fulfillments.flatMap((f) => f.items.map((row) => ({ ...row, fulfillment: f }))).find((row) => row.id === item.fulfillment_item_id);
      if (!found) fail(422, "item_not_on_order");
      if (found.status !== "shipped" && found.status !== "returned") fail(422, "not_shipped");
      const quantity = Number(item.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) fail(422, "invalid_quantity");
      const left = found.quantity - (taken.get(found.id) ?? 0);
      if (quantity > left) fail(422, "quantity_exceeds_returnable");
      const line = order.items.find((row) => row.id === found.line_item_id);
      const unit = cents(typeof line?.price === "string" ? line.price : line?.price?.amount ?? "0.00");
      return {
        id: randomUUID(), fulfillment_item_id: found.id, line_item_id: found.line_item_id, variant_id: found.variant_id,
        quantity, received_quantity: 0, resellable_quantity: 0,
        pre_tax_amount: decimal(unit * BigInt(quantity)), included_tax_total: "0.00", additional_tax_total: "0.00",
      };
    });
    const total = lines.reduce((sum, line) => sum + cents(line.pre_tax_amount), 0n);
    const record = {
      id: randomUUID(), number: `RT${1000 + returns.size}`, order_id: order.id, stock_location_id: randomUUID(),
      reason_id: body.reason_id ?? null, status: "requested", currency: "USD", memo: body.memo ?? null,
      refund_method: null, settlement_amount: null, settlement_status: null,
      refund_total: decimal(total), refundable_total: decimal(total), restocked: 0, lines,
    };
    returns.set(record.id, record);
    order.returns = [...(order.returns ?? []), record];
    return [201, returnJson(record)];
  }],
  ["POST", /^carts\/([^/]+)\/associate$/, ({ customer, params: [id], token }) => {
    const c = editable(cartFor(id, token));
    const owner = me(customer);
    if (c.customer_id && c.customer_id !== owner.id) fail(409, "cart_already_assigned");
    c.customer_id = owner.id;
    c.email ??= owner.email;
    return cartJson(c);
  }],
  ["GET", /^store$/, () => ({ id: delivery.id, name: "Fake Goods", default_currency: "USD", default_locale: "en", default_country_code: "US", tax_inclusive: settings.tax_inclusive, server_side_key: true })],
  ["GET", /^delivery_methods$/, ({ query }) => {
    const kind = query.get("filter[fulfillment_type][eq]");
    if (kind && !["shipping", "pickup", "digital"].includes(kind)) fail(422, "validation_error");
    return list([delivery, express, pickup].filter((m) => !kind || m.fulfillment_type === kind));
  }],
  ["GET", /^delivery_methods\/([^/]+)\/pickup_locations$/, ({ params: [id], query, token }) => {
    if (id !== pickup.id) return list([]);
    const c = cartFor(query.get("cart_id"), token);
    if (c.pickupDown) fail(503, "network_error");
    return list(c.items.some((l) => !isDigital(l) && l.quantity > PICKUP_STOCK) ? [] : spots);
  }],
  ["GET", /^categories$/, () => list(categories)],
  ["GET", /^categories\/([^/]+)$/, ({ params: [key] }) => categories.find((c) => c.id === key || c.permalink === key) ?? fail(404, "not_found")],
  ["GET", /^products$/, ({ query }) => {
    const search = query.get("filter[search][contains]")?.toLowerCase();
    const category = query.get("filter[category_id][in]");
    const cursor = query.get("cursor");
    const all = products.filter((p) => !p.archived && (!category || p.category === category) && (!search || p.name.toLowerCase().includes(search)));
    const start = cursor ? all.findIndex((p) => p.id === cursor) + 1 : 0;
    const page = all.slice(start, start + 24);
    const more = start + 24 < all.length;
    return { data: page.map(productJson), meta: { next_cursor: more ? page.at(-1).id : null, has_more: more, total_count: all.length } };
  }],
  ["GET", /^products\/([^/]+)$/, ({ params: [key] }) => {
    const p = products.find((p) => !p.archived && (p.id === key || p.slug === key)) ?? fail(404, "not_found");
    const media = p.image ? [0, 1].map((i) => ({ id: randomUUID(), alt: `${p.name} view ${i + 1}`, position: i, original_url: imageUrl(p) })) : [];
    return { ...productJson(p), variants: p.variants.map(variantJson), option_types: p.options, media };
  }],
  ["POST", /^carts$/, () => {
    const c = { id: randomUUID(), token: randomUUID(), email: null, delivery_method_id: null, shipping_address: null, completed_at: null, order_id: null, items: [], payments: [], codes: [], gift: null, credit: 0n,
      preferred_stock_location_id: null, downloadId: randomUUID(),
      fulfillmentId: randomUUID(), rateIds: Object.fromEntries([delivery, express, pickup, downloads].map((m) => [m.id, randomUUID()])) };
    carts.set(c.id, c);
    return [201, cartJson(c, c.token)];
  }],
  ["GET", /^carts\/([^/]+)$/, ({ params: [id], token }) => cartJson(cartFor(id, token))],
  ["PATCH", /^carts\/([^/]+)$/, ({ params: [id], token, body, customer }) => {
    const c = editable(cartFor(id, token));
    if (body.shipping_address_id) {
      if (body.shipping_address) fail(422, "validation_error");
      if (c.customer_id !== me(customer).id) fail(404, "not_found");
      body.shipping_address = cartAddress(savedAddress(customer, body.shipping_address_id));
    }
    if (body.email === "taken@example.com") fail(422, "validation_error", {}, { email: ["Email is already in use"] });
    if (body.email) c.email = body.email.toLowerCase();
    if (body.shipping_address) {
      if (!body.shipping_address.city || body.shipping_address.country_code?.length !== 2) fail(422, "validation_error");
      // Units stocked only at pickup stores cannot be reserved for shipping.
      if (c.items.some((l) => findVariant(l.variant_id).v.pickupOnly)) fail(422, "out_of_stock");
      c.shipping_address = { address2: null, state_code: null, ...body.shipping_address, id: randomUUID() };
      if (c.items.length && !chosen(c)) c.delivery_method_id = null;
    }
    if (body.preferred_stock_location_id !== undefined) {
      const at = body.preferred_stock_location_id;
      if (at !== null && !spots.some((l) => l.id === at)) fail(422, "validation_error", {}, { preferred_stock_location_id: ["is not a pickup location"] });
      c.preferred_stock_location_id = at;
      if (!chosen(c)) c.delivery_method_id = null;
    }
    if (body.delivery_method_id) {
      if (![delivery, express, pickup].some((m) => m.id === body.delivery_method_id)) fail(422, "delivery_method_required");
      if (physical(c) && (c.shipping_address || c.preferred_stock_location_id) && !offered(c).some((o) => o.method.id === body.delivery_method_id)) fail(422, "delivery_unavailable");
      c.delivery_method_id = body.delivery_method_id;
    }
    return cartJson(c);
  }],
  ["PATCH", /^carts\/([^/]+)\/fulfillments\/([^/]+)$/, ({ params: [id, fulfillment], token, body }) => {
    const c = editable(cartFor(id, token));
    const found = fulfillments(c).find((f) => f.id === fulfillment) ?? fail(404, "not_found");
    if (found.fulfillment_type === "digital") fail(422, "rate_not_on_fulfillment");
    const rate = found.delivery_rates.find((r) => r.id === body.selected_delivery_rate_id) ??
      fail(422, "rate_not_on_fulfillment", {}, { selected_delivery_rate_id: ["is not on this fulfillment"] });
    c.delivery_method_id = rate.delivery_method_id;
    return cartJson(c);
  }],
  ["POST", /^carts\/([^/]+)\/discount_codes$/, ({ params: [id], token, body }) => {
    const c = editable(cartFor(id, token));
    const code = String(body.code ?? "").trim().toLowerCase();
    const gift = Object.hasOwn(giftCards, code) ? giftCards[code] : undefined;
    if (gift) {
      if (c.credit) fail(422, "gift_card_using_store_credit");
      if (c.gift) fail(422, "gift_card_already_applied");
      if (gift.expired) fail(422, "gift_card_expired");
      if (gift.remaining <= 0n) fail(422, "gift_card_no_amount_remaining");
      const total = cents(totalOf(c));
      const amount = gift.remaining < total ? gift.remaining : total;
      c.gift = { code, amount };
      c.payments = [{ id: randomUUID(), payment_method_id: "store_credit", status: "checkout", amount: decimal(amount), currency: "USD", store_credit: true, outcome_unknown: false, payment_method: { id: "store_credit", name: "Store credit" } }, ...c.payments.filter((p) => !p.store_credit)];
      return afterCode(c);
    }
    const coupon = Object.hasOwn(coupons, code) ? coupons[code] : fail(422, "coupon_code_not_found");
    if (c.codes.includes(code)) fail(422, "coupon_code_already_applied");
    if (coupon.expired) fail(422, "coupon_code_expired");
    if (c.codes.some((other) => off(c, other) > 0n) && off(c, code) > 0n) fail(422, "coupon_code_better_exists");
    c.codes.push(code);
    return afterCode(c);
  }],
  ["DELETE", /^carts\/([^/]+)\/discount_codes\/(.+)$/, ({ params: [id, code], token }) => {
    const c = editable(cartFor(id, token));
    const key = code.trim().toLowerCase();
    if (c.gift?.code === key) {
      c.gift = null;
      c.payments = c.payments.filter((p) => !p.store_credit);
    } else c.codes = c.codes.filter((other) => other !== key);
    return afterCode(c);
  }],
  ["POST", /^carts\/([^/]+)\/store_credits$/, ({ params: [id], token, customer }) => {
    const c = editable(cartFor(id, token));
    const owner = me(customer);
    if (c.customer_id && c.customer_id !== owner.id) fail(404, "not_found");
    if (c.gift) fail(422, "store_credit_using_gift_card");
    const left = owner.credit ?? 0n;
    if (left <= 0n) fail(422, "no_store_credit");
    const due = dueBefore({ ...c, credit: 0n });
    c.credit = left < due ? left : due;
    c.customer_id = owner.id;
    c.payments = [{ id: randomUUID(), payment_method_id: "store_credit", status: "checkout", amount: decimal(c.credit), currency: "USD", store_credit: true, outcome_unknown: false, payment_method: { id: "store_credit", name: "Store credit" } }, ...c.payments.filter((p) => !p.store_credit)];
    return cartJson(c);
  }],
  ["DELETE", /^carts\/([^/]+)\/store_credits$/, ({ params: [id], token, customer }) => {
    const c = editable(cartFor(id, token));
    me(customer);
    c.credit = 0n;
    c.payments = c.payments.filter((p) => !p.store_credit);
    return cartJson(c);
  }],
  ["POST", /^carts\/([^/]+)\/items$/, ({ params: [id], token, body }) => {
    const c = editable(cartFor(id, token));
    const current = c.items.find((l) => l.variant_id === body.variant_id)?.quantity ?? 0;
    setQuantity(c, body.variant_id, current + body.quantity);
    return cartJson(c);
  }],
  ["PATCH", /^carts\/([^/]+)\/items\/([^/]+)$/, ({ params: [id, item], token, body }) => {
    const c = editable(cartFor(id, token));
    const line = c.items.find((l) => l.id === item) ?? fail(404, "not_found");
    setQuantity(c, line.variant_id, body.quantity);
    return cartJson(c);
  }],
  ["DELETE", /^carts\/([^/]+)\/items\/([^/]+)$/, ({ params: [id, item], token }) => {
    const c = editable(cartFor(id, token));
    if (!c.items.some((l) => l.id === item)) fail(404, "not_found");
    c.items = c.items.filter((l) => l.id !== item);
    return cartJson(c);
  }],
  ["GET", /^carts\/([^/]+)\/payment_methods$/, ({ params: [id], token }) => {
    cartFor(id, token);
    if (settings.methods === "down") fail(503, "provider_unavailable");
    return list(settings.methods === "none" ? [] : settings.methods === "bank" ? [payLater, bank, card] : [payLater, card]);
  }],
  ["POST", /^carts\/([^/]+)\/payment_sessions$/, ({ params: [id], token, body }) => {
    const c = editable(cartFor(id, token));
    checkDue(c, body);
    if (body.payment_method_id !== card.id) fail(422, "sessions_unsupported");
    if (c.providerDown) fail(503, "provider_unavailable");
    if (!URL.canParse(body.return_url)) fail(422, "invalid_return_url");
    if (requirements(c).some((r) => r.code !== "payment_required")) fail(422, "checkout_incomplete");
    const due = totalsOf(c).amount_due;
    const open = [...sessions.values()].find((s) => s.cart_id === c.id && ["pending", "processing"].includes(s.status));
    if (open && open.amount === due && open.return_url === body.return_url) return [201, sessionJson(open)];
    if (open) open.status = "expired";
    const s = { id: randomUUID(), status: "pending", amount: due, currency: "USD", payment_method_id: card.id, cart_id: c.id,
      external_id: `cs_${randomUUID()}`, client_data: {}, expires_at: null, failure_kind: null, return_url: body.return_url, provider: "open" };
    s.client_data.redirect_url = `${origin}/pay/${s.id}`;
    sessions.set(s.id, s);
    return [201, sessionJson(s)];
  }],
  ["GET", /^carts\/([^/]+)\/payment_sessions\/([^/]+)$/, ({ params: [id, sid], token }) => sessionJson(sessionFor(cartFor(id, token), sid))],
  ["POST", /^carts\/([^/]+)\/payment_sessions\/([^/]+)\/complete$/, ({ params: [id, sid], token }) => {
    const s = sessionFor(cartFor(id, token), sid);
    if (!["pending", "processing", "completed"].includes(s.status)) fail(409, "session_not_open");
    settle(s);
    return sessionJson(s);
  }],
  ["POST", /^carts\/([^/]+)\/payments$/, ({ params: [id], token, body }) => {
    const c = editable(cartFor(id, token));
    checkDue(c, body);
    const due = totalsOf(c).amount_due;
    if (body.payment_method_id !== payLater.id || cents(due) <= 0n) fail(422, "validation_error");
    const payment = { id: randomUUID(), payment_method_id: payLater.id, status: "checkout", amount: due, currency: "USD" };
    c.payments = [...c.payments.filter((p) => p.store_credit), { ...payment, outcome_unknown: false, payment_method: { id: payLater.id, name: payLater.name } }];
    return [201, payment];
  }],
  ["POST", /^carts\/([^/]+)\/complete$/, ({ params: [id], token, body }) => {
    const c = cartFor(id, token);
    if (!c.completed_at && c.items.some((l) => l.quantity > findVariant(l.variant_id).v.stock)) fail(422, "out_of_stock");
    return complete(c, body.expected_total, body);
  }],
  ["GET", /^orders\/([^/]+)$/, ({ params: [id], token }) => orderJson(orderFor(id, token))],
  ["POST", /^orders\/([^/]+)\/cancel$/, ({ params: [id], token }) => {
    const order = orderFor(id, token);
    if (order.status !== "placed" || order.payment_status === "paid") fail(422, "not_cancellable");
    for (const l of order.items) findVariant(l.variant_id).v.stock += l.quantity;
    Object.assign(order, { status: "canceled", payment_status: "voided", canceled_at: now() });
    order.payments.forEach((p) => (p.status = "void"));
    return orderJson(order);
  }],
];

function orderFor(id, token) {
  const order = orders.get(id);
  if (!order || order.token !== token) fail(404, "not_found");
  return order;
}

// Test-only controls for states the live kernel cannot be asked to produce.
function control(body) {
  const cart = body.cart && carts.get(body.cart);
  if (body.outcome) outcomes.set(body.cart, body.outcome);
  if (body.stock) findVariant(products.find((p) => p.name === body.stock.name).variants[0].id).v.stock = body.stock.value;
  if (body.stale) cart.totals_stale = true;
  if (body.codeFailure) cart.codeFailure = body.codeFailure;
  if (body.down !== undefined) cart.down = body.down;
  if (body.providerDown !== undefined) cart.providerDown = body.providerDown;
  if (body.settle) for (const s of sessions.values()) if (s.cart_id === body.cart && s.status === "pending") { s.provider = "paid"; settle(s); }
  if (body.settings) Object.assign(settings, body.settings);
  if (body.session) for (const s of sessions.values()) if (s.cart_id === body.cart && ["pending", "processing"].includes(s.status)) s.provider = body.session;
  if (body.requote) for (const key of Object.keys(cart.rateIds)) cart.rateIds[key] = randomUUID();
  const customer = body.customer && byEmail(body.customer);
  if (body.resetToken) return { token: resets.get(body.resetToken) ?? null };
  if (body.customerDown !== undefined) customer.down = body.customerDown;
  if (body.addressesDown !== undefined) customer.addressesDown = body.addressesDown;
  if (body.downloadsDown !== undefined) customer.downloadsDown = body.downloadsDown;
  if (body.balancesDown !== undefined) customer.balancesDown = body.balancesDown;
  if (body.cardsDown !== undefined) customer.cardsDown = body.cardsDown;
  if (body.creditsDown !== undefined) customer.creditsDown = body.creditsDown;
  if (body.returnsDown !== undefined) customer.returnsDown = body.returnsDown;
  if (body.storeCredit !== undefined) customer.credit = cents(String(body.storeCredit));
  if (body.giftCard) {
    customer.gift_cards = [...(customer.gift_cards ?? []), {
      id: randomUUID(), code: body.giftCard, status: "active", currency: "USD", amount: "10.00",
      amount_used: "0.00", amount_remaining: "10.00", expires_at: null, expired: false,
    }];
  }
  if (body.pickupDown !== undefined) cart.pickupDown = body.pickupDown;
  if (body.linksDown !== undefined) settings.linksDown = body.linksDown;
  if (body.fileDown !== undefined) settings.fileDown = body.fileDown;
  if (body.fileDelay !== undefined) settings.fileDelay = body.fileDelay;
  if (body.fileExpired !== undefined) settings.fileExpired = body.fileExpired;
  if (body.usedDownloads) return { used: linksOf(() => true).reduce((n, l) => n + l.access_counter, 0) };
  if (body.downloadToken) {
    const order = [...orders.values()].findLast((o) => o.email === body.downloadToken);
    return { token: linksOf((l) => l.order_id === order?.id)[0]?.token ?? null };
  }
  if (body.revoke) for (const login of logins.values()) if (login.customer === customer) login.revoked = true;
  if (body.track) {
    const order = orders.get(body.track);
    const delivery = { id: randomUUID(), tracking_number: "1Z999", carrier: "UPS", status: "in_transit", delivered_at: null };
    Object.assign(order.fulfillments[0], { status: "fulfilled", tracking_number: delivery.tracking_number, carrier: delivery.carrier, deliveries: [delivery], fulfilled_at: now() });
    for (const item of order.fulfillments[0].items) item.status = "shipped";
    order.fulfillment_status = "fulfilled";
  }
  if (body.cloneOrders) {
    const order = orders.get(body.cloneOrders);
    for (let i = 0; i < 21; i++) {
      const copy = { ...order, id: randomUUID(), number: `R${1000 + orders.size}` };
      orders.set(copy.id, copy);
    }
  }
  return { ok: true };
}

// Stands in for the payment provider's hosted page, with the Stripe mock's buttons.
function hostedPage(res, s, action) {
  if (!s || s.provider !== "open") {
    res.writeHead(410, { "content-type": "text/html" });
    return res.end("<!doctype html><title>Checkout closed</title><p>This checkout is closed.</p>");
  }
  if (action) {
    s.provider = { pay: "paid", cancel: "expired", pending: "processing" }[action];
    res.writeHead(303, { location: `${s.return_url}?session=${s.id}` });
    return res.end();
  }
  const button = (name, label) => `<form method="post" action="/pay/${s.id}/${name}"><button type="submit" id="${name}">${label}</button></form>`;
  res.writeHead(200, { "content-type": "text/html" });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mock checkout</title></head><body><main><h1>Mock checkout</h1>${button("pay", "Pay")}${button("cancel", "Cancel")}${button("pending", "Pay with delayed method")}</main></body></html>`);
}

createServer(async (req, res) => {
  const send = (status, body) => {
    if (status === 204) return res.writeHead(204).end();
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const url = new URL(req.url, origin);
  if (url.pathname === "/health") return send(200, { ok: true });
  if (url.pathname.startsWith("/files/private/")) {
    if (settings.fileDown) return send(503, { error: { code: "network_error" } });
    if (settings.fileDelay) await new Promise((done) => setTimeout(done, settings.fileDelay));
    if (settings.fileExpired) return send(403, { error: { code: "invalid_file_token" } });
    res.writeHead(200, { "content-type": "application/pdf", "content-disposition": 'attachment; filename="sewing-guide.pdf"' });
    return res.end(GUIDE);
  }
  if (url.pathname.startsWith("/files/public/")) {
    res.writeHead(200, { "content-type": "image/png" });
    return res.end(PNG);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString();
  const hosted = url.pathname.match(/^\/pay\/([^/]+)(?:\/(pay|cancel|pending))?$/);
  if (hosted) return hostedPage(res, sessions.get(hosted[1]), hosted[2]);
  const body = raw ? JSON.parse(raw) : {};
  if (url.pathname === "/_control") return send(200, control(body));
  if (req.headers["x-ecom-api-key"] !== apiKey) return send(401, { error: { code: "invalid_api_key", message: "", details: {}, fields: {} } });

  const buyer = req.headers["x-ecom-buyer-ip"];
  if (buyer !== undefined && !isIP(buyer.trim())) return send(400, { error: { code: "invalid_buyer_ip", message: "", details: {}, fields: {} } });
  // The storefront runs with buyer address forwarding on.
  if (buyer === undefined) {
    return send(400, { error: { code: "missing_buyer_ip", message: "", details: {}, fields: {} } });
  }

  const path = decodeURIComponent(url.pathname.replace(/^\/api\/v1\/store\//, ""));
  const token = req.headers["x-ecom-cart-token"];
  const key = req.headers["idempotency-key"];
  const download = path.match(/^digital_links\/([^/]+)$/);
  if (download && (req.method === "HEAD" || req.method === "GET")) {
    if (settings.linksDown) return send(503, { error: { code: "network_error", message: "", details: {}, fields: {} } });
    const link = links.get(download[1]);
    if (!link || !linkJson(link).authorizable) return send(403, { error: { code: "digital_link_unavailable", message: "", details: {}, fields: {} } });
    if (req.method === "HEAD") return res.writeHead(200).end();
    link.access_counter++;
    return res.writeHead(302, { location: `${origin}/files/private/${link.id}.signed` }).end();
  }
  if (req.method !== "GET" && !key) return send(400, { error: { code: "invalid_idempotency_key", message: "", details: {}, fields: {} } });
  const auth = path.startsWith("auth/");
  const bearer = req.headers.authorization?.replace(/^Bearer /, "");
  const login = bearer && [...logins.values()].find((l) => l.access === bearer && !l.revoked);
  if (bearer && !login && !["auth/refresh", "auth/logout"].includes(path)) return send(401, { error: { code: "invalid_token", message: "", details: {}, fields: {} } });
  const customer = login?.customer;
  const slot = !auth && key && `${customer?.id ?? token ?? apiKey}:${key}`;
  const print = `${req.method} ${url.pathname} ${raw}`;
  const seen = slot && replays.get(slot);
  if (seen) {
    if (seen.print !== print) return send(422, { error: { code: "idempotency_key_reused", message: "", details: {}, fields: {} } });
    return send(seen.status, seen.body);
  }

  let status;
  let payload;
  try {
    const route = routes.find(([method, pattern]) => method === req.method && pattern.test(path)) ?? fail(404, "not_found");
    const out = route[2]({ params: path.match(route[1]).slice(1), query: url.searchParams, body, token, customer });
    [status, payload] = Array.isArray(out) ? out : [200, out];
  } catch (error) {
    if (!(error instanceof Failure)) console.error(error);
    status = error.status ?? 500;
    payload = { error: { code: error.code ?? "internal_error", message: error.message, details: error.details ?? {}, fields: error.fields ?? {} } };
  }
  const frozen = JSON.parse(JSON.stringify(payload));
  if (slot && status < 500) replays.set(slot, { print, status, body: frozen });
  send(status, frozen);
}).listen(port, "127.0.0.1");
