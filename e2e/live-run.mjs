// Runs the storefront browser tests against a private ecom kernel on a temporary SQLite database.
// Usage: ECOM_BIN=/path/to/ecom [STRIPE_MOCK_BIN=/path/to/stripe-mock] node e2e/live-run.mjs [playwright args]
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const bin = process.env.ECOM_BIN;
if (!bin) {
  console.error("Set ECOM_BIN to an ecom kernel binary.");
  process.exit(1);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });

const dir = mkdtempSync(join(tmpdir(), "ecom-storefront-e2e-"));
const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
const appPort = process.env.E2E_PORT || String(await freePort());
const database = `sqlite://${dir}/ecom.sqlite?mode=rwc`;
const env = {
  ...process.env,
  ECOM_MODE: "development",
  ECOM_DATABASE__URL: database,
  ECOM_DATABASE__MIGRATION_URL: database,
  ECOM_SERVER__BIND: `127.0.0.1:${port}`,
  ECOM_SERVER__PUBLIC_URL: origin,
  ECOM_FILES_ROOT: join(dir, "files"),
  ECOM_MAIL__SINK_DIR: join(dir, "mail"),
};
const mockBin = process.env.STRIPE_MOCK_BIN;
const mockAddr = mockBin && `127.0.0.1:${await freePort()}`;
const mockOrigin = mockBin ? `http://${mockAddr}` : "";
const secretKey = `sk_test_${randomBytes(12).toString("hex")}`;
const webhookSecret = `whsec_${randomBytes(12).toString("hex")}`;
if (mockBin) env.ECOM_PLUGINS__DEV_HTTP_OVERRIDES = `api.stripe.com=${mockOrigin}`;

function cli(...args) {
  for (let attempt = 0; ; attempt++) {
    const run = spawnSync(resolve(bin), args, { cwd: dir, env, encoding: "utf8" });
    if (run.status === 0) return run.stdout.trim();
    const detail = `${run.stderr || run.error || ""}`;
    if (attempt < 8 && detail.includes("database is locked")) {
      spawnSync("sleep", ["0.2"]);
      continue;
    }
    throw new Error(`ecom ${args[0]} failed: ${detail}`);
  }
}

let kernel;
let mock;
let webhookUrl = "";
let tests;
let log = "";

async function halt(child) {
  if (child && child.exitCode === null && child.signalCode === null) {
    const gone = new Promise((done) => child.once("exit", done));
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    await gone;
    clearTimeout(timer);
  }
}

async function stop() {
  await halt(kernel);
  await halt(mock);
  rmSync(dir, { recursive: true, force: true });
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    tests?.kill(signal);
    await stop();
    process.exit(1);
  });
}

async function api(method, path, headers = {}, body) {
  const response = await fetch(`${origin}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", "idempotency-key": randomUUID(), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const out = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${JSON.stringify(out?.error)}`);
  return out;
}

async function setupToken() {
  const end = Date.now() + 120_000;
  while (Date.now() < end) {
    if (kernel.exitCode !== null) throw new Error(`kernel exited: ${log}`);
    const token = log.match(/Setup URL: \S+token=(\S+)/)?.[1];
    if (token && (await fetch(`${origin}/health/live`).then((r) => r.ok, () => false))) return token;
    await sleep(100);
  }
  throw new Error(`kernel did not start: ${log}`);
}

/** Seeds the same delivery offer, coupons, and tax the contract fake serves. */
async function seed(setup_token) {
  const session = await api("POST", "/admin/auth/setup", {}, {
    setup_token,
    email: "owner@example.com",
    password: randomBytes(18).toString("base64url"),
    first_name: "Ada",
    last_name: "Owner",
    store_name: "Live Goods",
    country_code: "US",
  });
  const bearer = { authorization: `Bearer ${session.access_token}` };
  const me = await api("GET", "/admin/me", bearer);
  const staff = { ...bearer, "x-ecom-store-id": me.stores[0].id };
  process.env.E2E_ADMIN_TOKEN = session.access_token;
  process.env.E2E_STORE_ID = me.stores[0].id;
  const admin = (method, path, body) => api(method, `/admin${path}`, staff, body);

  const { lock_version } = await admin("GET", "/store");
  await admin("PATCH", "/store", { storefront_url: `http://localhost:${appPort}`, lock_version });

  const category = await admin("POST", "/categories", { name: "Apparel" });
  const product = await admin("POST", "/products", {
    name: "Linen Shirt",
    sku: "LIN-1",
    price: { amount: "25.00" },
    stock: 500,
    category_ids: [category.id],
  });
  await admin("POST", `/products/${product.id}/activate`, {});

  const north = await admin("POST", "/delivery_zones", { name: "North America", members: ["US", "CA"] });
  const us = await admin("POST", "/delivery_zones", { name: "United States", members: ["US"] });
  const standard = (await admin("GET", "/delivery_methods")).data.find((m) => m.fulfillment_type === "shipping");
  await admin("PATCH", `/delivery_methods/${standard.id}`, {
    name: "Standard",
    delivery_zone_id: north.id,
    calculator: { kind: "flat_rate", amount: "0.00" },
    estimated_transit_business_days_min: 3,
    estimated_transit_business_days_max: 5,
    storefront_visible: true,
  });
  await admin("POST", "/delivery_methods", {
    name: "Express",
    fulfillment_type: "shipping",
    delivery_zone_id: us.id,
    calculator: { kind: "flat_rate", amount: "9.50" },
    estimated_transit_business_days_min: 1,
    estimated_transit_business_days_max: 2,
    storefront_visible: true,
  });

  let downtown;
  const spot = async (name, city, count) => {
    const location = await admin("POST", "/stock_locations", {
      name, kind: "store", address1: "10 Market Street", city, country_code: "US", pickup_enabled: true, pickup_instructions: "Ask at the front desk.",
    });
    await admin("POST", "/stock_levels/bulk_upsert", {
      stock_levels: [{ variant_id: product.default_variant_id, stock_location_id: location.id, count_on_hand: count }],
    });
    return location.id;
  };
  await admin("POST", "/delivery_methods", {
    name: "Store pickup",
    fulfillment_type: "pickup",
    calculator: { kind: "flat_rate", amount: "0.00" },
    stock_location_ids: [downtown = await spot("Downtown Store", "Portland", 200), await spot("Harbor Store", "Seattle", 200)],
    storefront_visible: true,
  });

  // Stocked only at pickup stores, so shipping cannot reserve it.
  const mug = await admin("POST", "/products", { name: "Pickup Mug", sku: "MUG-P", price: { amount: "6.00" }, stock: 0 });
  await admin("POST", "/stock_levels/bulk_upsert", { stock_levels: [{ variant_id: mug.default_variant_id, stock_location_id: downtown, count_on_hand: 5 }] });
  await admin("POST", `/products/${mug.id}/activate`, {});

  const digital = (await admin("GET", "/delivery_profiles")).data.find((p) => p.kind === "digital");
  const guide = await admin("POST", "/products", { name: "Sewing Guide", sku: "GUIDE-1", price: { amount: "8.00" }, delivery_profile_id: digital.id });
  const form = new FormData();
  form.append("file", new Blob(["%PDF sewing guide"], { type: "application/pdf" }), "sewing-guide.pdf");
  const upload = await fetch(`${origin}/api/v1/admin/files?visibility=private`, {
    method: "POST", headers: { ...staff, "idempotency-key": randomUUID() }, body: form,
  });
  const file = await upload.json();
  if (!upload.ok) throw new Error(`file upload answered ${upload.status}: ${JSON.stringify(file?.error)}`);
  await admin("POST", `/products/${guide.id}/digital_assets`, { file_token: file.id, authorized_clicks: 3, authorized_days: 30 });
  await admin("POST", `/products/${guide.id}/activate`, {});

  const percent = (value) => [{ kind: "order_discount", calculator: { kind: "flat_percent_item_total", config: { percent: value } } }];
  await admin("POST", "/promotions", { name: "Save ten", code: "SAVE10", actions: percent("10") });
  await admin("POST", "/promotions", { name: "Free order", code: "FREE", actions: percent("100") });
  await admin("POST", "/promotions", { name: "Dots", code: "..", actions: percent("20") });
  await admin("POST", "/promotions", {
    name: "Big order", code: "BIG", rules: [{ kind: "item_total", config: { amount_min: "100" } }], actions: percent("50"),
  });
  await admin("POST", "/promotions", {
    name: "Old offer", code: "OLD", starts_at: "2020-01-01T00:00:00Z", expires_at: "2020-02-01T00:00:00Z", actions: percent("10"),
  });
  // Only Texas addresses are taxed, so the other tests keep their totals.
  await admin("POST", "/tax_rates", { name: "Sales", rate: "0.1", country_code: "US", state_code: "TX", show_rate_in_label: true });

  if (mockBin) {
    const card = await admin("POST", "/payment_methods", {
      provider: "ecom.stripe:checkout", name: "Card", active: true,
      secrets: { secret_key: secretKey, webhook_secret: webhookSecret },
    });
    webhookUrl = card.webhook_url;
    const hook = await fetch(`${mockOrigin}/mock/webhook`, { method: "POST", body: new URLSearchParams({ url: webhookUrl }) });
    if (!hook.ok) throw new Error(`stripe mock webhook setup answered ${hook.status}`);
  }

  // Only a server-side key may forward the shopper's address.
  const key = cli("api-keys", "create", "--name", "storefront", "--kind", "publishable", "--server-side").match(/pk_\S+/)?.[0];
  if (!key) throw new Error("ecom api-keys create printed no publishable key");
  const store = await api("GET", "/store/store", { "x-ecom-api-key": key });
  if (!store.server_side_key) throw new Error("the storefront key is not server-side");
  // Each viewport spends its own partial card. GIFTFULL covers both full payments.
  await admin("POST", "/gift_cards", { amount: "10.00", code: "GIFTD10" });
  await admin("POST", "/gift_cards", { amount: "10.00", code: "GIFTM10" });
  await admin("POST", "/gift_cards", { amount: "200.00", code: "GIFTFULL" });
  const creditEmail = "credit-shopper@example.com";
  const credit = await api("POST", "/store/auth/register", { "x-ecom-api-key": key }, {
    email: creditEmail, password: "correct horse battery", first_name: "Ada", last_name: "Credit",
  });
  await admin("POST", `/customers/${credit.customer_id}/store_credits`, { amount: "100.00", memo: "Welcome" });
  const b2b = await seedB2b(admin, key);
  return { key, creditEmail, ...b2b };
}

function sql(statement) {
  const run = spawnSync("sqlite3", [`${dir}/ecom.sqlite`, `PRAGMA busy_timeout=5000; ${statement}`], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`sqlite3 failed: ${run.stderr || run.stdout}`);
  return run.stdout.trim();
}

function uid(id) {
  return `x'${id.replaceAll("-", "")}'`;
}

async function seedB2b(admin, shopKey) {
  const storeId = process.env.E2E_STORE_ID;
  const now = "datetime('now')";
  const channel = randomUUID();
  const loginChannel = randomUUID();
  sql(`INSERT INTO channels (id, store_id, name, code, kind, active, is_default, settings, created_at, updated_at)
       VALUES (${uid(channel)}, ${uid(storeId)}, 'Wholesale', 'wholesale', 'trade', 1, 0, '{"storefront_access":"prices_hidden"}', ${now}, ${now})`);
  sql(`INSERT INTO channels (id, store_id, name, code, kind, active, is_default, settings, created_at, updated_at)
       VALUES (${uid(loginChannel)}, ${uid(storeId)}, 'Gate', 'gate', 'trade', 1, 0, '{"storefront_access":"login_required"}', ${now}, ${now})`);
  const b2bKey = cli("api-keys", "create", "--name", "b2b", "--kind", "publishable", "--server-side", "--channel", "wholesale").match(/pk_\S+/)?.[0];
  const loginKey = cli("api-keys", "create", "--name", "gate", "--kind", "publishable", "--server-side", "--channel", "gate").match(/pk_\S+/)?.[0];
  if (!b2bKey || !loginKey) throw new Error("ecom api-keys create printed no B2B key");

  const product = await admin("POST", "/products", { name: "Trade Lamp", sku: "TRADE-1", price: { amount: "12.00" }, stock: 500 });
  await admin("POST", `/products/${product.id}/activate`, {});
  sql(`INSERT INTO product_publications (id, store_id, product_id, channel_id, created_at, updated_at)
       VALUES (${uid(randomUUID())}, ${uid(storeId)}, ${uid(product.id)}, ${uid(channel)}, ${now}, ${now})`);
  sql(`INSERT INTO product_publications (id, store_id, product_id, channel_id, created_at, updated_at)
       VALUES (${uid(randomUUID())}, ${uid(storeId)}, ${uid(product.id)}, ${uid(loginChannel)}, ${now}, ${now})`);

  const company = await admin("POST", "/companies", { name: "Acme", po_number_required: true });
  const buyerEmail = "buyer@example.com";
  const buyer = await api("POST", "/store/auth/register", { "x-ecom-api-key": shopKey }, {
    email: buyerEmail, password: "correct horse battery", first_name: "Ada", last_name: "Buyer",
  });
  await admin("POST", `/companies/${company.id}/members`, { customer_id: buyer.customer_id, role: "buyer" });

  const catalog = randomUUID();
  const list = randomUUID();
  sql(`INSERT INTO catalogs (id, store_id, name, status, minimum_order_quantity, products_count, created_at, updated_at)
       VALUES (${uid(catalog)}, ${uid(storeId)}, 'Trade', 'active', 6, 1, ${now}, ${now})`);
  sql(`INSERT INTO catalog_products (id, store_id, catalog_id, product_id, created_at, updated_at)
       VALUES (${uid(randomUUID())}, ${uid(storeId)}, ${uid(catalog)}, ${uid(product.id)}, ${now}, ${now})`);
  sql(`INSERT INTO catalog_quantity_rules (id, store_id, catalog_id, variant_id, minimum_order_quantity, created_at, updated_at)
       VALUES (${uid(randomUUID())}, ${uid(storeId)}, ${uid(catalog)}, ${uid(product.default_variant_id)}, 6, ${now}, ${now})`);
  sql(`INSERT INTO catalog_assignments (id, store_id, catalog_id, audience_type, company_id, created_at, updated_at)
       VALUES (${uid(randomUUID())}, ${uid(storeId)}, ${uid(catalog)}, 'company', ${uid(company.id)}, ${now}, ${now})`);
  sql(`INSERT INTO price_lists (id, store_id, name, status, catalog_id, created_at, updated_at)
       VALUES (${uid(list)}, ${uid(storeId)}, 'Trade list', 'active', ${uid(catalog)}, ${now}, ${now})`);
  for (const [min, amount] of [[1, 90000], [10, 70000]]) {
    sql(`INSERT INTO prices (id, store_id, variant_id, price_list_id, currency, amount, min_quantity, created_at, updated_at)
         VALUES (${uid(randomUUID())}, ${uid(storeId)}, ${uid(product.default_variant_id)}, ${uid(list)}, 'USD', ${amount}, ${min}, ${now}, ${now})`);
  }

  return { b2bKey, loginKey, buyerEmail, companyId: company.id, tradeSlug: product.slug, tradeName: product.name, tradeVariant: product.default_variant_id };
}

let code = 1;
try {
  cli("migrate");
  if (mockBin) {
    mock = spawn(resolve(mockBin), [], {
      cwd: dir,
      stdio: "ignore",
      env: { ...process.env, STRIPE_MOCK_ADDR: mockAddr, STRIPE_MOCK_SECRET_KEY: secretKey, STRIPE_MOCK_WEBHOOK_SECRET: webhookSecret, STRIPE_MOCK_WEBHOOK_URL: "" },
    });
    for (let i = 0; !(await fetch(`${mockOrigin}/pay/none`).then(() => true, () => false)); i++) {
      if (i > 100 || mock.exitCode !== null) throw new Error("stripe mock did not start");
      await sleep(100);
    }
    cli("plugin", "install", "bundled:ecom.stripe");
  }
  kernel = spawn(resolve(bin), ["server"], { cwd: dir, env });
  kernel.stdout.on("data", (chunk) => (log += chunk));
  kernel.stderr.on("data", (chunk) => (log += chunk));
  const { key, creditEmail, b2bKey, loginKey, buyerEmail, companyId, tradeSlug, tradeName, tradeVariant } = await seed(await setupToken());
  const args = process.argv.slice(2);
  tests = spawn("npm", ["run", "e2e", ...(args.length ? ["--", ...args] : [])], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    stdio: "inherit",
    env: {
      ...process.env,
      E2E_LIVE: "1",
      E2E_DELIVERY_FIXTURE: "1",
      E2E_PORT: appPort,
      ECOM_API_URL: origin,
      ECOM_PUBLISHABLE_KEY: key,
      ECOM_B2B_PUBLISHABLE_KEY: b2bKey,
      ECOM_B2B_CHANNEL: "wholesale",
      E2E_B2B_LOGIN_KEY: loginKey,
      E2E_B2B_BUYER: buyerEmail,
      E2E_B2B_COMPANY: companyId,
      E2E_B2B_SLUG: tradeSlug,
      E2E_B2B_NAME: tradeName,
      E2E_B2B_VARIANT: tradeVariant,
      E2E_DB: join(dir, "ecom.sqlite"),
      ECOM_IMAGE_ORIGIN: "",
      ECOM_TRUSTED_PROXY_HOPS: "1",
      ECOM_DEV_PAYMENT_ORIGIN: mockOrigin,
      E2E_PAYMENT_WEBHOOK: webhookUrl,
      E2E_MAIL_DIR: env.ECOM_MAIL__SINK_DIR,
      E2E_CREDIT_EMAIL: creditEmail,
      E2E_ADMIN_TOKEN: process.env.E2E_ADMIN_TOKEN,
      E2E_STORE_ID: process.env.E2E_STORE_ID,
    },
  });
  code = await new Promise((done) => tests.once("exit", (status) => done(status ?? 1)));
} catch (error) {
  console.error(error);
} finally {
  await stop();
}
process.exit(code);
