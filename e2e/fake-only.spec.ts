import { downloadLink, newCustomer, registerCustomer, choosePayLater, cartToken, addFirstProduct, applyCode, expectTotalsAddUp, control, deliverySection, expect, expectNoOverflow, fillAddress, fillCheckout, live, openCheckout, openPayment, shop, storeApi, test } from "./support";

test.skip(live, "needs the contract fake's controls");

test("shows a returns load error on account order detail", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  await addFirstProduct(page);
  await openCheckout(page);
  for (const [label, value] of Object.entries({ "First name": "Grace", "Last name": "Hopper", Address: "1 Main Street", City: "Denver", "Postal code": "80202" })) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await deliverySection(page).getByRole("radio").first().check();
  await choosePayLater(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByTestId("order-number")).toBeVisible();
  const orderId = page.url().split("/").at(-1)!;
  await control({ customer: email, returnsDown: true });
  await page.goto(`${shop}/account/orders/${orderId}`);
  await expect(page.getByText("Could not load your returns. Retry to see them.")).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Order R/ })).toBeVisible();
  await control({ customer: email, returnsDown: false });
  await page.getByRole("button", { name: "Retry returns" }).click();
  await expect(page.getByText("No returns requested")).toBeVisible();
  await expectNoOverflow(page);
});

test("shows a gift card balance error", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  await control({ customer: email, cardsDown: true });
  await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Gift cards and credit" }).click();
  await expect(page.getByText("Could not load your gift cards. Retry to see them.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No store credit yet" })).toBeVisible();
  await expect(page.getByText("Could not load your store credit. Retry to see it.")).toHaveCount(0);
  await expectNoOverflow(page);
});

test("keeps the account overview when store credit fails to load", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  await control({ customer: email, storeCredit: "15.00", creditsDown: true });
  await page.goto(`${shop}/account`);
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByRole("heading", { name: "No recent orders" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Default address" })).toBeVisible();
  await expect(page.getByText("Could not load your store credit. Retry to see it.")).toBeVisible();
  await expect(page.getByText("Could not load your account. Retry, or sign in again.")).toHaveCount(0);
  await expectNoOverflow(page);
});

test("shows a store credit balance error", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  await control({ customer: email, creditsDown: true });
  await page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Gift cards and credit" }).click();
  await expect(page.getByText("Could not load your store credit. Retry to see it.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No gift cards on your account" })).toBeVisible();
  await expect(page.getByText("Could not load your gift cards. Retry to see them.")).toHaveCount(0);
  await expectNoOverflow(page);
});

test("pages through products and shows empty and unavailable states", async ({ page }) => {
  await page.goto(`${shop}/products`);
  await expect(page.getByTestId("product-card")).toHaveCount(24);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page.getByTestId("product-card")).toHaveCount(3);

  await page.goto(`${shop}/c/seasonal`);
  await expect(page.getByText("This category has no published products yet.")).toBeVisible();

  await page.goto(`${shop}/products/canvas-tote`);
  await expect(page.getByText("Out of stock")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeDisabled();

  await page.goto(`${shop}/products/sample-scarf`);
  await page.getByRole("button", { name: "M", exact: true }).click();
  await expect(page.getByText("Unavailable")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeDisabled();

  await page.goto(`${shop}/products/linen-shirt`);
  await page.getByRole("button", { name: "M", exact: true }).click();
  await expect(page.getByText("$27.00")).toBeVisible();
  await expect(page).toHaveURL(/variant=/);
  await page.getByRole("button", { name: "Show image 2" }).click();
  await expect(page.getByRole("img", { name: "Linen Shirt view 2" })).toBeVisible();
});

test("explains an oversell in the cart", async ({ page }) => {
  await control({ stock: { name: "Limited Mug", value: 2 } });
  await page.goto(`${shop}/products/limited-mug`);
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Increase quantity" }).click();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This quantity is no longer available." })).toBeVisible();
});

test("maps checkout failures", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  await fillCheckout(page);
  const place = page.getByRole("button", { name: "Place order" });
  await expect(place).toBeEnabled();

  await control({ cart: cartId, outcome: "checkout_incomplete" });
  await place.click();
  await expect(page.getByText("Checkout is incomplete. Fill the missing fields listed above and place the order again.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: /^Shipping address$/ })).toBeVisible();

  await expect(place).toBeEnabled();
  await control({ cart: cartId, outcome: "out_of_stock" });
  await place.click();
  await expect(page.getByText("This quantity is no longer available. Return to the cart and lower the quantity.")).toBeVisible();
  await expectNoOverflow(page);

  await control({ cart: cartId, outcome: "provider_outcome_unknown" });
  await place.click();
  const unknown = page.getByText("Payment outcome is unknown. Do not retry. Staff will confirm the payment on the order.");
  await expect(unknown).toBeVisible();
  await expect(place).toHaveCount(0);
  await page.reload();
  await expect(unknown).toBeVisible();
  await expect(place).toHaveCount(0);
});

test("holds checkout while totals update", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  await fillCheckout(page);
  await expect(page.getByRole("button", { name: "Place order" })).toBeEnabled();
  await control({ cart: cartId, stale: true });
  await page.reload();
  await expect(page.getByRole("button", { name: "Updating totals" })).toBeDisabled();
});

test("shows kernel field errors on the matching checkout input", async ({ page }) => {
  await openCheckout(page);
  await fillCheckout(page);
  const email = page.getByLabel("Email", { exact: true });
  await email.fill("taken@example.com");
  await email.blur();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAccessibleDescription("Email is already in use");
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("button", { name: "Place order" })).toBeEnabled();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
});

test("asks for a new delivery rate when the offered rates changed", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  await fillAddress(page);
  const express = deliverySection(page).getByRole("radio", { name: /Express/ });
  await expect(express).toBeVisible();
  await control({ cart: cartId, requote: true });
  await express.click();
  await expect(page.getByText("Delivery options changed. Choose a delivery rate again.")).toBeVisible();
  await expect(express).not.toBeChecked();
  await express.check();
  await choosePayLater(page);
  await expect(page.getByRole("button", { name: "Place order" })).toBeEnabled();
});

test("shows fees, included tax, and inclusive prices", async ({ page }) => {
  await control({ settings: { fee: "1.25", tax_inclusive: true } });
  try {
    await page.goto(`${shop}/products`);
    await expect(page.getByTestId("product-card").first().getByText("Incl. tax")).toBeVisible();
    await page.goto(`${shop}/products/linen-shirt`);
    await expect(page.getByRole("main").getByText("Incl. tax")).toBeVisible();
    const { drawer } = await addFirstProduct(page);
    await drawer.getByRole("link", { name: "Check out" }).click();
    await page.getByLabel("State (optional)").fill("TX");
    await fillCheckout(page);
    const summary = page.getByRole("complementary", { name: "Order summary" });
    await expect(summary.getByText("Includes $2.27 tax")).toBeVisible();
    await expect(summary.getByText("Handling")).toBeVisible();
    await expect(summary.getByText("Sales 10%")).toHaveCount(0);
    expect(await expectTotalsAddUp(summary)).toBe("$26.25");
  } finally {
    await control({ settings: { fee: null, tax_inclusive: false } });
  }
});

test("explains a discount lost while placing the order", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  await fillCheckout(page);
  await applyCode(page, "SAVE10");
  await expect(page.getByText("Code applied.")).toBeVisible();
  await control({ cart: cartId, outcome: "coupon_code_unavailable" });
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByText("A discount on your cart is no longer available. Review the new total.")).toBeVisible();
});

test("shows a code the kernel saved before its totals failed", async ({ page }) => {
  const { drawer } = await addFirstProduct(page);
  await drawer.getByRole("link", { name: "View cart" }).click();
  const { id } = await cartToken(page);
  const summary = page.getByRole("main").getByRole("complementary", { name: "Order summary" });
  await control({ cart: id, codeFailure: "tax_calculation_refused" });
  await applyCode(page, "SAVE10");
  await expect(summary.getByText("We could not calculate tax for this order. Check the address and try again.")).toBeVisible();
  await expect(summary.getByRole("button", { name: "Remove code: save10" })).toBeVisible();
  await expect(summary.getByTestId("total")).toHaveText("$22.50");

  await page.getByRole("banner").getByRole("link").first().click();
  await expect(page).toHaveURL(shop);
  await page.goBack();
  await expect(summary.getByTestId("total")).toHaveText("$22.50");

  await summary.getByRole("link", { name: "Check out" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await control({ cart: id, codeFailure: "concurrent_update" });
  await page.getByRole("button", { name: "Remove code: save10" }).click();
  await page.getByRole("dialog", { name: "Remove code" }).getByRole("button", { name: "Remove code" }).click();
  await expect(page.getByText("No code applied.")).toBeVisible();
  await expect(page.getByTestId("total")).toHaveText("$25.00");
});

test("keeps the form and its input through a kernel outage", async ({ page }) => {
  const unreachable = "The store is not responding. Try again in a moment.";
  const broken = page.getByText("Could not load this page.");
  const { drawer } = await addFirstProduct(page);
  await drawer.getByRole("link", { name: "View cart" }).click();
  const { id, token } = await cartToken(page);
  const code = page.getByLabel("Coupon or gift card code");
  await expect(code).toBeVisible();

  await control({ cart: id, down: true });
  await applyCode(page, "SAVE10");
  await expect(page.getByText("Could not update your totals. Refresh the page to try again.")).toBeVisible();
  await expect(broken).toHaveCount(0);
  await expect(code).toHaveValue("SAVE10");
  await control({ cart: id, down: false });

  await page.reload();
  await page.getByRole("link", { name: "Check out" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await control({ cart: id, down: true });
  const email = page.getByLabel("Email", { exact: true });
  const first = page.getByLabel("First name", { exact: true });
  await first.fill("Grace");
  await email.fill("early@example.com");
  await email.blur();
  await expect(page.getByText(unreachable)).toBeVisible();
  await expect(broken).toHaveCount(0);
  await expect(email).toHaveValue("early@example.com");
  await expect(first).toHaveValue("Grace");
  await control({ cart: id, down: false });

  await fillCheckout(page);
  await expect.poll(async () => (await storeApi(`/carts/${id}`, { token })).delivery_method_id).toBeTruthy();
  expect((await storeApi(`/carts/${id}`, { token })).email).toBe("shopper@example.com");
  const place = page.getByRole("button", { name: "Place order" });
  await expect(place).toBeEnabled();
  await control({ cart: id, down: true });
  const placed = page.waitForResponse((r) => Boolean(r.request().postData()?.includes("submissionKey")));
  await place.click();
  await placed;
  await expect(page.getByText("Could not update your totals. Refresh the page to try again.")).toBeVisible();
  await expect(page.getByText(unreachable)).toBeVisible();
  await expect(broken).toHaveCount(0);
  await expect(email).toHaveValue("shopper@example.com");
  await expect(first).toHaveValue("Ada");
  await control({ cart: id, down: false });

  await page.reload();
  await choosePayLater(page);
  await expect(place).toBeEnabled();
  await control({ cart: id, down: true });
  await applyCode(page, "SAVE10");
  await expect(page.getByText("Could not update your totals. Refresh the page to try again.")).toBeVisible();
  await expect(broken).toHaveCount(0);
  await expect(code).toHaveValue("SAVE10");
  await expect(first).toHaveValue("Ada");
});

test("reports returned and unknown hosted payments", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  await openPayment(page);
  await control({ cart: cartId, outcome: "returned" });
  await page.locator("#pay").click();
  await expect(page.getByText("Your payment was returned. Review your cart and try again.")).toBeVisible({ timeout: 30_000 });
  await expectNoOverflow(page);

  await page.getByRole("radio", { name: /^Card/ }).check();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await control({ cart: cartId, outcome: "provider_outcome_unknown" });
  await page.locator("#pay").click();
  const unknown = page.getByText("Payment outcome is unknown. Do not retry. Staff will confirm the payment on the order.");
  await expect(unknown).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Check payment again" })).toHaveCount(0);
  await page.reload();
  await expect(unknown).toBeVisible();
  await expectNoOverflow(page);
});

test("retries a confirmation that failed", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  await openPayment(page);
  await control({ cart: cartId, outcome: "out_of_stock" });
  await page.locator("#pay").click();
  await expect(page.getByText("Could not confirm your payment. Check the payment again before paying a second time.")).toBeVisible({ timeout: 30_000 });
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "Check payment again" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 30_000 });

  await page.goto(`${shop}/confirm-payment/${cartId}`);
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
});

test("confirms a settled hosted payment found through the payment cookie", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  await openPayment(page);
  await control({ cart: cartId, session: "paid" });
  await page.goto(`${shop}/confirm-payment/${cartId}`);
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 30_000 });
});

test("shows empty and failed payment method lists", async ({ page }) => {
  await openCheckout(page);
  try {
    await control({ settings: { methods: "none" } });
    await page.reload();
    await expect(page.getByText("No payment methods are available")).toBeVisible();
    await control({ settings: { methods: "down" } });
    await page.reload();
    await expect(page.getByText("Could not load payment methods. Retry to continue checkout.")).toBeVisible();
    await expectNoOverflow(page);
    await control({ settings: { methods: null } });
    await page.getByRole("button", { name: "Retry payment methods" }).click();
    await expect(page.getByRole("radio", { name: /^Card/ })).toBeVisible();
  } finally {
    await control({ settings: { methods: null } });
  }
});

test("shows the payment return error when the store is down", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  await openPayment(page);
  await control({ cart: cartId, down: true });
  await page.locator("#pay").click();
  await expect(page.getByText("Could not confirm your payment. Check the payment again before paying a second time.")).toBeVisible({ timeout: 30_000 });
  await expectNoOverflow(page);
  await control({ cart: cartId, down: false });
  await page.getByRole("button", { name: "Retry page" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 30_000 });
});

for (const [name, query] of [["malformed", "nope"], ["foreign", "00000000-0000-4000-8000-000000000000"]]) {
  test(`confirms the stored payment when the return URL has a ${name} session`, async ({ page }) => {
    const { cartId } = await openCheckout(page);
    await openPayment(page);
    await control({ cart: cartId, session: "paid" });
    await page.goto(`${shop}/confirm-payment/${cartId}?session=${query}`);
    await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 30_000 });
  });
}

test("sends checkout to confirmation once a hosted payment was taken", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  await openPayment(page);
  await control({ cart: cartId, settle: true });
  await page.goto(`${shop}/checkout/${cartId}`);
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 30_000 });
});

test("labels offline methods by name and explains a payment provider outage", async ({ page }) => {
  const { cartId } = await openCheckout(page);
  try {
    await control({ settings: { methods: "bank" } });
    await page.reload();
    await expect(page.getByRole("radio", { name: /^Bank transfer/ })).toBeVisible();
    await expect(page.getByRole("radio", { name: /^Pay later/ })).toHaveCount(1);
  } finally {
    await control({ settings: { methods: null } });
  }
  await fillAddress(page);
  await deliverySection(page).getByRole("radio").first().check();
  await page.getByRole("radio", { name: /^Card/ }).check();
  await control({ cart: cartId, providerDown: true });
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page.getByText("A service needed for checkout is unavailable right now. Try again shortly.")).toBeVisible({ timeout: 30_000 });
  await expectNoOverflow(page);
});

test("shows account outages, paging, and an ended session", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  const { cartId } = await openCheckout(page);
  await control({ customer: email, addressesDown: true });
  await page.reload();
  await expect(page.getByText("Could not load your saved addresses. Enter the address below instead.")).toBeVisible();
  await control({ customer: email, addressesDown: false });
  for (const [label, value] of Object.entries({ "First name": "Grace", "Last name": "Hopper", Address: "1 Main Street", City: "Denver", "Postal code": "80202" })) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await deliverySection(page).getByRole("radio").first().check();
  await choosePayLater(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByTestId("order-number")).toBeVisible();
  const orderId = page.url().split("/").at(-1)!;
  expect(orderId).not.toBe(cartId);
  await control({ cloneOrders: orderId });

  await page.goto(`${shop}/account/orders`);
  const rows = page.getByRole("main").getByRole("listitem");
  await expect(rows).toHaveCount(20);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole("link", { name: "First page" }).click();
  await expect(rows).toHaveCount(20);

  await rows.first().getByRole("link").click();
  await expect(page.getByRole("heading", { name: /^Order R/ })).toBeVisible();
  await control({ customer: email, customerDown: true });
  const nav = page.getByRole("navigation", { name: "Account" });
  await nav.getByRole("link", { name: "Addresses" }).click();
  await expect(page.getByText("Could not load your addresses. Retry, or sign in again.")).toBeVisible();
  await control({ customer: email, customerDown: false });
  await page.getByRole("button", { name: "Retry page" }).click();
  await expect(page.getByRole("heading", { name: "No saved addresses" })).toBeVisible();

  await control({ customer: email, customerDown: true });
  await nav.getByRole("link", { name: "Orders" }).click();
  await expect(page.getByText("Could not load your orders. Retry, or sign in again.")).toBeVisible();
  await control({ customer: email, customerDown: false });
  await page.getByRole("button", { name: "Retry page" }).click();
  await expect(rows).toHaveCount(20);
  await control({ customer: email, customerDown: true });
  await rows.first().getByRole("link").click();
  await expect(page.getByText("Could not load this order. Retry, or go back to your orders.")).toBeVisible();
  await control({ customer: email, customerDown: false });
  await page.getByRole("button", { name: "Retry page" }).click();
  await expect(page.getByRole("heading", { name: /^Order R/ })).toBeVisible();
  await control({ customer: email, customerDown: true });
  await nav.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByText("Could not load your account. Retry, or sign in again.")).toBeVisible();
  await control({ customer: email, customerDown: false });

  await control({ customer: email, revoke: true });
  await page.goto(`${shop}/account/orders`);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("stops checkout when the customer's session was revoked", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  const { cartId } = await openCheckout(page);
  for (const [label, value] of Object.entries({ "First name": "Grace", "Last name": "Hopper", Address: "1 Main Street", City: "Denver", "Postal code": "80202" })) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await deliverySection(page).getByRole("radio").first().check();
  await choosePayLater(page);
  const place = page.getByRole("button", { name: "Place order" });
  await expect(place).toBeEnabled();
  const cart = await cartToken(page);
  await expect.poll(async () => (await storeApi(`/carts/${cartId}`, { token: cart.token })).delivery_method_id).toBeTruthy();
  await control({ customer: email, revoke: true });
  await place.click();
  // Clearing the session refreshes the page, which must keep explaining why checkout closed.
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Your session ended. Sign in again.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Your session ended. Sign in again.")).toBeVisible();
  await expectNoOverflow(page);
  expect((await storeApi(`/carts/${cartId}`, { token: cart.token })).order_id).toBeNull();
  expect((await page.context().cookies()).filter((c) => /ecom_(cart|placed|refresh)$/.test(c.name))).toHaveLength(0);
});

test("explains an ended session on the payment return page", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  const { cartId } = await openCheckout(page);
  await control({ customer: email, revoke: true });
  expect((await page.context().cookies()).some((c) => c.name.endsWith("ecom_access"))).toBe(true);
  await page.goto(`${shop}/confirm-payment/${cartId}`);
  await expect(page.getByText("Your session ended. Sign in again.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expectNoOverflow(page);
});

test("adds to a guest cart on the first press after a revoked session", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  const { product } = await addFirstProduct(page);
  const before = await cartToken(page);
  await page.goto(`${shop}/products/${product.slug}`);
  await control({ customer: email, revoke: true });
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("dialog", { name: "Cart" }).getByText(product.name)).toBeVisible();
  const after = await cartToken(page);
  expect(after.id).not.toBe(before.id);
  expect((await storeApi(`/carts/${after.id}`, { token: after.token })).customer_id).toBeNull();
});

test("keeps a new address form open when an earlier save finishes", async ({ page }) => {
  await registerCustomer(page, await newCustomer(page));
  await page.goto(`${shop}/account/addresses`);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**${shop}/account/addresses`, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Add address" }).click();
  const dialog = page.getByRole("dialog", { name: "Add address" });
  for (const [label, value] of Object.entries({ "First name": "Grace", "Last name": "Hopper", Address: "1 Main Street", City: "Denver", "Postal code": "80202" })) {
    await dialog.getByLabel(label, { exact: true }).fill(value);
  }
  await dialog.getByRole("button", { name: "Save address" }).click();
  await expect(dialog.getByRole("button", { name: "Saving address" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Add address" }).click();
  await dialog.getByLabel("Label (optional)").fill("Work");
  release();
  await expect(page.getByText("Address saved.")).toBeVisible();
  await expect(dialog.getByLabel("Label (optional)")).toHaveValue("Work");
  await expect(dialog.getByRole("checkbox", { name: "Default address" })).not.toBeChecked();
});

test("retries pickup locations and downloads after an outage", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  const { cartId } = await openCheckout(page);
  await control({ cart: cartId, pickupDown: true });
  await page.getByRole("radio", { name: "Pick up in store" }).check();
  await expect(page.getByText("Could not load pickup locations. Retry or choose shipping instead.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Place order" })).toBeDisabled();
  await expectNoOverflow(page);
  await control({ cart: cartId, pickupDown: false });
  await page.getByRole("button", { name: "Retry pickup locations" }).click();
  await expect(page.getByRole("radio", { name: /^Harbor Store/ })).toBeVisible();

  await page.getByRole("radio", { name: /^Harbor Store/ }).check();
  await expect(deliverySection(page).getByRole("radio", { name: /^Store pickup/ })).toBeChecked();
  await choosePayLater(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByTestId("order-number")).toBeVisible();

  await control({ customer: email, downloadsDown: true });
  await page.goto(`${shop}/account/orders`);
  await expect(page.getByText("Could not load your downloads. Retry to see them.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
  await expectNoOverflow(page);
  await control({ customer: email, downloadsDown: false });
  await page.getByRole("button", { name: "Retry downloads" }).click();
  await expect(page.getByText("Could not load your downloads. Retry to see them.")).toHaveCount(0);

  await control({ linksDown: true });
  try {
    const path = `${shop}/downloads/${"a".repeat(32)}.${"b".repeat(64)}`;
    await page.evaluate((to) => (window as unknown as { next: { router: { push: (to: string) => void } } }).next.router.push(to), path);
    await expect(page.getByText("Could not prepare this download. Try again in a moment.")).toBeVisible();
    await expectNoOverflow(page);
  } finally {
    await control({ linksDown: false });
  }
  await page.getByRole("button", { name: "Retry page" }).click();
  await expect(page.getByText(/^This download is not available\./)).toBeVisible();
});

test("retries downloads whose file reads failed without spending another download", async ({ page }) => {
  const email = await newCustomer(page);
  await page.goto(`${shop}/products/sewing-guide`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("dialog", { name: "Cart" }).getByRole("link", { name: "Check out" }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await applyCode(page, "FREE");
  await expect(page.getByText("Nothing to pay for this order.")).toBeVisible();
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
  const link = await downloadLink(email);
  const before = (await control({ usedDownloads: true })) as unknown as { used: number };
  const used = async () => ((await control({ usedDownloads: true })) as unknown as { used: number }).used;

  await control({ fileDown: true });
  try {
    expect((await page.request.get(`/api/downloads/${link.split("/").at(-1)}`)).status()).toBe(502);
    expect((await page.request.get(`/api/downloads/${link.split("/").at(-1)}`)).status()).toBe(502);
    expect(await used()).toBe(before.used + 1);
    await control({ fileDown: false });
    const again = await page.request.get(`/api/downloads/${link.split("/").at(-1)}`);
    expect(again.status()).toBe(200);
    expect(await again.text()).toBe("%PDF sewing guide");
  } finally {
    await control({ fileDown: false });
  }
  expect(await used()).toBe(before.used + 1);
});

test("keeps Download file off during a slow download", async ({ page }) => {
  const email = await newCustomer(page);
  await page.goto(`${shop}/products/sewing-guide`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("dialog", { name: "Cart" }).getByRole("link", { name: "Check out" }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await applyCode(page, "FREE");
  await expect(page.getByText("Nothing to pay for this order.")).toBeVisible();
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
  const link = await downloadLink(email);
  await page.goto(link);
  const before = (await control({ usedDownloads: true })) as unknown as { used: number };
  const used = async () => ((await control({ usedDownloads: true })) as unknown as { used: number }).used;

  await control({ fileDelay: 4500 });
  try {
    const button = page.getByRole("button", { name: /Download file|Starting download/ });
    const pending = page.waitForEvent("download");
    await button.click();
    await expect(page.getByRole("button", { name: "Starting download" })).toBeDisabled();
    await page.waitForTimeout(3200);
    await expect(page.getByRole("button", { name: "Starting download" })).toBeDisabled();
    await page.getByRole("button", { name: "Starting download" }).click({ force: true });
    await pending;
    expect(await used()).toBe(before.used + 1);
  } finally {
    await control({ fileDelay: 0 });
  }
});

test("opens pickup when stock for shipping runs out", async ({ page }) => {
  await page.goto(`${shop}/products/pickup-mug`);
  await expect(page.getByText("In stock", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("dialog", { name: "Cart" }).getByRole("link", { name: "Check out" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await fillAddress(page);
  await expect(page.getByRole("radio", { name: "Pick up in store" })).toBeChecked();
  await expect(page.getByRole("group", { name: "Shipping address" })).toHaveCount(0);
  await expectNoOverflow(page);
  await page.getByRole("radio", { name: /^Harbor Store/ }).check();
  await expect(deliverySection(page).getByRole("radio", { name: /^Store pickup/ })).toBeChecked();
  await choosePayLater(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
  await expect(page.getByText("Harbor Store")).toBeVisible();
});
