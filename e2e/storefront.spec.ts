import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { applyCode, expectTotalsAddUp, addFirstProduct, apiKey, apiUrl, cartToken, choosePayLater, deliveryFixture, deliverySection, expect, expectNoOverflow, fillAddress, fillCheckout, live, openCheckout, openPayment, paymentFixture, paymentWebhook, shop, storeApi, test } from "./support";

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
  await expect(page.getByText("Checking out as a guest. Sign in to use saved addresses.")).toBeVisible();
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
  await choosePayLater(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText("$9.50")).toBeVisible();
  const order = await storeApi(`/orders/${page.url().split("/").at(-1)}`, { token });
  expect(order.delivery_total).toMatch(/^9\.50*$/);
});

test("applies and removes coupon codes and shows totals that add up", async ({ page }) => {
  test.skip(!deliveryFixture, "needs the seeded coupons and tax");
  const { drawer } = await addFirstProduct(page);
  await drawer.getByRole("link", { name: "View cart" }).click();
  const summary = page.getByRole("main").getByRole("complementary", { name: "Order summary" });
  await expect(summary.getByText("Enter a coupon or gift card code.")).toBeVisible();
  await expect(summary.getByText("No code applied.")).toBeVisible();
  await expect(summary.getByText("No discounts, fees, or taxes apply yet.")).toBeVisible();

  const field = summary.getByLabel("Coupon or gift card code");
  await field.fill("nope");
  await summary.getByRole("button", { name: "Apply code" }).click();
  await expect(summary.getByText("We could not find that code. Check the spelling and try again.")).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription("We could not find that code. Check the spelling and try again.");
  await applyCode(page, "OLD");
  await expect(summary.getByText("This code has expired. Try another code.")).toBeVisible();

  await applyCode(page, "SAVE10");
  await expect(summary.getByText("Code applied.")).toBeVisible();
  await expect(summary.getByText("Promotion (Save ten)")).toBeVisible();
  await expect(summary.getByText("−$2.50")).toBeVisible();
  expect(await expectTotalsAddUp(summary)).toBe("$22.50");
  await expectNoOverflow(page);

  await applyCode(page, "save10");
  await expect(summary.getByText("This code is already applied.")).toBeVisible();
  await applyCode(page, "BIG");
  await expect(summary.getByText("big is saved but does not apply to this cart yet.")).toBeVisible();
  await expect(summary.getByText("Code saved.")).toBeVisible();
  await expect(summary.getByText("Code applied.")).toHaveCount(0);
  await summary.getByRole("button", { name: "Remove code: big" }).click();
  await page.getByRole("button", { name: "Keep code" }).click();
  await summary.getByRole("button", { name: "Remove code: big" }).click();
  const dialog = page.getByRole("dialog", { name: "Remove code" });
  await expect(dialog.getByText("Removing big may change your total.")).toBeVisible();
  await dialog.getByRole("button", { name: "Remove code" }).click();
  await expect(summary.getByText("Code removed.")).toBeVisible();
  await expect(summary.getByRole("button", { name: "Remove code: big" })).toHaveCount(0);

  await summary.getByRole("link", { name: "Check out" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  const checkout = page.getByRole("complementary", { name: "Order summary" });
  await page.getByLabel("State (optional)").fill("TX");
  await fillCheckout(page);
  await expect(checkout.getByText("Sales 10%")).toBeVisible();
  expect(await expectTotalsAddUp(checkout)).toBe("$24.75");

  await checkout.getByRole("button", { name: "Remove code: save10" }).click();
  await page.getByRole("dialog", { name: "Remove code" }).getByRole("button", { name: "Remove code" }).click();
  await expect(checkout.getByTestId("total")).toHaveText("$27.50");
  await applyCode(page, "SAVE10");
  await expect(checkout.getByTestId("total")).toHaveText("$24.75");
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await expectNoOverflow(page);

  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 45_000 });
  const main = page.getByRole("main");
  await expect(main.getByText("Promotion (Save ten)")).toBeVisible();
  await expect(main.getByText("Sales 10%")).toBeVisible();
  expect(await expectTotalsAddUp(main)).toBe("$24.75");
  await expectNoOverflow(page);
});

test("keeps cart changes when the shopper goes back", async ({ page }) => {
  test.skip(!deliveryFixture, "needs the seeded coupons and delivery offer");
  const { drawer } = await addFirstProduct(page);
  await drawer.getByRole("link", { name: "View cart" }).click();
  const summary = page.getByRole("main").getByRole("complementary", { name: "Order summary" });
  await applyCode(page, "..");
  await expect(summary.getByTestId("total")).toHaveText("$20.00");

  await page.getByRole("banner").getByRole("link").first().click();
  await expect(page).toHaveURL(shop);
  await page.goBack();
  await expect(summary.getByRole("button", { name: "Remove code: .." })).toBeVisible();
  await expect(summary.getByTestId("total")).toHaveText("$20.00");

  await summary.getByRole("button", { name: "Remove code: .." }).click();
  await page.getByRole("dialog", { name: "Remove code" }).getByRole("button", { name: "Remove code" }).click();
  await expect(summary.getByText("No code applied.")).toBeVisible();
  await expect(summary.getByTestId("total")).toHaveText("$25.00");

  await summary.getByRole("link", { name: "Check out" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await page.getByLabel("State (optional)").fill("TX");
  await fillAddress(page);
  await expect(page.getByTestId("total")).toHaveText("$27.50");
  await page.goBack();
  await expect(summary.getByTestId("total")).toHaveText("$27.50");

  await page.goForward();
  await deliverySection(page).getByRole("radio", { name: /Express/ }).check();
  await expect(page.getByTestId("total")).toHaveText("$37.95");
  await page.goBack();
  await expect(summary.getByTestId("total")).toHaveText("$37.95");
});

test("places a free order with nothing to pay", async ({ page }) => {
  test.skip(!deliveryFixture, "needs the seeded coupons");
  await openCheckout(page);
  const { token } = await cartToken(page);
  await fillCheckout(page);
  await applyCode(page, "FREE");
  await expect(page.getByText("Nothing to pay for this order.")).toBeVisible();
  await expect(page.getByRole("radio", { name: /Pay later/ })).toHaveCount(0);
  await expect(page.getByTestId("total")).toHaveText("$0.00");
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 45_000 });
  expect(await expectTotalsAddUp(page.getByRole("main"))).toBe("$0.00");
  const order = await storeApi(`/orders/${page.url().split("/").at(-1)}`, { token });
  expect(order.payments).toEqual([]);
});

test.describe("hosted payment", () => {
  test.skip(!paymentFixture, "needs a mock hosted payment page");
  const notCompleted = "Payment was not completed. Choose a payment method and try again.";

  test("pays on the hosted page and places the order once", async ({ page }) => {
    const { cartId } = await openCheckout(page);
    const { token } = await cartToken(page);
    await fillAddress(page);
    await deliverySection(page).getByRole("radio").first().check();
    const card = page.getByRole("radio", { name: /^Card/ });
    await expect(card).not.toBeChecked();
    await card.check();
    await expect(page.getByText("You will finish paying on a secure payment page and come back here.")).toBeVisible();
    await expectNoOverflow(page);
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await expect(page.getByRole("heading", { name: "Mock checkout" })).toBeVisible({ timeout: 30_000 });
    const returned = page.waitForURL(/confirm-payment|order-placed/);
    await page.locator("#pay").click();
    await returned;
    await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText("Keep this page for your order number. We received your payment.")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Card" })).toContainText("$25.00");
    await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
    await expectNoOverflow(page);
    const confirmation = page.url();
    await page.goto(`${shop}/confirm-payment/${cartId}`);
    await expect(page).toHaveURL(confirmation);
    const order = await storeApi(`/orders/${confirmation.split("/").at(-1)}`, { token });
    expect(order.payments).toHaveLength(1);
  });

  test("confirms a hosted payment from the return page without a webhook", async ({ page }) => {
    const { cartId } = await openCheckout(page);
    const { token } = await cartToken(page);
    await openPayment(page);
    await paymentWebhook(false);
    try {
      const confirmed = page.waitForRequest((r) => r.method() === "POST" && r.url().includes(`/confirm-payment/${cartId}`) && Boolean(r.postData()?.includes("sessionId")));
      await page.locator("#pay").click();
      await confirmed;
      await expect(page.getByText("Keep this page for your order number. We received your payment.")).toBeVisible({ timeout: 45_000 });
      const order = await storeApi(`/orders/${page.url().split("/").at(-1)}`, { token });
      expect(order.payments).toHaveLength(1);
    } finally {
      await paymentWebhook(true);
    }
  });

  test("returns to checkout after a canceled payment", async ({ page }) => {
    const { cartId } = await openCheckout(page);
    await openPayment(page);
    await page.locator("#cancel").click();
    await expect(page.getByText(notCompleted)).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(new RegExp(`/checkout/${cartId}\\?payment_error=`));
    await expectNoOverflow(page);

    await page.goto(`${shop}/checkout/${cartId}?payment_error=made-up-value`);
    await expect(page.getByText(notCompleted)).toBeVisible();
    await expect(page.getByText("made-up-value")).toHaveCount(0);

    // A session left open, as Stripe does on cancel, also returns to checkout and can be reused.
    await page.getByRole("radio", { name: /^Card/ }).check();
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await expect(page.getByRole("heading", { name: "Mock checkout" })).toBeVisible({ timeout: 30_000 });
    const hosted = page.url();
    await page.goBack();
    await page.getByRole("radio", { name: /^Card/ }).check();
    await expect(page.getByRole("button", { name: "Continue to payment" })).toBeEnabled();
    await page.goto(`${shop}/confirm-payment/${cartId}`);
    await expect(page.getByText(notCompleted)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("radio", { name: /^Card/ }).check();
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await expect(page).toHaveURL(hosted, { timeout: 30_000 });
  });

  test("waits for a processing payment and offers to check again", async ({ page }) => {
    const { cartId } = await openCheckout(page);
    await openPayment(page);
    await page.clock.install();
    await page.locator("#pending").click();
    await expect(page.getByRole("status", { name: "Confirming your payment" })).toBeVisible({ timeout: 30_000 });
    await expectNoOverflow(page);
    const again = page.getByRole("button", { name: "Check payment again" });
    await expect(async () => {
      await page.clock.runFor(2000);
      await expect(again).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 45_000 });
    await expect(page.getByText("Your payment is still being confirmed. Check again in a moment and do not pay twice.")).toBeVisible();
    await expectNoOverflow(page);
    await again.focus();
    await page.keyboard.press("Enter");
    const checking = page.getByRole("button", { name: "Checking payment" });
    await expect(checking).toBeDisabled();
    await expect(checking).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(checking).toBeFocused();
    await page.goto(`${shop}/checkout/${cartId}`);
    await expect(page).toHaveURL(new RegExp(`/confirm-payment/${cartId}`));
  });

  test("explains a return with no payment to confirm", async ({ page }) => {
    const { cartId } = await openCheckout(page);
    await page.goto(`${shop}/confirm-payment/${cartId}`);
    await expect(page.getByRole("heading", { name: "No payment to confirm" })).toBeVisible();
    await expectNoOverflow(page);
    await page.getByRole("link", { name: "Back to checkout" }).click();
    await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  });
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
