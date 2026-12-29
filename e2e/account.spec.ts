import {
  accountFixture, addFirstProduct, cartToken, expect, expectNoOverflow, newCustomer, password, registerCustomer, resetLink,
  shop, signInCustomer, signOutCustomer, storeApi, test,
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
  const response = await page.goto(link);
  expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page).toHaveURL(new RegExp(`${shop}/account/reset-password$`));
  await expectNoOverflow(page);
  const changed = `${password} again`;
  await page.getByLabel("New password", { exact: true }).fill(changed);
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByText("Your password was changed and you are signed in.")).toBeVisible();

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
