import { beforeEach, describe, expect, it, vi } from "vitest";
import { StoreApiError } from "@ecom/sdk";

const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const [cartId, methodId, deliveryId, orderId, submissionKey, shipmentId] = [1, 2, 3, 4, 5, 8].map(id);

const state = vi.hoisted(() => ({ api: {} as Record<string, unknown>, placed: [] as unknown[] }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ storeClient: () => state.api }));
vi.mock("@/lib/api/cookies", () => ({
  readCart: async () => ({ id: "00000000-0000-0000-0000-000000000001", token: "t" }),
  readPlaced: async () => state.placed,
  recordPlaced: async (entry: unknown) => void state.placed.push(entry),
}));

const { applyDiscountCode, placeOrder, removeDiscountCode, saveDelivery } = await import("@/lib/actions/checkout");

const shipping_address = { first_name: "A", last_name: "B", address1: "1", city: "C", postal_code: "1", country_code: "US" };
const input = {
  cartId,
  expected: { email: "a@b.co", shipping_address, delivery_rates: { [shipmentId]: deliveryId } },
  paymentMethodId: methodId,
  expectedTotal: "10.00",
  submissionKey,
};

const shipment = (selected: string | null) => ({
  id: shipmentId, fulfillment_type: "shipping", selected_delivery_rate_id: selected, delivery_rates: [{ id: deliveryId }],
});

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
    createPayment: vi.fn(async () => ({})),
    completeCart: vi.fn(async (_auth: { idempotencyKey?: string }, _total: string) => ({ kind: "order", order: { id: orderId } })),
  };
  state.api = api;
  return api;
}

beforeEach(() => {
  state.placed = [];
});

describe("placeOrder", () => {
  it("pays and completes with keys derived from the submission", async () => {
    const api = fakeApi();
    expect(await placeOrder(input)).toEqual({ ok: true, data: { orderId } });
    expect(api.createPayment).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: `${submissionKey}:payment` }), methodId);
    expect(api.completeCart.mock.calls[0][0].idempotencyKey).toBe(`${submissionKey}:complete:0`);
    expect(state.placed).toEqual([{ cart_id: cartId, id: orderId, token: "t" }]);
  });

  it("completes a cart with nothing due without a payment", async () => {
    const api = fakeApi({ total: "0.00", amount_due: "0.00", requirements: [] });
    expect(await placeOrder({ ...input, paymentMethodId: undefined, expectedTotal: "0.00" })).toEqual({ ok: true, data: { orderId } });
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
    expect(await removeDiscountCode(cartId, "..")).toMatchObject({ ok: false, error: { code: "validation_error" } });
    expect(api.removeDiscountCode).toHaveBeenCalledOnce();
  });
});
