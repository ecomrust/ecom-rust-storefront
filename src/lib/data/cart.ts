import "server-only";
import { cache } from "react";
import { StoreApiError, type Cart } from "@ecom/sdk";
import { storeClient } from "@/lib/api/client";
import { readCart, readPlaced } from "@/lib/api/cookies";

export function toClientCart(cart: Cart & { token?: string | null }): Cart {
  const { token: _token, ...rest } = cart;
  return rest;
}

export const isNotFound = (error: unknown) => error instanceof StoreApiError && error.status === 404;

/** The open cart of this browser, without its token. */
export const getCart = cache(async (): Promise<Cart | null> => {
  const cookie = await readCart();
  if (!cookie) return null;
  try {
    const cart = await storeClient().getCart(cookie);
    return cart.completed_at ? null : toClientCart(cart);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
});

/** Finds the token that bought `orderId`, including when completion's response was lost. */
export async function purchaseToken(orderId: string): Promise<string | undefined> {
  const placed = (await readPlaced()).find((entry) => entry.id === orderId);
  if (placed) return placed.token;
  const cookie = await readCart();
  if (!cookie) return undefined;
  try {
    const cart = await storeClient().getCart(cookie);
    return cart.completed_at && cart.order_id === orderId ? cookie.token : undefined;
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
}

export async function getDeliveryMethods() {
  return (await storeClient().listDeliveryMethods()).data;
}
