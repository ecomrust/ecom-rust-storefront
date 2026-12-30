import type { Page } from "@playwright/test";
import {
  accountFixture, addFirstProduct, cartToken, choosePayLater, control, deliverySection, expectTotalsAddUp, live, openCheckout, expect, expectNoOverflow, newCustomer, password, registerCustomer, resetLink,
  shipOrder, shop, signInCustomer, signOutCustomer, storeApi, test,
} from "./support";

test.skip(!accountFixture, "needs the contract fake or live-run.mjs");

test("registers, signs in, and keeps the guest cart", async ({ page }, info) => {
  const email = await newCustomer(page);
  const { product } = await addFirstProduct(page);
  const cart = await cartToken(page);
  await page.goto(shop);
  if (info.project.name === "mobile") await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Sign in to see your orders and saved addresses.")).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole("link", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByLabel("First name", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expectNoOverflow(page);

  await registerCustomer(page, email);
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  const attached = await storeApi(`/carts/${cart.id}`, { token: cart.token });
  expect(attached.customer_id).toBeTruthy();
  expect(attached.email).toBe(email);
  expect(attached.items[0].name).toBe(product.name);
  const session = (await page.context().cookies()).filter((c) => /ecom_(access|refresh)$/.test(c.name));
  expect(session).toHaveLength(2);
  expect(session.every((c) => c.httpOnly)).toBe(true);

  await signOutCustomer(page);
  await expect(page.getByTestId("cart-count")).toHaveCount(0);
  expect((await page.context().cookies()).filter((c) => /ecom_(access|refresh|cart)$/.test(c.name))).toHaveLength(0);

  await page.goto(`${shop}/account?next=${encodeURIComponent(`${shop}/products`)}`);
  await signInCustomer(page, email, "wrong password");
  await expect(page.getByText("Email or password is incorrect. Try again or reset your password.")).toBeVisible();
  await signInCustomer(page, email);
  await expect(page).toHaveURL(new RegExp(`${shop}/products$`));

  await addFirstProduct(page);
  const fresh = await cartToken(page);
  expect((await storeApi(`/carts/${fresh.id}`, { token: fresh.token })).customer_id).toBe(attached.customer_id);

  await signOutCustomer(page);
  await page.goto(`${shop}/account?next=${encodeURIComponent("//evil.example/x")}`);
  await signInCustomer(page, email);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${shop}/account$`));
});

test("refreshes an expired session once across parallel requests", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  const context = page.context();
  const before = (await context.cookies()).find((c) => c.name.endsWith("ecom_refresh"))!;
  await context.clearCookies({ name: /ecom_access$/ });
  const statuses = await page.evaluate(async (url) => (await Promise.all([0, 1, 2].map(() => fetch(url)))).map((r) => r.status), `${shop}/account`);
  expect(statuses).toEqual([200, 200, 200]);
  const after = (await context.cookies()).find((c) => c.name.endsWith("ecom_refresh"))!;
  expect(after.value).not.toBe(before.value);
  await page.reload();
  await expect(page.getByText(email)).toBeVisible();
});

test("resets a password from the emailed link", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  await signOutCustomer(page);
  await page.goto(`${shop}/account`);
  await page.getByRole("link", { name: "Forgot password" }).click();
  await expect(page.getByRole("heading", { name: "Forgot password" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("If an account exists for that email, a reset link is on its way. The link works for 15 minutes.")).toBeVisible();
  await expectNoOverflow(page);

  const link = await resetLink(email);
  await addFirstProduct(page);
  const response = await page.goto(link);
  expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page).toHaveURL(new RegExp(`${shop}/account/reset-password$`));
  await expectNoOverflow(page);
  const changed = `${password} again`;
  await page.getByLabel("New password", { exact: true }).fill(changed);
  await page.getByRole("link", { name: /Open cart/ }).click();
  await page.getByRole("dialog", { name: "Cart" }).getByRole("button", { name: "Increase quantity" }).click();
  await expect(page.getByTestId("cart-count")).toHaveText("2");
  await page.getByRole("button", { name: "Close cart" }).click();
  await expect(page).toHaveURL(new RegExp(`${shop}/account/reset-password$`));
  await expect(page.getByLabel("New password", { exact: true })).toHaveValue(changed);
  const posts: string[] = [];
  page.on("request", (request) => request.method() === "POST" && posts.push(request.url()));
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByText("Your password was changed and you are signed in.")).toBeVisible();
  expect(posts.length).toBeGreaterThan(0);
  expect(posts.filter((url) => url.includes("token="))).toEqual([]);
  await expect(page.getByTestId("cart-count")).toHaveText("2");

  await signOutCustomer(page);
  await page.goto(link);
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByText("This reset link is invalid or has expired. Request a new link.")).toBeVisible();
  await page.goto(`${shop}/account/reset-password`);
  await expect(page.getByRole("link", { name: "Request new link" })).toBeVisible();
  await page.goto(`${shop}/account`);
  await signInCustomer(page, email, changed);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});

async function addAddress(page: Page, label: string, street: string) {
  await page.getByRole("button", { name: "Add address" }).click();
  const dialog = page.getByRole("dialog", { name: "Add address" });
  const fields = { "Label (optional)": label, "First name": "Grace", "Last name": "Hopper", Address: street, City: "Denver", "Postal code": "80202" };
  for (const [name, value] of Object.entries(fields)) await dialog.getByLabel(name, { exact: true }).fill(value);
  await dialog.getByRole("button", { name: "Save address" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Address saved.")).toBeVisible();
  await expect(page.getByRole("heading", { name: label })).toBeVisible();
}

test("keeps addresses, checks out with one, and reads the order", async ({ page }) => {
  const email = await newCustomer(page);
  await page.goto(`${shop}/account/orders`);
  await expect(page).toHaveURL(/\/account\?next=/);
  await registerCustomer(page, email);
  await expect(page.getByRole("heading", { name: "No recent orders" })).toBeVisible();
  await expectNoOverflow(page);
  const nav = page.getByRole("navigation", { name: "Account" });
  await nav.getByRole("link", { name: "Orders" }).click();
  await expect(page.getByRole("heading", { name: "No orders yet" })).toBeVisible();
  await nav.getByRole("link", { name: "Addresses" }).click();
  await expect(page.getByRole("heading", { name: "No saved addresses" })).toBeVisible();

  await page.getByRole("button", { name: "Add address" }).click();
  const dialog = page.getByRole("dialog", { name: "Add address" });
  await dialog.getByRole("button", { name: "Save address" }).click();
  await expect(dialog.getByLabel("First name", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await dialog.getByRole("button", { name: "Close form" }).click();
  await addAddress(page, "Home", "1 Home Street");
  await addAddress(page, "Work", "2 Work Street");
  await page.getByRole("button", { name: "Edit address, Work" }).click();
  const edit = page.getByRole("dialog", { name: "Edit address" });
  await edit.getByLabel("Label (optional)").fill("Home");
  await edit.getByRole("button", { name: "Save address" }).click();
  await expect(edit.getByText("Another saved address uses this label. Choose another label.").first()).toBeVisible();
  await edit.getByLabel("Label (optional)").fill("Office");
  await edit.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByRole("heading", { name: "Office" })).toBeVisible();
  await expectNoOverflow(page);

  const { product } = await openCheckout(page);
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Home/ })).toBeChecked();
  await page.getByRole("radio", { name: "Use a new address" }).check();
  await expect(page.getByLabel("Address", { exact: true })).toHaveValue("");
  await page.getByRole("radio", { name: /^Office/ }).check();
  const cart = await cartToken(page);
  await expect.poll(async () => (await storeApi(`/carts/${cart.id}`, { token: cart.token })).shipping_address?.address1).toBe("2 Work Street");
  await deliverySection(page).getByRole("radio").first().check();
  await choosePayLater(page);
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "Place order" }).click();
  const number = await page.getByTestId("order-number").textContent();
  const orderId = page.url().split("/").at(-1)!;
  if (!live) await control({ track: orderId });

  await page.goto(`${shop}/account`);
  await page.getByRole("link", { name: new RegExp(number!) }).click();
  await expect(page.getByRole("heading", { name: `Order ${number}` })).toBeVisible();
  await expect(page.getByRole("link", { name: product.name })).toBeVisible();
  await expect(page.getByText("2 Work Street")).toBeVisible();
  await expect(page.getByText("Pay later")).toBeVisible();
  await expect(page.getByText("Standard")).toBeVisible();
  if (!live) await expect(page.getByText("Tracking: UPS 1Z999")).toBeVisible();
  await expectTotalsAddUp(page.getByRole("main"));
  await expectNoOverflow(page);

  await page.goto(`${shop}/account/addresses`);
  await page.getByRole("button", { name: "Delete address, Office" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete address" }).click();
  await expect(page.getByText("Address deleted.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Office" })).toHaveCount(0);

  await signOutCustomer(page);
  await registerCustomer(page, await newCustomer(page));
  await page.goto(`${shop}/account/orders/${orderId}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("returns to checkout after signing in from it", async ({ page }) => {
  const email = await newCustomer(page);
  await registerCustomer(page, email);
  await signOutCustomer(page);
  const { cartId } = await openCheckout(page);
  await page.getByRole("link", { name: "Sign in" }).click();
  await signInCustomer(page, email);
  await expect(page).toHaveURL(new RegExp(`/checkout/${cartId}$`));
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByLabel("Address", { exact: true })).toHaveValue("");
});

async function placeAsCustomer(page: Page) {
  await openCheckout(page);
  for (const [label, value] of Object.entries({ "First name": "Grace", "Last name": "Hopper", Address: "1 Main Street", City: "Denver", "Postal code": "80202" })) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await deliverySection(page).getByRole("radio").first().check();
  await choosePayLater(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByTestId("order-number")).toBeVisible();
  return page.url().split("/").at(-1)!;
}

test("hides a customer's purchases once the session cookie is gone", async ({ page }) => {
  await registerCustomer(page, await newCustomer(page));
  const orderId = await placeAsCustomer(page);
  const { cartId } = await openCheckout(page);
  await page.context().clearCookies({ name: /ecom_(access|refresh)$/ });
  await page.goto(`${shop}/checkout/${cartId}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto(`${shop}/order-placed/${orderId}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto(shop);
  await expect(page.getByTestId("cart-count")).toHaveCount(0);
});

test("drops an earlier customer's purchases when another customer signs in", async ({ page }) => {
  const second = await newCustomer(page);
  await registerCustomer(page, second);
  await signOutCustomer(page);
  await page.goto(`${shop}/account/forgot-password`);
  await page.getByLabel("Email", { exact: true }).fill(second);
  await page.getByRole("button", { name: "Send reset link" }).click();
  const link = await resetLink(second);

  await registerCustomer(page, await newCustomer(page));
  const orderId = await placeAsCustomer(page);
  const first = (await page.context().cookies()).find((c) => c.name.endsWith("ecom_refresh"))!;
  const { token } = JSON.parse(Buffer.from(first.value.split(".")[0], "base64url").toString());
  await page.goto(link);
  await page.getByLabel("New password", { exact: true }).fill(`${password} again`);
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByText(second)).toBeVisible();
  await page.goto(`${shop}/order-placed/${orderId}`);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(storeApi("/auth/refresh", { method: "POST", body: { refresh_token: token } })).rejects.toThrow("401");
});

test("shows empty gift card and store credit balances", async ({ page }) => {
  await registerCustomer(page, await newCustomer(page));
  await page.goto(`${shop}/account/gift-cards`);
  await expect(page.getByRole("heading", { name: "No gift cards on your account" })).toBeVisible();
  await expect(page.getByText("Enter a gift card code at checkout to use one.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No store credit yet" })).toBeVisible();
  await expectNoOverflow(page);
});

test("applies store credit at checkout and shows the remaining balance", async ({ page }) => {
  const email = live ? process.env.E2E_CREDIT_EMAIL : await newCustomer(page);
  test.skip(!email, "needs a customer with store credit");
  if (live) {
    await newCustomer(page);
    await page.goto(`${shop}/account`);
    await signInCustomer(page, email!);
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  } else {
    await registerCustomer(page, email!);
    await control({ customer: email, storeCredit: "15.00", giftCard: "OWNED10" });
  }
  await page.goto(`${shop}/account`);
  await expect(page.getByRole("heading", { name: "Store credit" })).toBeVisible();
  await page.goto(`${shop}/account/gift-cards`);
  if (!live) await expect(page.getByText("OWNED10")).toBeVisible();
  await expect(page.getByText(live ? /Remaining: \$/ : "Remaining: $15.00")).toBeVisible();
  await expectNoOverflow(page);

  await addFirstProduct(page);
  await openCheckout(page);
  for (const [label, value] of Object.entries({ "First name": "Grace", "Last name": "Hopper", Address: "1 Main Street", City: "Denver", "Postal code": "80202" })) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await deliverySection(page).getByRole("radio").first().check();
  await page.getByLabel("Use store credit").click();
  await expect(page.getByLabel("Use store credit")).toBeChecked();
  await expect(page.getByText("Store credit applied")).toBeVisible();
  if (await page.getByText("Nothing to pay for this order.").isVisible()) {
    await expect(page.getByText("Amount due")).toHaveCount(0);
  } else {
    await expect(page.getByText("Amount due")).toBeVisible();
    await choosePayLater(page);
  }
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("main").getByText("Store credit applied")).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: /^Store credit/ })).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: /^Gift card/ })).toHaveCount(0);
  const orderId = page.url().split("/").at(-1)!;
  await page.goto(`${shop}/account/orders/${orderId}`);
  await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: /^Store credit/ })).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: /^Gift card/ })).toHaveCount(0);
});

test("requests a return for a shipped order", async ({ page }) => {
  await registerCustomer(page, await newCustomer(page));
  const listed = await storeApi("/products");
  const product = listed.data.find((p: { purchasable: boolean; digital?: boolean }) => p.purchasable && !p.digital);
  await page.goto(`${shop}/products/${product.slug}`);
  await page.getByRole("button", { name: "Increase quantity" }).click();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("dialog", { name: "Cart" }).getByRole("link", { name: "Check out" }).click();
  for (const [label, value] of Object.entries({ "First name": "Grace", "Last name": "Hopper", Address: "1 Main Street", City: "Denver", "Postal code": "80202" })) {
    await page.getByLabel(label, { exact: true }).fill(value);
  }
  await deliverySection(page).getByRole("radio").first().check();
  await choosePayLater(page);
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByTestId("order-number")).toBeVisible();
  const orderId = page.url().split("/").at(-1)!;
  await page.goto(`${shop}/account/orders/${orderId}`);
  await expect(page.getByText("No returns requested")).toBeVisible();
  await expect(page.getByText("Returned items from this order will be listed here.")).toBeVisible();
  await expect(page.getByText("Nothing on this order can be returned right now.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request return" })).toHaveCount(0);
  await expectNoOverflow(page);

  await shipOrder(orderId);
  await page.reload();
  await expect(page.getByRole("button", { name: "Request return" })).toBeVisible();
  await page.getByRole("button", { name: "Request return" }).click();
  await expect(page.getByText("Select the items you want to return.")).toBeVisible();
  await page.getByLabel(`Return ${product.name}`).check();
  const quantity = page.getByRole("group", { name: `Quantity, ${product.name}` });
  await expect(quantity.getByRole("button", { name: "Increase quantity" })).toBeEnabled();
  await quantity.getByRole("button", { name: "Increase quantity" }).click();
  await expect(quantity.getByRole("button", { name: "Increase quantity" })).toBeDisabled();
  if (await page.getByLabel("Reason (optional)").count()) {
    await page.getByLabel("Reason (optional)").selectOption({ label: "Damaged" });
  }
  await page.getByLabel("Note (optional)").fill("Too small");
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "Request return" }).click();
  const dialog = page.getByRole("dialog", { name: "Request return" });
  await expect(dialog.getByText("Send this return request for 2 to the store for review.")).toBeVisible();
  await dialog.getByRole("button", { name: "Keep items" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Request return" }).click();
  await page.getByRole("dialog", { name: "Request return" }).getByRole("button", { name: "Request return" }).click();
  await expect(page.getByText("Return requested. The store will review it.")).toBeVisible();
  await expect(page).not.toHaveURL(/returned=1/);
  await expect(page.getByText("requested", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Returns" }).locator("..").getByText(`2 × ${product.name}`)).toBeVisible();
  await expect(page.getByText("Nothing on this order can be returned right now.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request return" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Return requested. The store will review it.")).toHaveCount(0);
  await expect(page.getByText("Nothing on this order can be returned right now.")).toBeVisible();
  await expectNoOverflow(page);
});

