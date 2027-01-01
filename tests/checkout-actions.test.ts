import { beforeEach, describe, expect, it, vi } from "vitest";
import { StoreApiError } from "@ecom/sdk";

const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const [cartId, methodId, deliveryId, orderId, submissionKey, shipmentId] = [1, 2, 3, 4, 5, 8].map(id);

const state = vi.hoisted(() => ({ api: {} as Record<string, unknown>, placed: [] as unknown[], payment: undefined as unknown, owner: undefined as string | undefined }));
vi.mock("@/lib/config", () => ({ getConfig: () => ({ siteUrl: "https://shop.test", devPaymentOrigin: "http://127.0.0.1:12111" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ storeClient: () => state.api }));
vi.mock("@/lib/api/cookies", () => ({
  readCart: async () => ({ id: "00000000-0000-0000-0000-000000000001", token: "t", owner: state.owner }),
  readPlaced: async () => state.placed,
  recordPlaced: async (entry: unknown) => void state.placed.push(entry),
  readPayment: async () => state.payment,
  writePayment: async (entry: unknown) => void (state.payment = entry),
}));

const { applyDiscountCode, cancelOrder, confirmPayment, placeOrder, reloadCheckout, removeDiscountCode, saveCheckout, saveDelivery } = await import("@/lib/actions/checkout");
const { cartMayDiffer } = await import("@/lib/checkout/codes");
const { revalidatePath } = await import("next/cache");

const shipping_address = { first_name: "A", last_name: "B", address1: "1", city: "C", postal_code: "1", country_code: "US" };
const input = {
  cartId,
  expected: { email: "a@b.co", shipping_address, delivery_rates: { [shipmentId]: deliveryId } },
  paymentMethodId: methodId,
  expectedTotal: "10.00",
  expectedAmountDue: "10.00",
  submissionKey,
};

const shipment = (selected: string | null) => ({
  id: shipmentId, fulfillment_type: "shipping", selected_delivery_rate_id: selected, delivery_rates: [{ id: deliveryId }],
});

const sessionId = id(9);
const session = (change: Record<string, unknown> = {}) => ({
  id: sessionId, status: "pending", amount: "10.00", currency: "USD", cart_id: cartId, order_id: null, payment: null,
  client_data: { redirect_url: "https://pay.test/s" }, ...change,
});

function hostedApi(cart: Record<string, unknown> = {}) {
  const api = fakeApi(cart);
  api.listPaymentMethods.mockResolvedValue({ data: [{ id: methodId, storefront_adapter: "redirect", session_required: true, source_required: false }] });
  return api;
}

function fakeApi(cart: Record<string, unknown> = {}) {
  const api = {
    getCart: vi.fn(async () => ({
      id: cartId, email: "a@b.co", shipping_address: { id: "x", ...shipping_address }, fulfillments: [shipment(deliveryId)],
      total: "10.00", amount_due: "10.00", completed_at: null, order_id: null, payments: [],
      requirements: [{ code: "payment_required", step: "payment" }], ...cart,
    })),
    listPaymentMethods: vi.fn(async () => ({ data: [{ id: methodId, storefront_adapter: "offline", session_required: false, source_required: false }] })),
    selectDeliveryRate: vi.fn(async () => ({ id: cartId, token: "t", fulfillments: [shipment(deliveryId)] })),
    applyDiscountCode: vi.fn(async () => ({ id: cartId, token: "t" })),
    removeDiscountCode: vi.fn(async () => ({ id: cartId, token: "t" })),
    updateCart: vi.fn(async () => ({ id: cartId, token: "t" })),
    cancelOrder: vi.fn(async () => ({ id: orderId })),
    createPayment: vi.fn(async () => ({})),
    createPaymentSession: vi.fn(async (_auth: { idempotencyKey?: string }, _method: string, _url: string) => session()),
    getPaymentSession: vi.fn(async () => session()),
    completePaymentSession: vi.fn(async (_auth: { idempotencyKey?: string }, _id: string, _data: Record<string, string>) => session()),
    completeCart: vi.fn(async (_auth: { idempotencyKey?: string }, _total: string) => ({ kind: "order", order: { id: orderId } })),
  };
  state.api = api;
  return api;
}

beforeEach(() => {
  state.placed = [];
  state.payment = undefined;
  state.owner = undefined;
  vi.mocked(revalidatePath).mockClear();
});

describe("placeOrder", () => {
  it("places pickup and digital-only orders without an address", async () => {
    const spot = id(7);
    const pickup = fakeApi({ shipping_address: null, preferred_stock_location_id: spot, fulfillments: [{ ...shipment(deliveryId), fulfillment_type: "pickup" }] });
    const expected = { email: "a@b.co", pickup_location_id: spot, delivery_rates: { [shipmentId]: deliveryId } };
    expect((await placeOrder({ ...input, expected: { ...expected, pickup_location_id: undefined } })).ok).toBe(false);
    expect((await placeOrder({ ...input, expected })).ok).toBe(true);
    expect(pickup.completeCart).toHaveBeenCalled();

    state.placed = [];
    const digital = fakeApi({ shipping_address: null, fulfillments: [{ ...shipment(deliveryId), fulfillment_type: "digital" }] });
    expect((await placeOrder({ ...input, expected: { email: "a@b.co", delivery_rates: {} } })).ok).toBe(true);
    expect(digital.completeCart).toHaveBeenCalled();
  });

  it("pays and completes with keys derived from the submission", async () => {
    const api = fakeApi();
    expect(await placeOrder(input)).toEqual({ ok: true, data: { orderId } });
    expect(api.createPayment).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: `${submissionKey}:payment` }), methodId, "10.00");
    expect(api.completeCart.mock.calls[0][0].idempotencyKey).toBe(`${submissionKey}:complete:0`);
    expect(state.placed).toEqual([{ cart_id: cartId, id: orderId, token: "t", owner: undefined, surface: "shop" }]);
  });

  it("completes a cart with nothing due without a payment", async () => {
    const api = fakeApi({ total: "0.00", amount_due: "0.00", requirements: [] });
    expect(await placeOrder({ ...input, paymentMethodId: undefined, expectedTotal: "0.00", expectedAmountDue: "0.00" })).toEqual({ ok: true, data: { orderId } });
    expect(api.createPayment).not.toHaveBeenCalled();
    expect(api.completeCart).toHaveBeenCalledOnce();
  });

  it("replays an order already placed", async () => {
    const api = fakeApi();
    state.placed = [{ cart_id: cartId, id: orderId, token: "t" }];
    expect(await placeOrder(input)).toEqual({ ok: true, data: { orderId } });
    expect(api.completeCart).not.toHaveBeenCalled();
  });

  it.each([
    ["validation_error", { input: { ...input, submissionKey: "nope" } }],
    ["cart_mismatch", { input: { ...input, cartId: id(6) } }],
    ["checkout_unsaved", { cart: { email: "old@b.co" } }],
    ["checkout_unsaved", { cart: { fulfillments: [shipment(null)] } }],
    ["checkout_incomplete", { cart: { fulfillments: [] }, input: { ...input, expected: { ...input.expected, delivery_rates: {} } } }],
    ["cart_changed", { cart: { total: "11.00" } }],
    ["checkout_incomplete", { cart: { requirements: [{ code: "not_orderable", step: "cart" }] } }],
    ["provider_outcome_unknown", { cart: { payments: [{ status: "processing", outcome_unknown: true }] } }],
    ["checkout_incomplete", { input: { ...input, paymentMethodId: id(7) } }],
  ])("refuses with %s before paying", async (code, change: { input?: typeof input; cart?: Record<string, unknown> }) => {
    const api = fakeApi(change.cart);
    expect(await placeOrder(change.input ?? input)).toMatchObject({ ok: false, error: { code } });
    expect(api.createPayment).not.toHaveBeenCalled();
    expect(api.completeCart).not.toHaveBeenCalled();
  });

  it("retries a busy completion under a new key", async () => {
    vi.useFakeTimers();
    try {
      const api = fakeApi();
      api.completeCart.mockRejectedValueOnce(new StoreApiError(409, "completion_in_progress", ""));
      const pending = placeOrder(input);
      await vi.runAllTimersAsync();
      expect(await pending).toEqual({ ok: true, data: { orderId } });
      expect(api.completeCart.mock.calls.map((call) => call[0].idempotencyKey)).toEqual([
        `${submissionKey}:complete:0`,
        `${submissionKey}:complete:1`,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("hosted payment", () => {
  it("opens a session that returns to the confirm page", async () => {
    const api = hostedApi();
    expect(await placeOrder(input)).toEqual({ ok: true, data: { redirectUrl: "https://pay.test/s" } });
    expect(api.createPaymentSession).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: `${submissionKey}:session` }), methodId, `https://shop.test/us/en/confirm-payment/${cartId}`, "10.00",
    );
    expect(state.payment).toEqual({ cart_id: cartId, session_id: sessionId, key: submissionKey });
    expect(api.createPayment).not.toHaveBeenCalled();
    expect(api.completeCart).not.toHaveBeenCalled();
  });

  it.each([
    ["payment_unavailable", { client_data: { redirect_url: "http://evil.test/s" } }],
    ["payment_unavailable", { status: "failed" }],
    ["cart_changed", { amount: "12.00" }],
  ])("refuses a session with %s", async (code, change) => {
    const api = hostedApi();
    api.createPaymentSession.mockResolvedValueOnce(session(change));
    expect(await placeOrder(input)).toMatchObject({ ok: false, error: { code } });
    expect(state.payment).toBeUndefined();
  });

  it("reports an unavailable provider during payment", async () => {
    const api = hostedApi();
    api.createPaymentSession.mockRejectedValueOnce(new StoreApiError(503, "provider_unavailable", ""));
    expect(await placeOrder(input)).toMatchObject({ ok: false, error: { code: "provider_unavailable" } });
  });

  it("confirms a payment already under way instead of opening another", async () => {
    const api = hostedApi();
    state.payment = { cart_id: cartId, session_id: sessionId, key: submissionKey };
    api.completePaymentSession.mockResolvedValueOnce(session({ status: "processing" }));
    expect(await placeOrder(input)).toEqual({ ok: true, data: { redirectUrl: `/us/en/confirm-payment/${cartId}` } });
    expect(api.createPaymentSession).not.toHaveBeenCalled();
  });

  it("places an order with a saved address longer than the form allows", async () => {
    const long = { ...shipping_address, address1: "a".repeat(255) };
    fakeApi({ shipping_address: { id: "x", ...long } });
    expect(await placeOrder({ ...input, expected: { ...input.expected, shipping_address: long } })).toEqual({ ok: true, data: { orderId } });
  });

  it("attaches a customer's cart only when no payment is under way", async () => {
    state.owner = "mine";
    const api = Object.assign(hostedApi(), { associateCart: vi.fn(async () => ({})) });
    state.payment = { cart_id: cartId, session_id: sessionId, key: submissionKey };
    api.completePaymentSession.mockResolvedValueOnce(session({ status: "processing" }));
    expect(await placeOrder(input)).toEqual({ ok: true, data: { redirectUrl: `/us/en/confirm-payment/${cartId}` } });
    expect(api.associateCart).not.toHaveBeenCalled();

    state.payment = undefined;
    const processing = Object.assign(fakeApi({ payments: [{ status: "processing" }] }), { associateCart: vi.fn(async () => ({})) });
    await placeOrder(input);
    expect(processing.associateCart).not.toHaveBeenCalled();

    state.placed = [];
    const open = Object.assign(fakeApi(), { associateCart: vi.fn(async () => ({})) });
    expect(await placeOrder(input)).toEqual({ ok: true, data: { orderId } });
    expect(open.associateCart).toHaveBeenCalledTimes(1);
    expect(state.placed[0]).toMatchObject({ owner: "mine" });
  });
});

describe("confirmPayment", () => {
  const back = { cartId, sessionId, clientData: { status: "ok" } };
  const paid = () => {
    const api = hostedApi();
    state.payment = { cart_id: cartId, session_id: sessionId, key: submissionKey };
    api.completePaymentSession.mockResolvedValue(session({ status: "completed" }));
    return api;
  };

  it("completes the cart with the key the session was opened with", async () => {
    const api = paid();
    expect(await confirmPayment(back)).toEqual({ ok: true, data: { state: "placed", orderId } });
    expect(api.completePaymentSession).toHaveBeenCalledWith(expect.anything(), sessionId, { status: "ok" });
    expect(api.completeCart).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: `${submissionKey}:complete:0` }), "10.00", "10.00");
    expect(await confirmPayment(back)).toEqual({ ok: true, data: { state: "placed", orderId } });
    expect(api.completeCart).toHaveBeenCalledOnce();
  });

  it("uses a fresh key when the shopper checks again", async () => {
    const api = paid();
    await confirmPayment({ ...back, retryKey: id(7) });
    expect(api.completeCart.mock.calls[0][0].idempotencyKey).toBe(`${id(7)}:complete:0`);
  });

  it.each([
    ["pending", { state: "failed", code: "canceled" }],
    ["canceled", { state: "failed", code: "canceled" }],
    ["expired", { state: "failed", code: "expired" }],
    ["processing", { state: "processing" }],
  ])("reports a %s session", async (status, data) => {
    const api = paid();
    api.completePaymentSession.mockResolvedValue(session({ status }));
    expect(await confirmPayment(back)).toEqual({ ok: true, data });
    expect(api.completeCart).not.toHaveBeenCalled();
  });

  it("reads a session that is no longer open", async () => {
    const api = paid();
    api.completePaymentSession.mockRejectedValue(new StoreApiError(409, "session_not_open", ""));
    api.getPaymentSession.mockResolvedValue(session({ status: "canceled" }));
    expect(await confirmPayment(back)).toEqual({ ok: true, data: { state: "failed", code: "canceled" } });
    api.getPaymentSession.mockResolvedValue(session({ status: "pending" }));
    expect(await confirmPayment(back)).toEqual({ ok: true, data: { state: "failed", code: "session_not_open" } });
  });

  it("falls back to the stored session when the URL names another one", async () => {
    const other = id(6);
    for (const answer of [new StoreApiError(404, "not_found", ""), session({ id: other, status: "expired" })]) {
      state.placed = [];
      const api = paid();
      api.completePaymentSession.mockImplementation(async (_auth, sid) => {
        if (sid !== other) return session({ status: "completed" });
        if (answer instanceof Error) throw answer;
        return answer;
      });
      expect(await confirmPayment({ ...back, sessionId: other })).toEqual({ ok: true, data: { state: "placed", orderId } });
      expect(api.completePaymentSession.mock.calls.map((call) => call[1])).toEqual([other, sessionId]);
      expect(api.completeCart.mock.calls[0][0].idempotencyKey).toBe(`${submissionKey}:complete:0`);
    }
  });

  it("completes a paid session with the amount due from before payment", async () => {
    const api = paid();
    api.getCart.mockResolvedValue({
      id: cartId, email: "a@b.co", shipping_address: { id: "x", ...shipping_address }, fulfillments: [shipment(deliveryId)],
      total: "18.00", amount_due: "0.00", gift_card_total: "8.00", store_credit_total: "0.00", completed_at: null, order_id: null,
      payments: [{ status: "completed", amount: "10.00" }], requirements: [],
    } as never);
    api.completePaymentSession.mockResolvedValue(session({ status: "completed", amount: "10.00" }));
    expect(await confirmPayment(back)).toEqual({ ok: true, data: { state: "placed", orderId } });
    expect(api.completeCart).toHaveBeenCalledWith(expect.anything(), "18.00", "10.00");
  });

  it("still takes a payment when a gift card payment does not cover the amount due", async () => {
    const api = fakeApi({
      total: "18.00", amount_due: "10.00", gift_card_total: "8.00", store_credit_total: "0.00",
      payments: [{ status: "checkout", amount: "8.00" }],
    });
    expect(await placeOrder({ ...input, expectedTotal: "18.00", expectedAmountDue: "10.00" })).toEqual({ ok: true, data: { orderId } });
    expect(api.createPayment).toHaveBeenCalledWith(expect.anything(), methodId, "10.00");
  });

  it("reports a returned payment and an unknown outcome", async () => {
    const api = paid();
    api.completeCart.mockRejectedValueOnce(new StoreApiError(422, "out_of_stock", ""));
    api.getPaymentSession.mockResolvedValue(session({ status: "canceled" }));
    expect(await confirmPayment(back)).toEqual({ ok: true, data: { state: "failed", code: "returned" } });
    api.completeCart.mockRejectedValueOnce(new StoreApiError(409, "provider_outcome_unknown", ""));
    expect(await confirmPayment(back)).toEqual({ ok: true, data: { state: "unknown" } });
  });
});

describe("saveDelivery", () => {
  it("selects each rate on the shopper's own cart", async () => {
    const api = fakeApi();
    const choice = [{ id: shipmentId, selected_delivery_rate_id: deliveryId }];
    expect(await saveDelivery(cartId, choice)).toEqual({ ok: true, data: { id: cartId, fulfillments: [shipment(deliveryId)] } });
    expect(api.selectDeliveryRate).toHaveBeenCalledWith({ id: cartId, token: "t" }, shipmentId, deliveryId);
    expect(await saveDelivery(id(6), choice)).toMatchObject({ ok: false, error: { code: "cart_mismatch" } });
    expect(await saveDelivery(cartId, [])).toMatchObject({ ok: false, error: { code: "validation_error" } });
  });
});

describe("discount codes", () => {
  it("applies and removes codes on the shopper's own cart", async () => {
    const api = fakeApi();
    expect(await applyDiscountCode(cartId, " SAVE10 ")).toEqual({ ok: true, data: { id: cartId } });
    expect(api.applyDiscountCode).toHaveBeenCalledWith({ id: cartId, token: "t" }, "SAVE10");
    expect(await removeDiscountCode(cartId, "save10")).toEqual({ ok: true, data: { id: cartId } });
    expect(await applyDiscountCode(id(6), "save10")).toMatchObject({ ok: false, error: { code: "cart_mismatch" } });
    expect(await applyDiscountCode(cartId, "  ")).toMatchObject({ ok: false, error: { code: "coupon_code_not_found" } });
    expect(await removeDiscountCode(cartId, "..")).toMatchObject({ ok: true });
    expect(api.removeDiscountCode).toHaveBeenLastCalledWith({ id: cartId, token: "t" }, "..");
  });

  it("reloads the cart after any failure that may follow a saved change", () => {
    for (const code of ["concurrent_update", "provider_unavailable", "tax_calculation_refused", "network_error", "coupon_code_already_applied"]) {
      expect(cartMayDiffer(code), code).toBe(true);
    }
    for (const code of ["coupon_code_not_found", "coupon_code_expired", "coupon_code_better_exists", "cart_mismatch"]) {
      expect(cartMayDiffer(code), code).toBe(false);
    }
  });
});

describe("cached pages", () => {
  const refreshed = () => expect(revalidatePath).toHaveBeenCalledWith("/[country]/[locale]", "layout");

  it.each<[string, () => Promise<unknown>]>([
    ["applyDiscountCode", () => applyDiscountCode(cartId, "save10")],
    ["removeDiscountCode", () => removeDiscountCode(cartId, "save10")],
    ["saveCheckout", () => saveCheckout(cartId, { email: "a@b.co" })],
    ["saveDelivery", () => saveDelivery(cartId, [{ id: shipmentId, selected_delivery_rate_id: deliveryId }])],
    ["reloadCheckout", () => reloadCheckout(cartId)],
    ["cancelOrder", () => {
      state.placed = [{ cart_id: cartId, id: orderId, token: "t" }];
      return cancelOrder(orderId);
    }],
  ])("are refreshed by %s", async (_name, act) => {
    fakeApi();
    expect(await act()).toMatchObject({ ok: true });
    refreshed();
  });

  it("are left alone when the kernel call fails", async () => {
    const api = fakeApi();
    const down = new StoreApiError(503, "network_error", "");
    api.applyDiscountCode.mockRejectedValueOnce(down);
    api.updateCart.mockRejectedValueOnce(down);
    api.selectDeliveryRate.mockRejectedValueOnce(down);
    api.getCart.mockRejectedValueOnce(down).mockRejectedValueOnce(down);
    for (const result of [
      await applyDiscountCode(cartId, "save10"),
      await saveCheckout(cartId, { email: "a@b.co" }),
      await saveDelivery(cartId, [{ id: shipmentId, selected_delivery_rate_id: deliveryId }]),
      await reloadCheckout(cartId),
      await placeOrder(input),
    ]) expect(result).toMatchObject({ ok: false, error: { code: "network_error" } });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
