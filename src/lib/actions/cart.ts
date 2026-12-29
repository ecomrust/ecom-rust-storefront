"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { StoreApiError, type Cart } from "@ecom/sdk";
import { storeClient } from "@/lib/api/client";
import { readCart, writeCart, type CartCookie } from "@/lib/api/cookies";
import { fail, run } from "@/lib/api/errors";
import { isNotFound, toClientCart } from "@/lib/data/cart";
import { UUID } from "@/lib/utils/ids";
import type { ActionResult } from "@/types/action";

const id = z.string().regex(UUID);
const quantity = z.number().int().min(1).max(999);

const done = (cart: Cart): ActionResult<Cart> => {
  revalidatePath("/[country]/[locale]", "layout");
  return { ok: true, data: toClientCart(cart) };
};

async function newCart(): Promise<CartCookie> {
  const { id, token } = await storeClient().createCart();
  await writeCart({ id, token });
  return { id, token };
}

export async function addToCart(variantId: string, count: number): Promise<ActionResult<Cart>> {
  return run(async () => {
    const input = z.tuple([id, quantity]).safeParse([variantId, count]);
    if (!input.success) return fail("validation_error");
    const api = storeClient();
    const cart = await readCart();
    if (cart) {
      try {
        return done(await api.addItem(cart, variantId, count));
      } catch (error) {
        const gone = isNotFound(error) || (error instanceof StoreApiError && error.code === "cart_completed");
        if (!gone) throw error;
      }
    }
    return done(await api.addItem(await newCart(), variantId, count));
  });
}

async function editLine(cartId: string, itemId: string, edit: (cart: CartCookie) => Promise<Cart>) {
  return run(async () => {
    if (!z.tuple([id, id]).safeParse([cartId, itemId]).success) return fail("validation_error");
    const cart = await readCart();
    if (!cart || cart.id !== cartId) return fail("cart_mismatch");
    return done(await edit(cart));
  });
}

export async function updateCartItem(cartId: string, itemId: string, count: number): Promise<ActionResult<Cart>> {
  if (!quantity.safeParse(count).success) return fail("validation_error");
  return editLine(cartId, itemId, (cart) => storeClient().updateItem(cart, itemId, count));
}

export async function removeCartItem(cartId: string, itemId: string): Promise<ActionResult<Cart>> {
  return editLine(cartId, itemId, (cart) => storeClient().removeItem(cart, itemId));
}
