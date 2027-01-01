"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { StoreApiError, type Cart } from "@ecom/sdk";
import { clientFor, type Surface } from "@/lib/api/client";
import { readCart, readSession, recordPlaced, writeCart, type CartCookie } from "@/lib/api/cookies";
import { fail, run } from "@/lib/api/errors";
import { attachCart } from "@/lib/api/session";
import { isNotFound, toClientCart } from "@/lib/data/cart";
import { b2bCompanyId } from "@/lib/b2b/access";
import { UUID } from "@/lib/utils/ids";
import type { ActionResult } from "@/types/action";

const id = z.string().regex(UUID);
const quantity = z.number().int().min(1).max(999);

const done = (cart: Cart): ActionResult<Cart> => {
  revalidatePath("/[country]/[locale]", "layout");
  return { ok: true, data: toClientCart(cart) };
};

async function newCart(surface: Surface): Promise<CartCookie> {
  const api = clientFor(surface);
  const company = surface === "b2b" ? await b2bCompanyId() : undefined;
  const { id, token } = await api.createCart(company ? { company_id: company } : {}, undefined, surface === "b2b");
  const cart: CartCookie = { id, token };
  const session = await readSession();
  // New carts start as guest carts.
  if (session) {
    try {
      await attachCart(api, { ...cart, owner: session.owner });
      cart.owner = session.owner;
    } catch (error) {
      // A session that ended leaves this browser shopping as a guest.
      if (!(error instanceof StoreApiError && error.status === 401) || (await readSession())) throw error;
    }
  }
  await writeCart(cart, surface);
  return cart;
}

export async function addToCart(variantId: string, count: number, surface: Surface = "shop"): Promise<ActionResult<Cart>> {
  return run(async () => {
    const input = z.tuple([id, quantity]).safeParse([variantId, count]);
    if (!input.success) return fail("validation_error");
    const api = clientFor(surface);
    const cart = await readCart(surface);
    if (cart) {
      try {
        return done(await api.addItem(cart, variantId, count));
      } catch (error) {
        if (error instanceof StoreApiError && error.code === "cart_completed") {
          // Keep access to an order whose completion response never arrived.
          const { order_id } = await api.getCart(cart);
          if (order_id) await recordPlaced({ cart_id: cart.id, id: order_id, token: cart.token, owner: cart.owner }, surface);
        } else if (error instanceof StoreApiError && error.code === "invalid_token" && !(await readSession())) {
          // The session ended elsewhere, so this press starts a guest cart.
        } else if (!isNotFound(error)) throw error;
      }
    }
    return done(await api.addItem(await newCart(surface), variantId, count));
  });
}

async function editLine(cartId: string, itemId: string, edit: (cart: CartCookie, surface: Surface) => Promise<Cart>) {
  return run(async () => {
    if (!z.tuple([id, id]).safeParse([cartId, itemId]).success) return fail("validation_error");
    const shop = await readCart();
    const trade = shop?.id === cartId ? undefined : await readCart("b2b");
    const cart = shop?.id === cartId ? shop : trade;
    const surface: Surface = shop?.id === cartId ? "shop" : "b2b";
    if (!cart || cart.id !== cartId) return fail("cart_mismatch");
    return done(await edit(cart, surface));
  });
}

export async function updateCartItem(cartId: string, itemId: string, count: number): Promise<ActionResult<Cart>> {
  if (!quantity.safeParse(count).success) return fail("validation_error");
  return editLine(cartId, itemId, (cart, surface) => clientFor(surface).updateItem(cart, itemId, count));
}

export async function removeCartItem(cartId: string, itemId: string): Promise<ActionResult<Cart>> {
  return editLine(cartId, itemId, (cart, surface) => clientFor(surface).removeItem(cart, itemId));
}

export async function reloadCart(surface: Surface = "shop"): Promise<ActionResult<Cart | null>> {
  return run(async () => {
    const cart = await readCart(surface);
    if (!cart) return { ok: true, data: null };
    try {
      const current = await clientFor(surface).getCart(cart);
      return { ok: true, data: current.completed_at ? null : toClientCart(current) };
    } catch (error) {
      if (isNotFound(error)) return { ok: true, data: null };
      throw error;
    }
  });
}
