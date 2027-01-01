import { describe, expect, it } from "vitest";
import type { Cart, Payment, PaymentMethod, ProductDetail } from "@ecom/sdk/types";
import { errorCopy, messagesFor } from "@/i18n";
import { forwardedAddress } from "@/lib/api/client";
import { sign, verify } from "@/lib/api/cookies";
import { addressErrors, cartValues, deliveryChoice, digitalOnly, neededSections, sectionValid, serverFieldErrors, unsavedSections, type AddressForm } from "@/lib/checkout/input";
import { offeredMethods, openRequirements, paymentRedirect, paymentState, sectionFor } from "@/lib/checkout/requirements";
import { parseConfig } from "@/lib/config";
import { toClientCart } from "@/lib/data/cart";
import { parseListingParams, listingQuery } from "@/lib/utils/listing";
import { formatMoney, toMinor } from "@/lib/utils/money";
import { initialVariant, purchasable, variantWith } from "@/lib/utils/variants";

describe("money", () => {
  it("formats decimal strings without floating point loss", () => {
    expect(formatMoney("25.00", "USD")).toBe("$25.00");
    expect(formatMoney("9007199254740993.10", "USD")).toBe("$9,007,199,254,740,993.10");
    expect(toMinor("0.1") + toMinor("0.2")).toBe(toMinor("0.3"));
    expect(() => toMinor("1e3")).toThrow();
  });
});

describe("listing", () => {
  it("maps q to a search and drops a malformed cursor", () => {
    const params = parseListingParams({ q: "  shirt ", cursor: "nope" });
    expect(listingQuery(params, "c1")).toEqual({ search: "shirt", categoryId: "c1", cursor: undefined });
  });

  it("drops price filters when prices are hidden", () => {
    const params = parseListingParams({ price_min: "1.00", price_max: "10.00" }, true);
    expect(params.priceMin).toBeUndefined();
    expect(params.priceMax).toBeUndefined();
    expect(listingQuery(params)).toEqual({ search: undefined, categoryId: undefined, cursor: undefined });
  });
});

describe("cookies and config", () => {
  const secret = "s".repeat(32);
  it("rejects tampered cookies", () => {
    const raw = sign({ id: "c", token: "t" }, secret);
    expect(verify(raw, secret)).toEqual({ id: "c", token: "t" });
    const forged = `${Buffer.from('{"id":"x"}').toString("base64url")}.${raw.split(".")[1]}`;
    expect(verify(forged, secret)).toBeUndefined();
  });

  it("names missing variables and requires a production cookie secret", () => {
    expect(() => parseConfig({})).toThrow(/ECOM_API_URL, ECOM_PUBLISHABLE_KEY/);
    expect(() => parseConfig({ ECOM_API_URL: "http://k", ECOM_PUBLISHABLE_KEY: "pk", NODE_ENV: "production" })).toThrow(/ECOM_COOKIE_SECRET/);
    const env = { ECOM_API_URL: "http://k", ECOM_PUBLISHABLE_KEY: "pk", ECOM_COOKIE_SECRET: secret };
    expect(parseConfig(env).imageOrigins).toEqual(["http://k"]);
    expect(parseConfig({ ...env, ECOM_IMAGE_ORIGIN: "https://img.test/files" }).imageOrigins).toEqual(["http://k", "https://img.test"]);
    expect(parseConfig(env).siteUrl).toBeUndefined();
    expect(parseConfig({ ...env, SITE_URL: "https://shop.test/", ECOM_DEV_PAYMENT_ORIGIN: "http://127.0.0.1:12111" })).toMatchObject({
      siteUrl: "https://shop.test", devPaymentOrigin: "http://127.0.0.1:12111",
    });
    expect(parseConfig({ ...env, ECOM_DEV_PAYMENT_ORIGIN: "http://localhost:1" }).devPaymentOrigin).toBe("http://localhost:1");
    expect(parseConfig({ ...env, ECOM_DEV_PAYMENT_ORIGIN: "http://[::1]:1" }).devPaymentOrigin).toBe("http://[::1]:1");
    for (const remote of ["http://pay.example.com", "http://localhost.example.com", "nope"]) {
      expect(() => parseConfig({ ...env, ECOM_DEV_PAYMENT_ORIGIN: remote })).toThrow(/ECOM_DEV_PAYMENT_ORIGIN/);
    }
    expect(() => parseConfig({ ...env, SITE_URL: "shop" })).toThrow(/SITE_URL/);
  });

  it("reads the buyer address only from trusted proxy hops", () => {
    const env = { ECOM_API_URL: "http://k", ECOM_PUBLISHABLE_KEY: "pk", ECOM_COOKIE_SECRET: secret };
    expect(parseConfig(env).trustedProxyHops).toBe(0);
    expect(parseConfig(env).b2bApiKey).toBeUndefined();
    expect(parseConfig({ ...env, ECOM_B2B_PUBLISHABLE_KEY: "pk_b2b" }).b2bApiKey).toBe("pk_b2b");
    expect(parseConfig({ ...env, ECOM_B2B_PUBLISHABLE_KEY: "pk_b2b" }).b2bChannel).toBe("wholesale");
    expect(parseConfig({ ...env, ECOM_TRUSTED_PROXY_HOPS: "2" }).trustedProxyHops).toBe(2);
    expect(() => parseConfig({ ...env, ECOM_TRUSTED_PROXY_HOPS: "-1" })).toThrow(/ECOM_TRUSTED_PROXY_HOPS/);
    const chain = "198.51.100.1, 203.0.113.7, 10.0.0.2";
    expect(forwardedAddress(chain, 0)).toBeUndefined();
    expect(forwardedAddress(chain, 2)).toBe("203.0.113.7");
    expect(forwardedAddress(chain, 4)).toBeUndefined();
    expect(forwardedAddress("2001:db8::1", 1)).toBe("2001:db8::1");
    expect(forwardedAddress("fe80::1%eth0", 1)).toBeUndefined();
    expect(forwardedAddress("unknown", 1)).toBeUndefined();
    expect(forwardedAddress(null, 1)).toBeUndefined();
  });

  it("never sends the cart token to the client", () => {
    expect(toClientCart({ id: "c", token: "t" } as unknown as Cart)).toEqual({ id: "c" });
  });
});

describe("checkout", () => {
  const t = messagesFor("en");
  it("maps requirements and error codes", () => {
    const cart = { requirements: [{ code: "payment_required", step: "payment" }, { code: "email_required", step: "address" }] } as Cart;
    expect(openRequirements(cart).map(sectionFor)).toEqual(["contact"]);
    expect(sectionFor({ code: "ship_address_required", step: "address" })).toBe("address");
    expect(sectionFor({ code: "delivery_method_required", step: "delivery" })).toBe("delivery");
    expect(sectionFor({ code: "out_of_stock", step: "cart" })).toBe("cart");
    expect(errorCopy(t, "out_of_stock")).toMatch(/^This quantity is no longer available/);
    expect(errorCopy(t, "checkout_incomplete")).toMatch(/^Checkout is incomplete/);
    expect(errorCopy(t, "provider_outcome_unknown")).toMatch(/^Payment outcome is unknown/);
    expect(errorCopy(t, "something_new")).toBe(t.errors.action);
  });

  it("detects unknown and processing payments", () => {
    expect(paymentState([{ status: "processing", outcome_unknown: true } as Payment])).toBe("unknown");
    expect(paymentState([{ status: "processing", outcome_unknown: false } as Payment])).toBe("processing");
    expect(paymentState([{ status: "pending", outcome_unknown: false } as Payment])).toBeUndefined();
  });

  it("compares form values with what the kernel stores", () => {
    const fulfillments = [{ id: "f", fulfillment_type: "shipping", selected_delivery_rate_id: "d", delivery_rates: [{ id: "d" }, { id: "e" }] }];
    const cart = { email: "a@b.co", fulfillments, shipping_address: { id: "x", city: "C", country_code: "US", address2: null } } as unknown as Cart;
    const values = cartValues(cart);
    expect(unsavedSections(cart, { ...values, email: " A@B.co " })).toEqual([]);
    expect(unsavedSections(cart, { ...values, address: { ...values.address, postal_code: "2" }, delivery: { f: "e" } })).toEqual(["address", "delivery"]);
    expect(serverFieldErrors({ "shipping_address.city": ["is invalid"], other: ["x"] })).toEqual({ city: "is invalid" });
  });

  it("keeps offered delivery choices and preselects only a lone rate", () => {
    const parcel = (id: string, rates: string[], selected: string | null = null, fulfillment_type = "shipping") =>
      ({ id, fulfillment_type, selected_delivery_rate_id: selected, delivery_rates: rates.map((r) => ({ id: r })) });
    const cart = { fulfillments: [parcel("a", ["1"]), parcel("b", ["2", "3"]), parcel("c", ["4", "5"], "5"), parcel("d", ["6"], null, "digital")] } as unknown as Cart;
    expect(deliveryChoice(cart)).toEqual({ a: "1", b: "", c: "5" });
    expect(deliveryChoice(cart, { b: "3", c: "gone" })).toEqual({ a: "1", b: "3", c: "5" });
    const values = cartValues(cart);
    expect(sectionValid("delivery", { ...values, delivery: deliveryChoice(cart) })).toBe(false);
    expect(sectionValid("delivery", { ...values, delivery: {} })).toBe(false);
    expect(sectionValid("delivery", { ...values, delivery: deliveryChoice(cart, { b: "2" }) })).toBe(true);
  });

  it("needs no address for pickup or digital-only carts", () => {
    const parcel = (fulfillment_type: string) => ({ id: fulfillment_type, fulfillment_type, selected_delivery_rate_id: "r", delivery_rates: [{ id: "r" }] });
    const cart = (fulfillments: unknown[], codes: string[] = [], extra = {}) =>
      ({ email: "a@b.co", shipping_address: null, fulfillments, requirements: codes.map((code) => ({ code })), ...extra }) as unknown as Cart;
    const digital = cart([parcel("digital")], ["payment_required"]);
    expect(digitalOnly(digital)).toBe(true);
    expect(neededSections(digital, cartValues(digital))).toEqual(["email"]);
    expect(unsavedSections(digital, cartValues(digital))).toEqual([]);
    expect(digitalOnly(cart([parcel("digital")], ["ship_address_required"]))).toBe(false);

    const pickup = cart([parcel("pickup")], [], { preferred_stock_location_id: "l" });
    const values = cartValues(pickup);
    expect(values.pickup).toBe("l");
    expect(unsavedSections(pickup, values)).toEqual([]);
    expect(unsavedSections(pickup, { ...values, pickup: null })).toEqual(["pickup", "address"]);
    expect(sectionValid("pickup", { ...values, pickup: "" })).toBe(false);
    expect(cartValues(cart([], ["pickup_location_required"])).pickup).toBe("");
  });

  it("offers the offline and hosted redirect adapters", () => {
    const method = (id: string, storefront_adapter: string | null, session_required = false) => ({ id, storefront_adapter, session_required, source_required: false }) as PaymentMethod;
    const methods = [method("a", null), method("b", "offline"), method("c", "redirect", true), method("d", "redirect")];
    expect(offeredMethods(methods, true).map((m) => m.id)).toEqual(["b", "c"]);
    expect(offeredMethods(methods, false).map((m) => m.id)).toEqual(["b"]);
  });

  it("opens only https payment pages or the development payment origin", () => {
    expect(paymentRedirect("https://pay.test/x")).toBe("https://pay.test/x");
    expect(paymentRedirect("http://127.0.0.1:12111/pay/1", "http://127.0.0.1:12111")).toBe("http://127.0.0.1:12111/pay/1");
    expect(paymentRedirect("http://127.0.0.1:12111/pay/1")).toBeUndefined();
    expect(paymentRedirect("http://127.0.0.1:9000/pay/1", "http://127.0.0.1:12111")).toBeUndefined();
    for (const raw of ["javascript:alert(1)", "/relative", "https://u:p@pay.test", undefined]) expect(paymentRedirect(raw)).toBeUndefined();
  });

  it("validates addresses", () => {
    const address: AddressForm = { first_name: "A", last_name: "B", address1: "1", address2: "", city: "C", state_code: "", postal_code: "1", country_code: "US" };
    expect(addressErrors(address)).toEqual({});
    expect(addressErrors({ ...address, city: " ", country_code: "U" })).toEqual({ city: "required", country_code: "country" });
  });
});

describe("variants", () => {
  const size = { id: "s", name: "size", label: "Size", values: [{ id: "a", name: "a", label: "A" }, { id: "b", name: "b", label: "B" }] };
  const variant = (id: string, value: string, price: string | null) => ({
    id, sku: null, options_text: "", option_value_ids: [value], in_stock: true, purchasable: Boolean(price),
    price: price ? { amount: price, currency: "USD" } : null,
  });
  const product = { default_variant_id: "1", option_types: [size], variants: [variant("1", "a", "5.00"), variant("2", "b", null)] } as unknown as ProductDetail;

  it("selects variants and blocks unpriced ones", () => {
    const first = initialVariant(product)!;
    expect(first.id).toBe("1");
    const second = variantWith(product, first, size, "b");
    expect(second?.id).toBe("2");
    expect(purchasable(first)).toBe(true);
    expect(purchasable(second)).toBe(false);
  });

  it("reaches every variant of a sparse matrix", () => {
    const color = { id: "c", name: "color", label: "Color", values: [{ id: "r", name: "r", label: "R" }, { id: "u", name: "u", label: "U" }] };
    const red = { ...variant("1", "a", "5.00"), option_value_ids: ["a", "r"] };
    const blue = { ...variant("2", "b", "5.00"), option_value_ids: ["b", "u"] };
    const sparse = { option_types: [size, color], variants: [red, blue] } as unknown as ProductDetail;
    expect(variantWith(sparse, red, size, "b")?.id).toBe("2");
    expect(variantWith(sparse, blue, color, "r")?.id).toBe("1");
  });
});
