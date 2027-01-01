"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { StoreApiError, type OrderReturn, type SavedAddress, type Session } from "@ecom/sdk";
import { defaultRegion, prefix } from "@/i18n/routing";
import { passwordValid, returnPath } from "@/lib/account";
import { b2bEnabled, clientFor, storeClient } from "@/lib/api/client";
import { adoptGuestPurchases, clearedPurchases, clearedSession, clearCart, clearEnded, readCart, readRefresh, readSession, sessionCookies, writeCart, writeCookies } from "@/lib/api/cookies";
import { fail, run } from "@/lib/api/errors";
import { attachCart } from "@/lib/api/session";
import { emailValid } from "@/lib/checkout/input";
import { UUID } from "@/lib/utils/ids";
import type { ActionResult } from "@/types/action";

const email = z.string().trim().refine(emailValid);
const password = z.string().refine(passwordValid);
const name = z.string().trim().min(1).max(200);
const base = () => prefix(defaultRegion());
const revalidate = () => revalidatePath("/[country]/[locale]", "layout");

async function start(session: Session, next?: string, email?: string): Promise<ActionResult<string>> {
  const api = storeClient();
  const previous = await readSession();
  const owner = crypto.randomUUID();
  await clearEnded();
  if (previous) {
    // Nothing of an earlier session carries over into this one.
    await api.logout(previous.token).catch(() => undefined);
    await writeCookies([...clearedPurchases(), ...sessionCookies(session, owner)]);
  } else {
    await adoptGuestPurchases(owner);
    await writeCookies(sessionCookies(session, owner));
    const cart = await readCart();
    if (cart) {
      try {
        await attachCart(api, cart, email);
      } catch (error) {
        // Signing in still succeeds; a cart that belongs to someone else is dropped.
        if (error instanceof StoreApiError && (error.code === "cart_already_assigned" || error.status === 404)) await clearCart();
      }
    }
    if (b2bEnabled()) {
      const trade = await readCart("b2b");
      if (trade) {
        try {
          await attachCart(clientFor("b2b"), trade, email);
        } catch (error) {
          if (error instanceof StoreApiError && (error.code === "cart_already_assigned" || error.status === 404)) await clearCart("b2b");
        }
      } else {
        try {
          const created = await clientFor("b2b").createCart({}, undefined, true);
          await writeCart({ id: created.id, token: created.token, owner }, "b2b");
        } catch {
          // Trade catalog still loads; the first add creates a cart.
        }
      }
    }
  }
  revalidate();
  return { ok: true, data: returnPath(next, base()) ?? `${base()}/account` };
}

export async function signIn(input: { email: string; password: string; next?: string }): Promise<ActionResult<string>> {
  return run(async () => {
    const parsed = z.object({ email, password: z.string().min(1).max(512) }).safeParse(input);
    if (!parsed.success) return fail("invalid_credentials");
    return start(await storeClient().login(parsed.data.email, parsed.data.password), input.next, parsed.data.email);
  });
}

const registration = z.object({ first_name: name, last_name: name, email, password });

export async function register(input: z.input<typeof registration> & { next?: string }): Promise<ActionResult<string>> {
  return run(async () => {
    const parsed = registration.safeParse(input);
    if (!parsed.success) return fail("validation_error");
    return start(await storeClient().register(parsed.data), input.next, parsed.data.email);
  });
}

export async function signOut(): Promise<ActionResult<string>> {
  return run(async () => {
    const refresh = await readRefresh();
    if (refresh) await storeClient().logout(refresh).catch(() => undefined);
    await writeCookies(clearedSession());
    revalidate();
    return { ok: true, data: base() };
  });
}

export async function requestPasswordReset(address: string): Promise<ActionResult<null>> {
  return run(async () => {
    const parsed = email.safeParse(address);
    if (!parsed.success) return fail("validation_error");
    await storeClient().requestPasswordReset(parsed.data);
    return { ok: true, data: null };
  });
}

export async function resetPassword(input: { token: string; password: string }): Promise<ActionResult<string>> {
  return run(async () => {
    const parsed = z.object({ token: z.string().min(1).max(256), password }).safeParse(input);
    if (!parsed.success) return fail("validation_error");
    return start(await storeClient().completePasswordReset(parsed.data.token, parsed.data.password), `${base()}/account?reset=1`);
  });
}

const id = z.string().regex(UUID);
const optional = z.string().trim().max(200).transform((v) => v || null);
const savedAddress = z.strictObject({
  label: optional,
  first_name: name,
  last_name: name,
  address1: name,
  address2: optional,
  city: name,
  state_code: optional,
  postal_code: name,
  country_code: z.string().trim().regex(/^[a-z]{2}$/i).toUpperCase(),
  is_default: z.boolean(),
});

export type AddressInput = z.input<typeof savedAddress>;

export async function saveAddress(addressId: string | null, input: AddressInput, key: string): Promise<ActionResult<SavedAddress>> {
  return run(async () => {
    const parsed = savedAddress.safeParse(input);
    if (!parsed.success || !id.safeParse(key).success || (addressId !== null && !id.safeParse(addressId).success)) return fail("validation_error");
    const { is_default, ...fields } = parsed.data;
    // A copy of the current default must not send false flags, or the kernel clears that default.
    const body = addressId || is_default ? { ...fields, is_default_billing: is_default, is_default_shipping: is_default } : fields;
    const api = storeClient();
    const saved = addressId ? await api.updateAddress(addressId, body) : await api.createAddress(body, key);
    revalidate();
    return { ok: true, data: saved };
  });
}

export async function deleteAddress(addressId: string): Promise<ActionResult<null>> {
  return run(async () => {
    if (!id.safeParse(addressId).success) return fail("validation_error");
    await storeClient().deleteAddress(addressId);
    revalidate();
    return { ok: true, data: null };
  });
}

const returnItem = z.object({
  fulfillment_item_id: id,
  quantity: z.number().int().min(1).max(999),
});
const returnRequest = z.object({
  orderId: id,
  items: z.array(returnItem).min(1),
  reason_id: id.optional(),
  memo: z.string().trim().max(2000).optional(),
  key: id,
});

export async function requestReturn(input: z.input<typeof returnRequest>): Promise<ActionResult<OrderReturn>> {
  return run(async () => {
    const parsed = returnRequest.safeParse(input);
    if (!parsed.success) return fail("validation_error");
    if (!(await readRefresh())) return fail("authentication_required");
    const { orderId, items, reason_id, memo, key } = parsed.data;
    const created = await storeClient().createOrderReturn(orderId, {
      items,
      ...(reason_id ? { reason_id } : {}),
      ...(memo ? { memo } : {}),
    }, key);
    revalidate();
    return { ok: true, data: created };
  });
}
