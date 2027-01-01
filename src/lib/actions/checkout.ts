"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { StoreApiError, type Cart, type Order, type PaymentSession, type PickupLocation } from "@ecom/sdk";
import { defaultRegion, prefix } from "@/i18n/routing";
import { clientFor, storeClient, type Surface } from "@/lib/api/client";
import { readPayment, readPlaced, recordPlaced, writePayment, type CartCookie } from "@/lib/api/cookies";
import { fail, run } from "@/lib/api/errors";
import { attachCart } from "@/lib/api/session";
import { isHosted, offeredMethods, openRequirements, paymentRedirect, paymentState } from "@/lib/checkout/requirements";
import { getConfig } from "@/lib/config";
import { cleanAddress, digitalOnly, emailValid, sectionValid, unsavedSections } from "@/lib/checkout/input";
import { cartSurface, heldCart, purchaseToken, toClientCart, withoutDownloads } from "@/lib/data/cart";
import { UUID } from "@/lib/utils/ids";
import { amountDueBeforePayment, toMinor } from "@/lib/utils/money";
import type { ActionResult } from "@/types/action";

const id = z.string().regex(UUID);
const addressOf = (max: number) => {
  const text = z.string().trim().max(max);
  const required = text.min(1);
  return z.strictObject({
    first_name: required,
    last_name: required,
    address1: required,
    address2: text.optional(),
    city: required,
    state_code: text.optional(),
    postal_code: required,
    country_code: z.string().trim().regex(/^[a-z]{2}$/i).toUpperCase(),
  });
};
const addressSchema = addressOf(200);

const patchSchema = z.strictObject({
  email: z.string().trim().refine(emailValid).optional(),
  shipping_address: addressSchema.optional(),
  shipping_address_id: id.optional(),
  preferred_stock_location_id: id.nullable().optional(),
  delivery_method_id: id.optional(),
  po_number: z.string().trim().max(64).optional(),
}).refine((patch) => !(patch.shipping_address && patch.shipping_address_id))
  .refine((patch) => !patch.delivery_method_id || Boolean(patch.preferred_stock_location_id));

export type CheckoutPatch = z.input<typeof patchSchema>;

async function ownCart(cartId: string): Promise<CartCookie | undefined> {
  return heldCart(cartId);
}

const surfaceOf = (cartId: string) => cartSurface(cartId);

const apiOf = (surface: Surface = "shop") => (surface === "b2b" ? clientFor("b2b") : storeClient());

/** Drops the pages the browser cached, so going Back shows the cart as it is now. */
const revalidate = () => revalidatePath("/[country]/[locale]", "layout");

// Only a successful call refreshes: rendering the page again during an outage would replace the form.
async function cartAction(work: () => Promise<Cart>) {
  const cart = await work();
  revalidate();
  return { ok: true as const, data: toClientCart(cart) };
}

export async function saveCheckout(cartId: string, patch: CheckoutPatch): Promise<ActionResult<Cart>> {
  return run(async () => {
    const input = patchSchema.safeParse(patch);
    if (!id.safeParse(cartId).success || !input.success) return fail("validation_error");
    const cart = await ownCart(cartId);
    if (!cart) return fail("cart_mismatch");
    const api = apiOf(await surfaceOf(cart.id));
    return cartAction(async () => {
      if (input.data.shipping_address_id && !(await api.getCart(cart)).customer_id) await attachCart(api, cart);
      return api.updateCart(cart, input.data);
    });
  });
}

export type PickupOption = PickupLocation & { methodIds: string[] };

/** The pickup locations that can supply the cart, across every pickup method. */
export async function loadPickupLocations(cartId: string): Promise<ActionResult<PickupOption[]>> {
  return run(async () => {
    if (!id.safeParse(cartId).success) return fail("validation_error");
    const cart = await ownCart(cartId);
    if (!cart) return fail("cart_mismatch");
    const api = apiOf(await surfaceOf(cart.id));
    const methods = (await api.listDeliveryMethods("pickup")).data.filter((m) => m.fulfillment_type === "pickup");
    const found = await Promise.all(methods.map(async (m) => ({ method: m.id, locations: (await api.listPickupLocations(m.id, cart)).data })));
    const options = new Map<string, PickupOption>();
    for (const { method, locations } of found) {
      for (const location of locations) {
        const seen = options.get(location.id);
        if (seen) seen.methodIds.push(method);
        else options.set(location.id, { ...location, methodIds: [method] });
      }
    }
    return { ok: true, data: [...options.values()] };
  });
}

const choices = z.array(z.strictObject({ id, selected_delivery_rate_id: id })).min(1).max(20);

export async function saveDelivery(cartId: string, fulfillments: z.input<typeof choices>): Promise<ActionResult<Cart>> {
  return run(async () => {
    const input = choices.safeParse(fulfillments);
    if (!id.safeParse(cartId).success || !input.success) return fail("validation_error");
    const cart = await ownCart(cartId);
    if (!cart) return fail("cart_mismatch");
    const api = apiOf(await surfaceOf(cart.id));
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
    const api = apiOf(await surfaceOf(cart.id));
    return cartAction(() => (apply ? api.applyDiscountCode(cart, input.data) : api.removeDiscountCode(cart, input.data)));
  });
}

export async function applyDiscountCode(cartId: string, code: string): Promise<ActionResult<Cart>> {
  return changeCode(cartId, code, true);
}

export async function removeDiscountCode(cartId: string, code: string): Promise<ActionResult<Cart>> {
  return changeCode(cartId, code, false);
}

async function changeStoreCredit(cartId: string, apply: boolean): Promise<ActionResult<Cart>> {
  return run(async () => {
    if (!id.safeParse(cartId).success) return fail("validation_error");
    const cart = await ownCart(cartId);
    if (!cart) return fail("cart_mismatch");
    const api = apiOf(await surfaceOf(cart.id));
    return cartAction(() => (apply ? api.applyStoreCredit(cart) : api.removeStoreCredit(cart)));
  });
}

export async function applyStoreCredit(cartId: string): Promise<ActionResult<Cart>> {
  return changeStoreCredit(cartId, true);
}

export async function removeStoreCredit(cartId: string): Promise<ActionResult<Cart>> {
  return changeStoreCredit(cartId, false);
}

export async function reloadCheckout(cartId: string): Promise<ActionResult<Cart>> {
  return run(async () => {
    const cart = await ownCart(cartId);
    if (!cart) return fail("cart_mismatch");
    return cartAction(async () => apiOf(await surfaceOf(cart.id)).getCart(cart));
  });
}

const placement = z.strictObject({
  cartId: id,
  expected: z.strictObject({
    email: z.string().max(254),
    // Saved addresses the kernel holds may be longer than the checkout form allows.
    shipping_address: addressOf(255).optional(),
    pickup_location_id: id.optional(),
    delivery_rates: z.record(id, id),
  }),
  paymentMethodId: id.optional(),
  expectedTotal: z.string().regex(/^\d+(\.\d+)?$/),
  expectedAmountDue: z.string().regex(/^\d+(\.\d+)?$/),
  submissionKey: id,
});

/** Payments cover the amount due. The first payment row alone is not coverage. */
const settled = (cart: Cart) => {
  const due = toMinor(amountDueBeforePayment(cart));
  const taken = cart.payments
    .filter((p) => p.status === "pending" || p.status === "completed")
    .reduce((sum, p) => sum + toMinor(p.amount), 0n);
  return due === 0n || taken >= due;
};

export type Placed = { orderId: string } | { redirectUrl: string };

const confirmPath = (cartId: string) => `${prefix(defaultRegion())}/confirm-payment/${cartId}`;

async function record(cookie: CartCookie, orderId: string) {
  await recordPlaced({ cart_id: cookie.id, id: orderId, token: cookie.token, owner: cookie.owner, surface: await surfaceOf(cookie.id) }, await surfaceOf(cookie.id));
  revalidate();
  return orderId;
}

async function completeOnce(cookie: CartCookie, key: string, expectedTotal: string, expectedAmountDue: string) {
  // The kernel stores a 4xx under its key, so each retry of a busy completion needs a fresh one.
  for (let attempt = 0; ; attempt++) {
    try {
      const { order } = await apiOf((await surfaceOf(cookie.id))).completeCart(
        { ...cookie, idempotencyKey: `${key}:complete:${attempt}` },
        expectedTotal,
        expectedAmountDue,
      );
      return await record(cookie, order.id);
    } catch (error) {
      const code = error instanceof StoreApiError ? error.code : "";
      if ((code === "completion_in_progress" || code === "idempotency_key_in_progress") && attempt < 5) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        continue;
      }
      throw error;
    }
  }
}

/** Whether the session this browser opened for the cart has already taken or started a payment. */
async function paying(cookie: CartCookie, key: string): Promise<boolean> {
  const stored = await readPayment((await surfaceOf(cookie.id)));
  if (stored?.cart_id !== cookie.id) return false;
  const api = apiOf((await surfaceOf(cookie.id)));
  try {
    let session = await api.getPaymentSession(cookie, stored.session_id);
    // The shopper may have paid and come back with the browser's Back button.
    if (session.status === "pending") {
      session = await api.completePaymentSession({ ...cookie, idempotencyKey: `${key}:recheck` }, session.id, {});
    }
    return session.status === "processing" || session.status === "completed";
  } catch (error) {
    if (error instanceof StoreApiError && (error.status === 404 || error.code === "session_not_open")) return false;
    throw error;
  }
}

async function openSession(cookie: CartCookie, methodId: string, expectedAmountDue: string, key: string): Promise<ActionResult<Placed>> {
  const { siteUrl, devPaymentOrigin } = getConfig();
  const session = await apiOf((await surfaceOf(cookie.id))).createPaymentSession(
    { ...cookie, idempotencyKey: `${key}:session` },
    methodId,
    `${siteUrl}${confirmPath(cookie.id)}`,
    expectedAmountDue,
  );
  if (toMinor(session.amount) !== toMinor(expectedAmountDue)) return fail("cart_changed");
  if (session.status === "processing" || session.status === "completed") {
    await writePayment({ cart_id: cookie.id, session_id: session.id, key, owner: cookie.owner }, (await surfaceOf(cookie.id)));
    return { ok: true, data: { redirectUrl: confirmPath(cookie.id) } };
  }
  const redirectUrl = session.status === "pending" ? paymentRedirect(session.client_data?.redirect_url, devPaymentOrigin) : undefined;
  if (!redirectUrl) return fail("payment_unavailable");
  await writePayment({ cart_id: cookie.id, session_id: session.id, key, owner: cookie.owner }, (await surfaceOf(cookie.id)));
  return { ok: true, data: { redirectUrl } };
}

export async function placeOrder(input: z.input<typeof placement>): Promise<ActionResult<Placed>> {
  return run(async () => {
    const parsed = placement.safeParse(input);
    if (!parsed.success) return fail("validation_error");
    const { cartId, expected, paymentMethodId, expectedTotal, expectedAmountDue, submissionKey } = parsed.data;

    // A repeated submission opens the order it already placed.
    const placed = (await readPlaced()).find((entry) => entry.cart_id === cartId);
    if (placed) return { ok: true, data: { orderId: placed.id } };

    const cookie = await ownCart(cartId);
    if (!cookie) return fail("cart_mismatch");
    const api = apiOf((await surfaceOf(cookie.id)));
    const cart = await api.getCart(cookie);
    const done = (orderId: string): ActionResult<Placed> => ({ ok: true, data: { orderId } });

    if (cart.completed_at && cart.order_id) return done(await record(cookie, cart.order_id));
    if (paymentState(cart.payments) === "unknown") return fail("provider_outcome_unknown");
    // A hosted payment already under way is confirmed, never paid a second time.
    if (!settled(cart) && (await paying(cookie, submissionKey))) return { ok: true, data: { redirectUrl: confirmPath(cartId) } };

    if (!settled(cart) && paymentState(cart.payments) !== "processing") {
      // An earlier attempt to attach the cart may have failed; the order should still reach the account.
      if (cookie.owner && !cart.customer_id) await api.associateCart(cookie);
      // Complete only the details the shopper saw on the form.
      const shown = {
        email: expected.email,
        address: cleanAddress(expected.shipping_address ?? {}),
        delivery: expected.delivery_rates,
        pickup: expected.pickup_location_id ?? null,
      };
      if (unsavedSections(cart, shown).length) return fail("checkout_unsaved");
      if (!digitalOnly(cart) && !sectionValid("delivery", shown)) return fail("checkout_incomplete", "checkout_incomplete", {
        details: { requirements: [{ code: "delivery_method_required", step: "delivery" }] },
      });
      if (toMinor(cart.total) !== toMinor(expectedTotal)) return fail("cart_changed");
      // After a payment is taken the cart shows amount_due 0.00; the shopper saw the amount before paying.
      if (toMinor(amountDueBeforePayment(cart)) !== toMinor(expectedAmountDue)) return fail("cart_changed");
      const open = openRequirements(cart);
      if (open.length) return fail("checkout_incomplete", "checkout_incomplete", { details: { requirements: open } });
      if (toMinor(cart.amount_due) > 0n) {
        if (!paymentMethodId) return fail("checkout_incomplete", "checkout_incomplete", {
          details: { requirements: [{ code: "payment_required", step: "payment" }] },
        });
        const methods = (await api.listPaymentMethods(cookie)).data;
        const method = offeredMethods(methods, Boolean(getConfig().siteUrl)).find((m) => m.id === paymentMethodId);
        if (!method) return fail("checkout_incomplete", "checkout_incomplete", {
          details: { requirements: [{ code: "payment_method_unavailable", step: "payment" }] },
        });
        if (isHosted(method)) return openSession(cookie, method.id, expectedAmountDue, submissionKey);
        await api.createPayment({ ...cookie, idempotencyKey: `${submissionKey}:payment` }, paymentMethodId, expectedAmountDue);
      }
    }

    if (toMinor(amountDueBeforePayment(cart)) !== toMinor(expectedAmountDue)) return fail("cart_changed");
    return done(await completeOnce(cookie, submissionKey, expectedTotal, expectedAmountDue));
  });
}

const confirmation = z.strictObject({
  cartId: id,
  sessionId: id,
  clientData: z.record(z.string().max(100), z.string().max(2048)).refine((data) => Object.keys(data).length <= 20),
  /** Set by Check payment again, so the kernel does not replay an earlier answer. */
  retryKey: id.optional(),
});

export type Confirmation =
  | { state: "placed"; orderId: string }
  | { state: "failed"; code: string }
  | { state: "processing" | "unknown" | "missing" };

const codeOf = (error: unknown) => (error instanceof StoreApiError ? error.code : "");

export async function confirmPayment(input: z.input<typeof confirmation>): Promise<ActionResult<Confirmation>> {
  return run(async (): Promise<ActionResult<Confirmation>> => {
    const parsed = confirmation.safeParse(input);
    if (!parsed.success) return fail("validation_error");
    const { cartId, sessionId, clientData, retryKey } = parsed.data;
    const result = (data: Confirmation): ActionResult<Confirmation> => ({ ok: true, data });

    const placed = (await readPlaced()).find((entry) => entry.cart_id === cartId);
    if (placed) return result({ state: "placed", orderId: placed.id });
    const cookie = await ownCart(cartId);
    if (!cookie) return fail("cart_mismatch");
    const cart = await apiOf((await surfaceOf(cookie.id))).getCart(cookie);
    if (cart.completed_at && cart.order_id) return result({ state: "placed", orderId: await record(cookie, cart.order_id) });
    if (paymentState(cart.payments) === "unknown") return result({ state: "unknown" });

    const stored = await readPayment((await surfaceOf(cookie.id)));
    const kept = stored?.cart_id === cartId ? stored : undefined;
    const confirm = (id: string, data: Record<string, string>) =>
      confirmSession(cookie, id, data, retryKey ?? (kept?.session_id === id ? kept.key : id));
    const outcome = await confirm(sessionId, clientData);
    // The URL may name a stale or foreign session while the one this browser opened was paid.
    if (kept && kept.session_id !== sessionId && (outcome.state === "failed" || outcome.state === "missing")) {
      const fallback = await confirm(kept.session_id, {});
      if (fallback.state !== "missing") return result(fallback);
    }
    return result(outcome);
  });
}

async function confirmSession(cookie: CartCookie, sessionId: string, clientData: Record<string, string>, key: string): Promise<Confirmation> {
  const api = apiOf((await surfaceOf(cookie.id)));
  let session: PaymentSession;
  try {
    // Each check asks the provider anew; a replayed answer would hide a later settlement.
    session = await api.completePaymentSession({ ...cookie, idempotencyKey: `${crypto.randomUUID()}:confirm` }, sessionId, clientData);
  } catch (error) {
    const code = codeOf(error);
    if (code === "provider_outcome_unknown") return { state: "unknown" };
    if (code === "not_found") return { state: "missing" };
    if (code !== "session_not_open") throw error;
    session = await api.getPaymentSession(cookie, sessionId);
    if (session.status === "pending" || session.status === "processing") return { state: "failed", code };
  }

  if (session.payment?.outcome_unknown) return { state: "unknown" };
  switch (session.status) {
    case "processing":
      return { state: "processing" };
    case "pending":
      // Stripe leaves a session open when the shopper cancels on its page.
      return { state: "failed", code: "canceled" };
    case "canceled":
      return { state: "failed", code: session.order_id || session.payment ? "returned" : "canceled" };
    case "completed":
      break;
    default:
      return { state: "failed", code: ["failed", "expired"].includes(session.status) ? session.status : "failed" };
  }

  try {
    // The paid cart now shows amount_due 0.00. Complete with the cart total and the amount due from before payment.
    const cart = await api.getCart(cookie);
    return { state: "placed", orderId: await completeOnce(cookie, key, cart.total, amountDueBeforePayment(cart)) };
  } catch (error) {
    if (codeOf(error) === "provider_outcome_unknown") return { state: "unknown" };
    const now = await api.getCart(cookie);
    if (now.completed_at && now.order_id) return { state: "placed", orderId: await record(cookie, now.order_id) };
    if (paymentState(now.payments) === "unknown") return { state: "unknown" };
    if ((await api.getPaymentSession(cookie, sessionId)).status !== "completed") return { state: "failed", code: "returned" };
    throw error;
  }
}

export async function cancelOrder(orderId: string): Promise<ActionResult<Order>> {
  return run(async () => {
    if (!id.safeParse(orderId).success) return fail("validation_error");
    const purchase = await purchaseToken(orderId);
    if (!purchase) return fail("not_found");
    const order = await apiOf(purchase.surface ?? "shop").cancelOrder(orderId, purchase.token, undefined, purchase.owner);
    revalidate();
    return { ok: true, data: withoutDownloads(order) };
  });
}
