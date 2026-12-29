import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { addFirstProduct, apiKey, apiUrl, cartToken, deliveryFixture, deliverySection, expect, expectNoOverflow, fillAddress, fillCheckout, live, openCheckout, shop, storeApi, test } from "./support";

test("browses the catalog and shows the empty search state", async ({ page }, info) => {
  const store = await storeApi("/store");
  await page.goto("/");
  await expect(page).toHaveURL(`${shop}`);
  await expect(page.getByRole("heading", { level: 1, name: store.name })).toBeVisible();
  await expect(page.getByTestId("cart-count")).toHaveCount(0);
  await expectNoOverflow(page);

  if (info.project.name === "mobile") {
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Products" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } else {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Products" }).click();
  }
  await expect(page.getByRole("heading", { level: 1, name: "Products" })).toBeVisible();
  const card = page.getByTestId("product-card").first();
  const name = await card.getByRole("heading").innerText();
  await expectNoOverflow(page);

  const search = page.getByLabel("Search products");
  await search.fill(name.split(" ")[0]);
  await page.getByRole("button", { name: "Search catalog" }).click();
  await expect(page).toHaveURL(/products\?q=/);
  await expect(page.getByTestId("product-card").filter({ hasText: name })).toBeVisible();

  await search.fill("zzqxnomatch");
  await search.press("Enter");
  await expect(page.getByRole("heading", { name: "No products match this search" })).toBeVisible();
  await expect(page.getByText("Clear the search or try a shorter term.")).toBeVisible();
  await page.getByRole("link", { name: "Clear search" }).click();
  await expect(page.getByTestId("product-card").first()).toBeVisible();

  await page.getByTestId("product-card").filter({ hasText: name }).first().click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expectNoOverflow(page);
});

test("lists a category", async ({ page }) => {
  const { data } = await storeApi("/categories");
  test.skip(!data.length, "no category is published");
  await page.goto(`${shop}/c/${data[0].permalink}`);
  await expect(page.getByRole("heading", { level: 1, name: data[0].name })).toBeVisible();
  await expectNoOverflow(page);
});

test("edits and empties the cart", async ({ page }) => {
  await page.goto(`${shop}/cart`);
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();

  const { product, drawer } = await addFirstProduct(page);
  await drawer.getByRole("button", { name: "Increase quantity" }).click();
  await expect(drawer.getByText("2 items")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(page.getByTestId("cart-count")).toHaveText("2");

  await page.goto(`${shop}/cart`);
  await expectNoOverflow(page);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Decrease quantity" }).click();
  await expect(main.getByText("1 item")).toBeVisible();
  await expect(page.getByTestId("cart-count")).toHaveText("1");

  await main.getByRole("button", { name: `Remove item: ${product.name}` }).click();
  await page.getByRole("button", { name: "Keep item" }).click();
  await main.getByRole("button", { name: `Remove item: ${product.name}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove item" }).click();
  await expect(main.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  await expect(page.getByTestId("cart-count")).toHaveCount(0);
});

test("completes a Pay later purchase and cancels it after a reload", async ({ page, traffic }) => {
  const { product, cartId } = await openCheckout(page);
  const { token } = await cartToken(page);
  expect(await page.evaluate(() => document.cookie)).not.toContain("ecom_cart");

  const place = page.getByRole("button", { name: "Place order" });
  await expect(place).toBeDisabled();
  await page.getByLabel("Email", { exact: true }).fill("not-an-email");
  await page.getByLabel("Email", { exact: true }).blur();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();

  await fillCheckout(page);
  await expectNoOverflow(page);
  await expect(place).toBeEnabled();

  // Hold the submission so the pending state can be checked.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let submissions = 0;
  await page.route(`**${shop}/checkout/**`, async (route) => {
    if (route.request().method() === "POST" && route.request().postData()?.includes("submissionKey")) {
      submissions++;
      await held;
    }
    await route.continue();
  });
  await place.dblclick();
  const placing = page.getByRole("button", { name: "Placing order" });
  await expect(placing).toBeDisabled();
  release();

  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 45_000 });
  await page.unroute(`**${shop}/checkout/**`);
  expect(submissions).toBe(1);
  const number = await page.getByTestId("order-number").innerText();
  await expect(page.getByText(product.name)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Pay later" })).toBeVisible();
  await expectNoOverflow(page);

  await page.reload();
  await expect(page.getByTestId("order-number")).toHaveText(number);
  const confirmation = page.url();
  await page.goto(`${shop}/checkout/${cartId}`);
  await expect(page).toHaveURL(confirmation);

  await page.getByRole("button", { name: "Cancel order" }).click();
  const dialog = page.getByRole("dialog", { name: "Cancel order" });
  await expect(dialog.getByText("This cancels the order and releases reserved stock.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByRole("heading", { name: "Order canceled" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Order canceled" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);

  await page.getByRole("link", { name: "Continue shopping" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Products" })).toBeVisible();
  await expect(page.getByTestId("cart-count")).toHaveCount(0);
  expect(traffic.responses.some((body) => body.includes(token))).toBe(false);
});

test("charges the delivery rate the shopper chooses", async ({ page }) => {
  test.skip(!deliveryFixture, "needs the seeded delivery offer");
  await openCheckout(page);
  const { id, token } = await cartToken(page);
  const delivery = deliverySection(page);
  await fillAddress(page);
  const standard = delivery.getByRole("radio", { name: /Standard/ });
  const express = delivery.getByRole("radio", { name: /Express/ });
  await expect(express).toBeVisible();
  await expect(standard).not.toBeChecked();
  await expect(express).not.toBeChecked();
  await expect(express).toHaveAccessibleName(/\$9\.50.*Estimated delivery/);
  await expect(page.getByRole("button", { name: "Place order" })).toBeDisabled();

  await express.check();
  const summary = page.getByRole("complementary", { name: "Order summary" });
  await expect(summary.getByText("$9.50")).toBeVisible();
  const cart = await storeApi(`/carts/${id}`, { token });
  const chosen = cart.fulfillments[0].delivery_rates.find((rate: { selected: boolean }) => rate.selected);
  expect(chosen.name).toBe("Express");
  await expectNoOverflow(page);

  await page.reload();
  await expect(express).toBeChecked();
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText("$9.50")).toBeVisible();
  const order = await storeApi(`/orders/${page.url().split("/").at(-1)}`, { token });
  expect(order.delivery_total).toMatch(/^9\.50*$/);
});

test("ships no secrets in client bundles", async ({ page }) => {
  await page.goto(shop);
  const dir = ".next/static";
  const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".js"));
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const code = readFileSync(join(dir, file), "utf8");
    for (const secret of [apiKey, apiUrl, "ECOM_PUBLISHABLE_KEY", "x-ecom-api-key", "ECOM_COOKIE_SECRET"]) {
      expect(code.includes(secret), `${file} leaks server configuration`).toBe(false);
    }
  }
});

test("hides another session's checkout and order", async ({ page }) => {
  const id = crypto.randomUUID();
  for (const path of ["checkout", "order-placed"]) {
    await page.goto(`${shop}/${path}/${id}`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
  await page.goto(`${shop}/products/does-not-exist`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("serves a fresh script nonce and a bounded image policy", async ({ page }) => {
  const policy = async () => {
    const response = await page.goto(shop);
    return response!.headers()["content-security-policy"];
  };
  const first = await policy();
  const second = await policy();
  const nonce = (value: string) => value.match(/'nonce-([^']+)'/)?.[1];
  expect(nonce(first)).toBeTruthy();
  expect(nonce(first)).not.toBe(nonce(second));
  expect(first).not.toMatch(/script-src[^;]*unsafe-inline/);
  const images = second.match(/img-src ([^;]*)/)![1].split(" ");
  const allowed = ["'self'", "data:", new URL(apiUrl).origin];
  const extra = live ? process.env.ECOM_IMAGE_ORIGIN : undefined;
  if (extra) allowed.push(new URL(extra).origin);
  expect(images).toEqual([...new Set(allowed)]);
});
