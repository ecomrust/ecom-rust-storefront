"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { StoreApiError, type Cart, type Order } from "@ecom/sdk";
import { storeClient } from "@/lib/api/client";
import { readCart, readPlaced, recordPlaced, type CartCookie } from "@/lib/api/cookies";
import { fail, run } from "@/lib/api/errors";
import { offlineMethod, openRequirements, paymentState } from "@/lib/checkout/requirements";
import { cartMayDiffer } from "@/lib/checkout/codes";
import { cleanAddress, emailValid, sectionValid, unsavedSections } from "@/lib/checkout/input";
import { purchaseToken, toClientCart } from "@/lib/data/cart";
import { UUID } from "@/lib/utils/ids";
import { toMinor } from "@/lib/utils/money";
import type { ActionResult } from "@/types/action";

const id = z.string().regex(UUID);
const text = z.string().trim().max(200);
const required = text.min(1);

const addressSchema = z.strictObject({
  first_name: required,
  last_name: required,
  address1: required,
  address2: text.optional(),
  city: required,
  state_code: text.optional(),
  postal_code: required,
  country_code: z.string().trim().regex(/^[a-z]{2}$/i).toUpperCase(),
});

const patchSchema = z.strictObject({
  email: z.string().trim().refine(emailValid).optional(),
  shipping_address: addressSchema.optional(),
});

export type CheckoutPatch = z.input<typeof patchSchema>;

async function ownCart(cartId: string): Promise<CartCookie | undefined> {
  const cart = await readCart();
  return cart && cart.id === cartId ? cart : undefined;
}

/** Drops the pages the browser cached, so going Back shows the cart as it is now. */
const revalidate = () => revalidatePath("/[country]/[locale]", "layout");

async function cartAction(work: () => Promise<Cart>, changes: (code: string) => boolean = () => true) {
  try {
    const cart = await work();
    revalidate();
    return { ok: true as const, data: toClientCart(cart) };
  } catch (error) {
    if (!(error instanceof StoreApiError) || changes(error.code)) revalidate();
    throw error;
  }
}

export async function saveCheckout(cartId: string, patch: CheckoutPatch): Promise<ActionResult<Cart>> {
  return run(async () => {
    const input = patchSchema.safeParse(patch);
    if (!id.safeParse(cartId).success || !input.success) return fail("validation_error");
    const cart = await ownCart(cartId);
    if (!cart) return fail("cart_mismatch");
    return cartAction(() => storeClient().updateCart(cart, input.data));
  });
}

const choices = z.array(z.strictObject({ id, selected_delivery_rate_id: id })).min(1).max(20);

export async function saveDelivery(cartId: string, fulfillments: z.input<typeof choices>): Promise<ActionResult<Cart>> {
  return run(async () => {
    const input = choices.safeParse(fulfillments);
    if (!id.safeParse(cartId).success || !input.success) return fail("validation_error");
    const cart = await ownCart(cartId);
    if (!cart) return fail("cart_mismatch");
    const api = storeClient();
    return cartAction(async () => {
      let saved: Cart | undefined;
      for (const choice of input.data) saved = await api.selectDeliveryRate(cart, choice.id, choice.selected_delivery_rate_id);
      return saved!;
    });
  });
}

// Lowercasing can lengthen a 64-character code.
const discountCode = z.string().trim().min(1).max(256).refine((code) => !code.includes("\0"));

async function changeCode(cartId: string, code: string, apply: boolean): Promise<ActionResult<Cart>> {
  return run(async () => {
    const input = discountCode.safeParse(code);
    if (!id.safeParse(cartId).success) return fail("validation_error");
    if (!input.success) return fail(apply ? "coupon_code_not_found" : "validation_error");
    const cart = await ownCart(cartId);
    if (!cart) return fail("cart_mismatch");
    const api = storeClient();
    return cartAction(() => (apply ? api.applyDiscountCode(cart, input.data) : api.removeDiscountCode(cart, input.data)), cartMayDiffer);
  });
}

export async function applyDiscountCode(cartId: string, code: string): Promise<ActionResult<Cart>> {
  return changeCode(cartId, code, true);
}

export async function removeDiscountCode(cartId: string, code: string): Promise<ActionResult<Cart>> {
  return changeCode(cartId, code, false);
}

export async function reloadCheckout(cartId: string): Promise<ActionResult<Cart>> {
  return run(async () => {
    const cart = await ownCart(cartId);
    if (!cart) return fail("cart_mismatch");
    return cartAction(() => storeClient().getCart(cart), () => false);
  });
}

const placement = z.strictObject({
  cartId: id,
  expected: z.strictObject({
    email: z.string().max(254),
    shipping_address: addressSchema,
    delivery_rates: z.record(id, id),
  }),
  paymentMethodId: id.optional(),
  expectedTotal: z.string().regex(/^\d+(\.\d+)?$/),
  submissionKey: id,
});

const settled = (cart: Cart) => cart.payments.find((p) => p.status === "pending" || p.status === "completed");

export async function placeOrder(input: z.input<typeof placement>): Promise<ActionResult<{ orderId: string }>> {
  const result = await place(input);
  // A refused placement may still have changed the cart or its payment.
  if (!result.ok && result.error.code !== "validation_error" && result.error.code !== "cart_mismatch") revalidate();
  return result;
}

function place(input: z.input<typeof placement>): Promise<ActionResult<{ orderId: string }>> {
  return run(async () => {
    const parsed = placement.safeParse(input);
    if (!parsed.success) return fail("validation_error");
    const { cartId, expected, paymentMethodId, expectedTotal, submissionKey } = parsed.data;

    // A repeated submission opens the order it already placed.
    const placed = (await readPlaced()).find((entry) => entry.cart_id === cartId);
    if (placed) return { ok: true, data: { orderId: placed.id } };

    const cookie = await ownCart(cartId);
    if (!cookie) return fail("cart_mismatch");
    const api = storeClient();
    const cart = await api.getCart(cookie);

    const record = async (orderId: string): Promise<ActionResult<{ orderId: string }>> => {
      await recordPlaced({ cart_id: cartId, id: orderId, token: cookie.token });
      revalidate();
      return { ok: true, data: { orderId } };
    };

    if (cart.completed_at && cart.order_id) return record(cart.order_id);
    if (paymentState(cart.payments) === "unknown") return fail("provider_outcome_unknown");

    if (!settled(cart) && paymentState(cart.payments) !== "processing") {
      // Complete only the details the shopper saw on the form.
      const shown = { email: expected.email, address: cleanAddress(expected.shipping_address), delivery: expected.delivery_rates };
      if (unsavedSections(cart, shown).length) return fail("checkout_unsaved");
      if (!sectionValid("delivery", shown)) return fail("checkout_incomplete", "checkout_incomplete", {
        details: { requirements: [{ code: "delivery_method_required", step: "delivery" }] },
      });
      if (toMinor(cart.total) !== toMinor(expectedTotal)) return fail("cart_changed");
      const open = openRequirements(cart);
      if (open.length) return fail("checkout_incomplete", "checkout_incomplete", { details: { requirements: open } });
      if (toMinor(cart.amount_due) > 0n) {
        if (!paymentMethodId) return fail("checkout_incomplete", "checkout_incomplete", {
          details: { requirements: [{ code: "payment_required", step: "payment" }] },
        });
        const offline = offlineMethod((await api.listPaymentMethods(cookie)).data);
        if (offline?.id !== paymentMethodId) return fail("checkout_incomplete", "checkout_incomplete", {
          details: { requirements: [{ code: "payment_method_unavailable", step: "payment" }] },
        });
        await api.createPayment({ ...cookie, idempotencyKey: `${submissionKey}:payment` }, paymentMethodId);
      }
    }

    // The kernel stores a 4xx under its key, so each retry of a busy completion needs a fresh one.
    for (let attempt = 0; ; attempt++) {
      try {
        const { order } = await api.completeCart(
          { ...cookie, idempotencyKey: `${submissionKey}:complete:${attempt}` },
          expectedTotal,
        );
        return record(order.id);
      } catch (error) {
        const code = error instanceof StoreApiError ? error.code : "";
        if ((code === "completion_in_progress" || code === "idempotency_key_in_progress") && attempt < 5) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }
        throw error;
      }
    }
  });
}

export async function cancelOrder(orderId: string): Promise<ActionResult<Order>> {
  return run(async () => {
    if (!id.safeParse(orderId).success) return fail("validation_error");
    const token = await purchaseToken(orderId);
    if (!token) return fail("not_found");
    const order = await storeClient().cancelOrder(orderId, token);
    revalidate();
    return { ok: true, data: order };
  });
}
