import { spawnSync } from "node:child_process";
import { choosePayLater, deliverySection, expect, fillAddress, live, newCustomer, password, shop, signInCustomer, test } from "./support";

function tradeCartHold() {
  const db = process.env.E2E_DB;
  const variant = process.env.E2E_B2B_VARIANT;
  if (!db || !variant) throw new Error("live-run.mjs must set E2E_DB and E2E_B2B_VARIANT");
  const hex = variant.replaceAll("-", "");
  const run = spawnSync("sqlite3", ["-cmd", "PRAGMA busy_timeout=5000", db, `SELECT COALESCE(SUM(quantity), 0) FROM stock_reservations WHERE cart_id IS NOT NULL AND line_item_id IN (SELECT id FROM line_items WHERE variant_id = x'${hex}' OR variant_id = '${variant}');`], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr || "sqlite3 failed");
  const held = Number(run.stdout.trim().split("\n").at(-1));
  if (!Number.isFinite(held)) throw new Error(`stock hold query printed ${JSON.stringify(run.stdout)}`);
  return held;
}

const b2b = `${shop}/b2b`;
const enabled = live && Boolean(process.env.ECOM_B2B_PUBLISHABLE_KEY);

test.skip(!enabled, "needs live-run.mjs B2B fixtures");

test("hides guest prices and keeps a company cart separate", async ({ page, request }, info) => {
  test.setTimeout(180_000);
  await newCustomer(page);
  await page.goto(b2b);
  await expect(page.getByRole("heading", { name: "Trade", exact: true })).toBeVisible();
  await expect(page.getByText("Sign in for pricing").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("$12.00");
  await expect(page.locator("body")).not.toContainText("$9.00");
  const html = await page.content();
  expect(html).not.toMatch(/"price"\s*:\s*"(?:12|9|7)\.00"/);
  expect(html).not.toContain('"priceCurrency"');
  const listed = page.getByTestId("product-card");
  const before = await listed.count();
  await page.goto(`${b2b}?price_max=1.00`);
  await expect(page.getByTestId("product-card")).toHaveCount(before);
  await expect(page.getByLabel("Maximum price")).toHaveCount(0);

  const api = process.env.ECOM_API_URL!;
  const hidden = await request.get(`${api}/api/v1/store/products?filter[price][lte]=1.00`, {
    headers: { "x-ecom-api-key": process.env.ECOM_B2B_PUBLISHABLE_KEY!, "x-ecom-channel": "wholesale" },
  });
  const hiddenBody = await hidden.json();
  expect(hiddenBody.data.every((row: { price: unknown }) => row.price == null)).toBe(true);
  const unfiltered = await request.get(`${api}/api/v1/store/products`, {
    headers: { "x-ecom-api-key": process.env.ECOM_B2B_PUBLISHABLE_KEY!, "x-ecom-channel": "wholesale" },
  });
  expect((await unfiltered.json()).data.map((row: { id: string }) => row.id).sort()).toEqual(hiddenBody.data.map((row: { id: string }) => row.id).sort());

  if (info.project.name === "desktop") {
    const loginKey = process.env.E2E_B2B_LOGIN_KEY!;
    const guestGate = await request.get(`${api}/api/v1/store/products`, {
      headers: { "x-ecom-api-key": loginKey, "x-ecom-channel": "gate", "x-ecom-buyer-ip": "192.0.2.40" },
    });
    expect(guestGate.status()).toBe(401);
    const outsider = await request.post(`${api}/api/v1/store/auth/register`, {
      headers: {
        "x-ecom-api-key": loginKey,
        "x-ecom-channel": "gate",
        "content-type": "application/json",
        "idempotency-key": crypto.randomUUID(),
        "x-ecom-buyer-ip": "192.0.2.41",
      },
      data: { email: `outsider-${crypto.randomUUID()}@example.com`, password: "correct horse battery" },
    });
    expect(outsider.ok()).toBe(true);
    const session = await outsider.json();
    const denied = await request.get(`${api}/api/v1/store/products`, {
      headers: {
        "x-ecom-api-key": loginKey,
        "x-ecom-channel": "gate",
        authorization: `Bearer ${session.access_token}`,
        "x-ecom-buyer-ip": "192.0.2.41",
      },
    });
    expect(denied.status()).toBe(403);
    expect((await denied.json()).error.code).toBe("trade_access_required");
  }

  await page.goto(`${shop}/products`);
  await page.getByTestId("product-card").first().click();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");

  await page.goto(`${b2b}/sign-in`);
  await signInCustomer(page, process.env.E2E_B2B_BUYER!, password);
  await expect(page).toHaveURL(new RegExp(`${b2b}$`));
  await expect(page.getByText("$9.00").first()).toBeVisible();
  await page.getByRole("heading", { name: process.env.E2E_B2B_NAME! }).click();
  await expect(page.getByTestId("price-breaks")).toContainText("6+");
  await expect(page.getByTestId("price-breaks")).toContainText("$9.00");
  await expect(page.getByTestId("price-breaks")).toContainText("10+");
  await expect(page.getByTestId("price-breaks")).toContainText("$7.00");
  await expect(page.getByTestId("price-breaks").getByRole("columnheader", { name: "Price" })).toBeVisible();
  await expect(page.getByText("Minimum quantity 6")).toBeVisible();
  const quantity = page.getByRole("group", { name: "Quantity" }).getByRole("status");
  await expect(quantity).toHaveText("6");
  await expect(page.getByRole("button", { name: "Decrease quantity" })).toBeDisabled();
  await expect(quantity).toHaveText("6");
  expect(tradeCartHold()).toBe(0);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("dialog", { name: "Cart" }).getByText(process.env.E2E_B2B_NAME!)).toBeVisible();
  await page.goto(`${b2b}/cart`);
  await expect(page.getByTestId("company-stamp")).toHaveText(process.env.E2E_B2B_COMPANY!);
  await expect(page.getByText("$9.00").first()).toBeVisible();
  const line = page.getByRole("link", { name: process.env.E2E_B2B_NAME! });
  await expect(line).toHaveAttribute("href", new RegExp(`${b2b}/products/`));
  await line.click();
  await expect(page).toHaveURL(new RegExp(`${b2b}/products/`));
  await expect(page.getByText("$9.00").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("$12.00");
  // The buyer's own cart holds the 6 units just added. The quote must not add another hold.
  expect(tradeCartHold()).toBe(6);
  await page.goto(`${b2b}/cart`);
  await page.getByRole("link", { name: "Check out" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  for (const [label, value] of Object.entries({ "First name": "Ada", "Last name": "Buyer", Address: "1 Main Street", City: "Austin", "Postal code": "78701" })) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await page.getByLabel("Purchase order number").fill("PO-22");
  await deliverySection(page).getByRole("radio").first().check();
  await choosePayLater(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByTestId("order-number")).toBeVisible();
  await expect(page.getByTestId("order-company")).toHaveText(process.env.E2E_B2B_COMPANY!);
  await expect(page.getByTestId("order-po")).toHaveText("PO-22");
  await page.getByRole("link", { name: "Continue shopping" }).click();
  await expect(page).toHaveURL(new RegExp(`${b2b}$`));
  await expect(page.getByText("$9.00").first()).toBeVisible();

  await page.goto(`${b2b}/cart`);
  await expect(page.getByRole("link", { name: "Browse products" })).toHaveAttribute("href", new RegExp(`${b2b}$`));
  await page.getByRole("link", { name: "Browse products" }).click();
  await expect(page).toHaveURL(new RegExp(`${b2b}$`));
  await expect(page.getByText("$9.00").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("$12.00");

  await page.goto(`${shop}/cart`);
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  await expect(page.getByRole("main").getByText("Linen Shirt")).toBeVisible();
});
