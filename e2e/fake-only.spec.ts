import { control, deliverySection, expect, expectNoOverflow, fillAddress, fillCheckout, live, openCheckout, shop, test } from "./support";

test.skip(live, "needs the contract fake's controls");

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
  await expect(page.getByRole("button", { name: "Place order" })).toBeEnabled();
});
