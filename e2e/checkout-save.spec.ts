import type { Page, Route } from "@playwright/test";
import { applyCode, addFirstProduct, cartToken, choosePayLater, deliveryFixture, deliverySection, expect, expectNoOverflow, fillAddress, fillCheckout, openCheckout, shop, storeApi, test } from "./support";

type Kind = "email" | "shipping_address" | "selected_delivery_rate_id" | "submissionKey";

function kindOf(route: Route): Kind | "reload" | undefined {
  const request = route.request();
  if (request.method() !== "POST" || !request.headers()["next-action"]) return undefined;
  const body = request.postData() ?? "";
  for (const kind of ["submissionKey", "email", "shipping_address", "selected_delivery_rate_id"] as const) {
    if (body.includes(`"${kind}"`)) return kind;
  }
  return body ? "reload" : undefined;
}

/** Lets a test hold or fail checkout actions as they leave the browser. */
async function intercept(page: Page) {
  const sent: Kind[] = [];
  const handlers: Partial<Record<Kind, (route: Route) => Promise<void>>> = {};
  await page.route(`**${shop}/checkout/**`, async (route) => {
    const kind = kindOf(route);
    if (kind && kind !== "reload") {
      sent.push(kind);
      const handler = handlers[kind];
      if (handler) return handler(route);
    }
    await route.continue();
  });
  return {
    sent,
    fail: (kind: Kind) => (handlers[kind] = (route) => route.abort()),
    hold: (kind: Kind) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      handlers[kind] = async (route) => {
        await held;
        await route.continue();
      };
      return () => {
        delete handlers[kind];
        release();
      };
    },
    heal: (kind: Kind) => delete handlers[kind],
  };
}

async function kernelCart(page: Page) {
  const { id, token } = await cartToken(page);
  return storeApi(`/carts/${id}`, { token });
}

const unreachable = "The store is not responding. Try again in a moment.";

test("Place order resends a failed address save and never submits the old one", async ({ page }) => {
  const actions = await intercept(page);
  await openCheckout(page);
  await fillCheckout(page);
  await expect.poll(async () => (await kernelCart(page)).delivery_method_id).toBeTruthy();
  const place = page.getByRole("button", { name: "Place order" });
  const banner = page.getByText(unreachable);

  actions.fail("shipping_address");
  await page.getByLabel("Postal code").fill("78702");
  await page.getByLabel("Email", { exact: true }).fill("second@example.com");
  await page.getByLabel("Email", { exact: true }).blur();
  // A later successful save leaves this failure visible.
  await expect.poll(async () => (await kernelCart(page)).email).toBe("second@example.com");
  await expect(banner).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("third@example.com");
  await expect.poll(async () => (await kernelCart(page)).email).toBe("third@example.com");
  await expect(banner).toBeVisible();
  await expect(deliverySection(page).getByText("Could not load delivery rates. Retry or check the shipping address.")).toBeVisible();

  await place.click();
  await expect.poll(() => actions.sent.filter((k) => k === "shipping_address").length).toBeGreaterThan(2);
  await expect(place).toBeEnabled();
  expect(actions.sent).not.toContain("submissionKey");
  expect((await kernelCart(page)).shipping_address.postal_code).toBe("78701");

  actions.heal("shipping_address");
  actions.fail("submissionKey");
  await place.click();
  await expect.poll(() => actions.sent.includes("submissionKey")).toBe(true);
  expect((await kernelCart(page)).shipping_address.postal_code).toBe("78702");
});

test("Place order retries a failed delivery method save", async ({ page }) => {
  const actions = await intercept(page);
  await openCheckout(page);
  actions.fail("selected_delivery_rate_id");
  await fillCheckout(page);
  const banner = page.getByText(unreachable);
  await expect(banner).toBeVisible();
  await page.getByLabel("City", { exact: true }).fill("Dallas");
  await expect.poll(async () => (await kernelCart(page)).shipping_address?.city).toBe("Dallas");
  await expect(banner).toBeVisible();

  const place = page.getByRole("button", { name: "Place order" });
  await place.click();
  await expect.poll(() => actions.sent.filter((k) => k === "selected_delivery_rate_id").length).toBe(2);
  await expect(place).toBeEnabled();
  expect(actions.sent).not.toContain("submissionKey");

  actions.heal("selected_delivery_rate_id");
  // Stop at the placement call once the resave has landed.
  actions.fail("submissionKey");
  await place.click();
  await expect.poll(() => actions.sent.includes("submissionKey")).toBe(true);
  expect((await kernelCart(page)).delivery_method_id).toBeTruthy();
});

test("saves edits made while a checkout save is pending", async ({ page }) => {
  const actions = await intercept(page);
  await openCheckout(page);
  const release = actions.hold("email");
  const email = page.getByLabel("Email", { exact: true });
  await email.fill("first@example.com");
  await expect.poll(() => actions.sent).toContain("email");
  await email.fill("latest@example.com");
  await email.blur();
  release();
  await expect.poll(async () => (await kernelCart(page)).email).toBe("latest@example.com");
  await expect(email).toHaveValue("latest@example.com");
});

test("does not place an order whose saved details changed in another tab", async ({ page }) => {
  await openCheckout(page);
  await fillCheckout(page);
  await expect.poll(async () => (await kernelCart(page)).delivery_method_id).toBeTruthy();
  const { id, token } = await cartToken(page);
  await storeApi(`/carts/${id}`, { method: "PATCH", token, body: { email: "other@example.com" } });
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByText("Some checkout details are not saved yet.")).toBeVisible();
  expect((await kernelCart(page)).completed_at).toBeNull();
});

test("the cart drawer finds a cart started in another tab", async ({ page, context }) => {
  await page.goto(`${shop}/products`);
  await addFirstProduct(await context.newPage());
  await page.getByRole("link", { name: "Open cart" }).click();
  await expect(page.getByRole("dialog", { name: "Cart" }).getByText("1 item")).toBeVisible();
});

test("loads delivery rates after an address and retries a failed load", async ({ page }) => {
  const actions = await intercept(page);
  await openCheckout(page);
  const delivery = deliverySection(page);
  await expect(delivery.getByText("Enter your shipping address to see delivery rates.")).toBeVisible();
  await expect(delivery.getByRole("radio")).toHaveCount(0);

  const release = actions.hold("shipping_address");
  await fillAddress(page);
  await expect(delivery.getByText("Loading delivery rates")).toBeVisible();
  await expect.poll(() => actions.sent).toContain("shipping_address");
  release();
  await expect(delivery.getByRole("radio").first()).toBeVisible();

  actions.fail("shipping_address");
  await page.getByLabel("City", { exact: true }).fill("Dallas");
  await expect(delivery.getByText("Could not load delivery rates. Retry or check the shipping address.")).toBeVisible();
  await expectNoOverflow(page);
  actions.heal("shipping_address");
  await delivery.getByRole("button", { name: "Retry delivery rates" }).click();
  await expect(delivery.getByRole("radio").first()).toBeVisible();
  expect((await kernelCart(page)).shipping_address.city).toBe("Dallas");
});

test("marks delivery busy while a chosen rate saves", async ({ page }) => {
  const actions = await intercept(page);
  await openCheckout(page);
  const delivery = deliverySection(page);
  const release = actions.hold("selected_delivery_rate_id");
  await fillAddress(page);
  await delivery.getByRole("radio").first().check();
  await expect.poll(() => actions.sent).toContain("selected_delivery_rate_id");
  await expect(delivery).toHaveAttribute("aria-busy", "true");
  release();
  await expect(delivery).not.toHaveAttribute("aria-busy");
});

test("saves a lone delivery rate and explains an address without delivery", async ({ page }) => {
  test.skip(!deliveryFixture, "needs the seeded delivery offer");
  await openCheckout(page);
  const delivery = deliverySection(page);
  const country = page.getByLabel("Country code", { exact: true });
  const place = page.getByRole("button", { name: "Place order" });
  await country.fill("CA");
  await fillAddress(page);
  await expect(delivery.getByRole("radio", { name: /Standard/ })).toBeChecked();
  await expect.poll(async () => (await kernelCart(page)).fulfillments[0]?.selected_delivery_rate_id).toBeTruthy();
  await choosePayLater(page);
  await expect(place).toBeEnabled();

  await country.fill("FR");
  await expect(delivery.getByText("No delivery options for this address")).toBeVisible();
  await expect(delivery.getByText("Check the address or try a different one.")).toBeVisible();
  await expect(place).toBeDisabled();
  await expectNoOverflow(page);

  await country.fill("CA");
  await expect(delivery.getByRole("radio", { name: /Standard/ })).toBeChecked();
  await expect.poll(async () => (await kernelCart(page)).fulfillments[0]?.selected_delivery_rate_id).toBeTruthy();
  await place.click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible({ timeout: 45_000 });
});

test("leaves delivery idle when another tab changed the rate", async ({ page }) => {
  test.skip(!deliveryFixture, "needs the seeded delivery offer");
  await openCheckout(page);
  await fillCheckout(page);
  await expect.poll(async () => (await kernelCart(page)).delivery_method_id).toBeTruthy();
  const { id, token } = await cartToken(page);
  const [parcel] = (await kernelCart(page)).fulfillments;
  const other = parcel.delivery_rates.find((rate: { selected: boolean }) => !rate.selected);
  await storeApi(`/carts/${id}/fulfillments/${parcel.id}`, { method: "PATCH", token, body: { selected_delivery_rate_id: other.id } });
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByText("Some checkout details are not saved yet.")).toBeVisible();
  await expect(deliverySection(page)).not.toHaveAttribute("aria-busy");
});

test("holds Place order while a code applies and reports stale totals", async ({ page }) => {
  await openCheckout(page);
  await fillCheckout(page);
  await expect.poll(async () => (await kernelCart(page)).delivery_method_id).toBeTruthy();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**${shop}/checkout/**`, async (route) => {
    if (!route.request().headers()["next-action"]) return route.continue();
    await held;
    await route.abort();
  });
  await applyCode(page, "anything");
  await expect(page.getByRole("button", { name: "Applying code" })).toBeDisabled();
  await expect(page.getByText("Updating totals")).toBeVisible();
  await expect(page.getByRole("button", { name: "Place order" })).toBeDisabled();
  release();
  await expect(page.getByText("Could not apply this code. Check the code and try again.")).toBeVisible();
  await expect(page.getByText("Could not update your totals. Refresh the page to try again.")).toBeVisible();
  await expectNoOverflow(page);
});

test("leaves focus in another field when a code apply finishes", async ({ page }) => {
  await openCheckout(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**${shop}/checkout/**`, async (route) => {
    if (route.request().postData()?.includes("unknown-code")) await held;
    await route.continue();
  });
  await applyCode(page, "unknown-code");
  await expect(page.getByRole("button", { name: "Applying code" })).toBeDisabled();
  const first = page.getByLabel("First name", { exact: true });
  await first.click();
  await page.keyboard.type("Gr");
  release();
  await expect(page.getByText("We could not find that code. Check the spelling and try again.")).toBeVisible();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(first).toBeFocused();
  await page.keyboard.type("ace");
  await expect(first).toHaveValue("Grace");
});
