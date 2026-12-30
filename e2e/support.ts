import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test as base, expect, type Locator, type Page } from "@playwright/test";

export const live = process.env.E2E_LIVE === "1";
/** Whether the store serves the delivery offer both the contract fake and `live-run.mjs` set up. */
export const deliveryFixture = !live || process.env.E2E_DELIVERY_FIXTURE === "1";
/** Whether the store offers a hosted "Card" payment method backed by a mock payment page. */
export const paymentFixture = !live || Boolean(process.env.ECOM_DEV_PAYMENT_ORIGIN);
export const apiUrl = process.env.ECOM_API_URL!;
export const apiKey = process.env.ECOM_PUBLISHABLE_KEY!;
export const shop = "/us/en";

export async function storeApi(path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { "x-ecom-api-key": apiKey, "content-type": "application/json", "x-ecom-buyer-ip": "192.0.2.1" };
  if (init.token) headers["x-ecom-cart-token"] = init.token;
  if (method !== "GET") headers["idempotency-key"] = crypto.randomUUID();
  const response = await fetch(`${apiUrl}/api/v1/store${path}`, {
    method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
  return data;
}

export async function control(body: Record<string, unknown>) {
  const response = await fetch(`${apiUrl}/_control`, { method: "POST", body: JSON.stringify(body) });
  return (await response.json()) as Record<string, unknown>;
}

export interface Seen {
  responses: string[];
}

/** Fails any test whose browser traffic reaches the Store API or carries the publishable key. */
export const test = base.extend<{ traffic: Seen }>({
  traffic: [
    async ({ page }, use) => {
      const traffic: Seen = { responses: [] };
      const requests: string[] = [];
      const pending: Promise<void>[] = [];
      const problems: string[] = [];
      page.on("request", (request) => {
        requests.push(`${request.url()}\n${JSON.stringify(request.headers())}\n${request.postData() ?? ""}`);
        if (request.url().includes("/api/v1/")) problems.push(`browser called ${request.url()}`);
      });
      page.on("response", (response) => {
        const type = response.headers()["content-type"] ?? "";
        if (!/javascript|html|x-component|json|text/.test(type)) return;
        pending.push(
          response.text().then(
            (body) => void traffic.responses.push(body),
            () => undefined,
          ),
        );
      });
      page.on("pageerror", (error) => problems.push(error.message));
      await page.context().addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) => console.error(`Content Security Policy: ${e.violatedDirective} ${e.blockedURI}`));
      });
      page.on("console", (message) => {
        if (message.type() === "error" && /Content Security Policy|hydrat/i.test(message.text())) problems.push(message.text());
      });
      await use(traffic);
      await Promise.all(pending);
      expect(requests.length).toBeGreaterThan(0);
      expect(traffic.responses.length).toBeGreaterThan(0);
      for (const seen of [...requests, ...traffic.responses]) {
        if (seen.includes(apiKey)) problems.push("publishable key reached the browser");
      }
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

export const deliverySection = (page: Page) => page.getByRole("group", { name: "Delivery method" });

export async function fillAddress(page: Page) {
  const fields: Record<string, string> = {
    Email: "shopper@example.com",
    "First name": "Ada",
    "Last name": "Buyer",
    Address: "1 Main Street",
    City: "Austin",
    "Postal code": "78701",
  };
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value);
}

export async function choosePayLater(page: Page) {
  const payLater = page.getByRole("radio", { name: /Pay later/ });
  await payLater.check();
  await expect(payLater).toBeChecked();
}

export async function fillCheckout(page: Page) {
  await fillAddress(page);
  await deliverySection(page).getByRole("radio").first().check();
  await choosePayLater(page);
}

export async function addFirstProduct(page: Page) {
  const listed = await storeApi("/products");
  const product = listed.data.find((p: { purchasable: boolean; digital?: boolean }) => p.purchasable && !p.digital);
  expect(product, "a purchasable product is published").toBeDefined();
  await page.goto(`${shop}/products/${product.slug}`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  const drawer = page.getByRole("dialog", { name: "Cart" });
  await expect(drawer.getByText(product.name)).toBeVisible();
  return { product, drawer };
}

export async function openCheckout(page: Page) {
  const { product, drawer } = await addFirstProduct(page);
  await drawer.getByRole("link", { name: "Check out" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  return { product, cartId: page.url().split("/").at(-1)! };
}

export async function cartToken(page: Page) {
  const cookie = (await page.context().cookies()).find((c) => c.name.endsWith("ecom_cart"))!;
  expect(cookie.httpOnly).toBe(true);
  return JSON.parse(Buffer.from(cookie.value.split(".")[0], "base64url").toString()) as { id: string; token: string };
}

/** Checks that the totals rows shown add up to Total and returns Total. */
export async function expectTotalsAddUp(scope: Locator) {
  const rows = await scope.locator("dl > div").evaluateAll((all) =>
    all.map((row) => [row.querySelector("dt")!.textContent!, row.querySelector("dd")!.textContent!] as [string, string]));
  const cents = (text: string) => {
    const value = BigInt(text.replace(/[^\d]/g, ""));
    return text.startsWith("−") ? -value : value;
  };
  const end = rows.findIndex(([label]) => label === "Total");
  expect(end).toBeGreaterThan(0);
  expect(rows.slice(0, end).reduce((sum, [, amount]) => sum + cents(amount), 0n)).toBe(cents(rows[end][1]));
  return rows[end][1];
}

export async function applyCode(page: Page, code: string) {
  const field = page.getByLabel("Coupon or gift card code");
  await field.fill(code);
  await field.press("Enter");
}

export { expect };

/** Turns the Stripe mock's webhook on or off. The contract fake sends no webhooks. */
export async function paymentWebhook(on: boolean) {
  if (!live) return;
  const url = on ? process.env.E2E_PAYMENT_WEBHOOK! : "";
  const response = await fetch(`${process.env.ECOM_DEV_PAYMENT_ORIGIN}/mock/webhook`, { method: "POST", body: new URLSearchParams({ url }) });
  expect(response.ok).toBe(true);
}

/** Fills checkout and opens the hosted payment page. */
export async function openPayment(page: Page) {
  await fillAddress(page);
  await deliverySection(page).getByRole("radio").first().check();
  await page.getByRole("radio", { name: /^Card/ }).check();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page.getByRole("heading", { name: "Mock checkout" })).toBeVisible({ timeout: 30_000 });
  return page.url();
}

/** Marks a placed order paid and shipped so a customer can request a return. */
export async function shipOrder(orderId: string) {
  if (!live) {
    await control({ track: orderId });
    return;
  }
  const headers: Record<string, string> = {
    authorization: `Bearer ${process.env.E2E_ADMIN_TOKEN}`,
    "x-ecom-store-id": process.env.E2E_STORE_ID!,
    "content-type": "application/json",
  };
  const admin = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${apiUrl}/api/v1/admin${path}`, {
      method,
      headers: { ...headers, ...(method === "GET" ? {} : { "idempotency-key": crypto.randomUUID() }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${JSON.stringify(data?.error)}`);
    return data;
  };
  const payments = await admin("GET", `/orders/${orderId}/payments`);
  for (const payment of payments.data ?? []) {
    if (payment.can_capture) await admin("POST", `/orders/${orderId}/payments/${payment.id}/capture`, {});
  }
  const fulfillments = await admin("GET", `/orders/${orderId}/fulfillments`);
  for (const fulfillment of fulfillments.data ?? []) {
    if (fulfillment.status === "unfulfilled") {
      await admin("POST", `/orders/${orderId}/fulfillments/${fulfillment.id}/fulfill`, { tracking_number: "1Z999", carrier: "UPS" });
    }
  }
}

/** Whether account tests can run without creating customers on someone else's store. */
export const accountFixture = !live || Boolean(process.env.E2E_MAIL_DIR);
export const password = "correct horse battery";

/** Gives this browser its own shopper address, so kernel rate limits apply per test. */
export async function newCustomer(page: Page) {
  const [a, b, c] = crypto.getRandomValues(new Uint8Array(3));
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${a}.${b}.${c}` });
  return `customer-${crypto.randomUUID()}@example.com`;
}

export async function registerCustomer(page: Page, email: string, path = `${shop}/account/register`) {
  await page.goto(path);
  await page.getByLabel("First name", { exact: true }).fill("Grace");
  await page.getByLabel("Last name", { exact: true }).fill("Hopper");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

export async function signInCustomer(page: Page, email: string, secret = password) {
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function signOutCustomer(page: Page) {
  await page.goto(`${shop}/account`);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(new RegExp(`${shop}$`));
}

function mailedReset(email: string): string | undefined {
  const dir = process.env.E2E_MAIL_DIR!;
  if (!existsSync(dir)) return undefined;
  for (const file of readdirSync(dir)) {
    const mail = readFileSync(join(dir, file), "utf8");
    if (!mail.includes(email)) continue;
    for (const part of mail.split("Content-Transfer-Encoding: base64").slice(1)) {
      const body = Buffer.from(part.trim().split(/\r?\n\r?\n/)[0], "base64").toString();
      const link = body.match(/https?:\/\/\S+\/account\/reset-password\?token=[\w-]+/)?.[0];
      if (link) return link;
    }
  }
  return undefined;
}

/** The reset link emailed to `email`. */
export async function resetLink(email: string): Promise<string> {
  let link: string | undefined;
  await expect.poll(async () => {
    if (live) link = mailedReset(email);
    else {
      const response = await fetch(`${apiUrl}/_control`, { method: "POST", body: JSON.stringify({ resetToken: email }) });
      const { token } = await response.json();
      link = token ? `/account/reset-password?token=${token}` : undefined;
    }
    return link;
  }, { timeout: 30_000 }).toBeTruthy();
  return link!;
}

function mailedDownload(email: string): string | undefined {
  const dir = process.env.E2E_MAIL_DIR!;
  if (!existsSync(dir)) return undefined;
  for (const file of readdirSync(dir)) {
    const mail = readFileSync(join(dir, file), "utf8");
    if (!mail.includes(email)) continue;
    for (const part of mail.split("Content-Transfer-Encoding: base64").slice(1)) {
      const body = Buffer.from(part.trim().split(/\r?\n\r?\n/)[0], "base64").toString();
      const link = body.match(/https?:\/\/\S+\/downloads\/[0-9a-f]{32}\.[0-9a-f]{64}/)?.[0];
      if (link) return link;
    }
  }
  return undefined;
}

/** The download link emailed to `email`. */
export async function downloadLink(email: string): Promise<string> {
  let link: string | undefined;
  await expect.poll(async () => {
    if (live) link = mailedDownload(email);
    else {
      const response = await fetch(`${apiUrl}/_control`, { method: "POST", body: JSON.stringify({ downloadToken: email }) });
      const { token } = await response.json();
      link = token ? `/downloads/${token}` : undefined;
    }
    return link;
  }, { timeout: 30_000 }).toBeTruthy();
  return link!;
}
